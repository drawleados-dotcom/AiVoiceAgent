"""Exotel's status callbacks (/api/voice/exotel/status/<token>): what they change on a call, and
what they must leave alone. In-memory DB only; the after-call work is a stand-in unless a test
is about it."""

import unittest
from unittest.mock import Mock, patch

from sqlalchemy import func, select

from app.models.system import Notification
from app.services import telephony_settings
from app.services.voice import calls, whatsapp_link
from test_exotel_bridge import VoiceTestCase


class StatusCallbackTests(VoiceTestCase, unittest.TestCase):
    def setUp(self):
        super().setUp()
        self.after_call = self.start_patch(patch.object(calls, "after_call", Mock()))

    def post(self, expect=200, token=None, **request):
        response = self.client.post(f"/api/voice/exotel/status/{token or telephony_settings.webhook_token()}", **request)
        self.assertEqual(response.status_code, expect, response.text)
        return response

    def report(self, status, sid="CA1", **fields):
        """A callback as Exotel sends it for calls placed with the API."""
        self.post(json={"CallSid": sid, "EventType": "terminal", "Status": status, **fields})

    def notifications(self):
        with self.sessions() as db:
            return list(db.scalars(select(Notification)))

    # ---------- who may call, and with what ----------

    def test_wrong_token_changes_nothing(self):
        call_id = self.add_call(provider_call_id="CA1")
        self.post(expect=404, token="wrong", json={"CallSid": "CA1", "Status": "busy"})
        self.assertEqual(self.call(call_id).status, "queued")

    def test_the_url_given_to_exotel_is_the_one_that_answers(self):
        with patch.object(telephony_settings.settings, "public_api_url", "https://voice.example.test"):
            url = telephony_settings.status_callback_url()
        call_id = self.add_call(provider_call_id="CA1")
        self.assertEqual(self.client.post(url.removeprefix("https://voice.example.test"), json={"CallSid": "CA1", "Status": "busy"}).status_code, 200)
        self.assertEqual(self.call(call_id).status, "busy")

    def test_form_callbacks_work_like_json_ones(self):
        # Calls through a flow are reported as a form.
        call_id = self.add_call(provider_call_id="CA1")
        self.post(data={"CallSid": "CA1", "Status": "no-answer", "CustomField": str(call_id)})
        self.assertEqual(self.call(call_id).status, "no_answer")

    def test_bodies_that_make_no_sense(self):
        self.post(expect=400, content=b"{not json", headers={"Content-Type": "application/json"})
        for body in ([1, 2], {}, {"CallSid": "unknown", "Status": "completed"}, {"CallSid": None, "Status": None}):
            with self.subTest(body=body):
                self.post(json=body)  # accepted, so Exotel does not keep trying
        self.after_call.assert_not_called()

    # ---------- calls the AI never answered ----------

    def test_unanswered_calls_are_closed_and_reported(self):
        for reported, stored in (("busy", "busy"), ("no-answer", "no_answer"), ("failed", "failed"), ("canceled", "no_answer"), ("BUSY", "busy")):
            with self.subTest(reported):
                self.after_call.reset_mock()
                before = len(self.notifications())
                call_id = self.add_call(provider_call_id=f"CA-{reported}", status="ringing")
                self.report(reported, sid=f"CA-{reported}")
                call = self.call(call_id)
                self.assertEqual(call.status, stored)
                self.assertIsNotNone(call.ended_at)
                self.after_call.assert_called_once_with(call_id)
                new = self.notifications()[before:]
                self.assertEqual({n.title for n in new}, {"Call not answered: +919800000001"})
                self.assertEqual({n.user_id for n in new}, {u.id for u in self.users[:2]})  # those who manage voice

    def test_answered_call_that_never_reached_the_ai_is_a_failure(self):
        call_id = self.add_call(provider_call_id="CA1")
        self.report("completed", ConversationDuration=4)
        call = self.call(call_id)
        self.assertEqual((call.status, call.error), ("failed", "The call was answered but never reached the AI voice stream."))
        self.assertEqual(call.duration_seconds, 4)
        self.after_call.assert_called_once_with(call_id)
        notices = len(self.notifications())
        self.report("completed", ConversationDuration=4)  # the same report again
        self.assertEqual(self.call(call_id).status, "failed")
        self.assertEqual(len(self.notifications()), notices)

    # ---------- calls the AI handled ----------

    def test_completed_call_gains_its_recording_and_nothing_else(self):
        call_id = self.add_call(provider_call_id="CA1", status="completed", duration_seconds=62)
        self.report("completed", ConversationDuration=70, RecordingUrl="https://recordings.exotel.com/acme1/CA1.mp3")
        call = self.call(call_id)
        self.assertEqual((call.status, call.duration_seconds, call.recording_url), ("completed", 62, "https://recordings.exotel.com/acme1/CA1.mp3"))
        self.after_call.assert_not_called()  # the stream did that when it ended
        self.assertEqual(self.notifications(), [])

    def test_missing_duration_is_filled_in(self):
        for fields, expected in (({"ConversationDuration": "41", "Duration": "55"}, 41), ({"Duration": 55}, 55), ({"Duration": "n/a"}, 0)):
            with self.subTest(fields):
                sid = f"CA{expected}"
                call_id = self.add_call(provider_call_id=sid, status="completed")
                self.report("completed", sid=sid, **fields)
                self.assertEqual(self.call(call_id).duration_seconds, expected)

    def test_callback_before_the_stream_has_closed_leaves_the_ending_to_it(self):
        call_id = self.add_call(provider_call_id="CA1", status="in_progress")
        self.report("completed")
        self.assertEqual(self.call(call_id).status, "in_progress")
        self.after_call.assert_not_called()
        self.assertTrue(calls.finish_stream(call_id, None))  # the after-call work is still to do
        self.assertEqual(self.call(call_id).status, "completed")

    def test_call_exotel_reports_as_failed_midway_stays_failed(self):
        call_id = self.add_call(provider_call_id="CA1", status="in_progress")
        self.report("failed")
        calls.finish_stream(call_id, None)
        self.assertEqual(self.call(call_id).status, "failed")

    def test_call_the_ai_voice_failed_on_is_not_turned_into_a_completed_one(self):
        call_id = self.add_call(provider_call_id="CA1", status="in_progress")
        calls.finish_stream(call_id, "The AI voice could not start: quota exceeded")
        self.assertEqual(self.call(call_id).status, "failed")
        self.report("completed", ConversationDuration=3)  # the customer did pick up
        call = self.call(call_id)
        self.assertEqual((call.status, call.error), ("failed", "The AI voice could not start: quota exceeded"))
        self.assertEqual(self.notifications(), [])  # so not "Call not answered"

    # ---------- progress ----------

    def test_progress_only_moves_a_queued_call_to_ringing(self):
        for before, after in (("queued", "ringing"), ("ringing", "ringing"), ("in_progress", "in_progress"), ("completed", "completed"), ("busy", "busy")):
            for reported in ("ringing", "in-progress", "answered"):
                with self.subTest(before=before, reported=reported):
                    sid = f"CA-{before}-{reported}"
                    call_id = self.add_call(provider_call_id=sid, status=before)
                    self.report(reported, sid=sid)
                    self.assertEqual(self.call(call_id).status, after)
        self.after_call.assert_not_called()

    def test_unknown_status_is_ignored(self):
        call_id = self.add_call(provider_call_id="CA1")
        self.report("teleported", RecordingUrl="https://recordings.exotel.com/x.mp3")
        call = self.call(call_id)
        self.assertEqual((call.status, call.recording_url), ("queued", None))

    # ---------- which call ----------

    def test_call_is_found_by_custom_field_before_its_sid_is_saved(self):
        call_id = self.add_call()
        self.report("busy", CustomField=str(call_id))
        self.assertEqual(self.call(call_id).status, "busy")

    def test_custom_field_cannot_reach_another_call(self):
        other_sid = self.add_call(provider_call_id="CA-other")
        not_exotel = self.add_call(provider=None)
        for call_id in (other_sid, not_exotel):
            self.report("busy", sid="CA-new", CustomField=str(call_id))
            self.assertEqual(self.call(call_id).status, "queued")
        self.report("busy", sid="CA-new", CustomField="1 OR 1=1")

    def test_only_web_addresses_are_stored_as_recordings(self):
        call_id = self.add_call(provider_call_id="CA1", status="completed")
        self.report("completed", RecordingUrl="javascript:alert(1)")
        self.assertIsNone(self.call(call_id).recording_url)


class AfterCallTests(VoiceTestCase, unittest.TestCase):
    def test_runs_once_when_the_stream_and_the_callback_both_ask_for_it(self):
        call_id = self.add_call(status="busy")
        with patch.object(whatsapp_link, "send_followup", return_value=("sent", "Message sent on WhatsApp.")) as send:
            calls.after_call(call_id)
            calls.after_call(call_id)
        self.assertEqual(send.call_count, 1)
        call = self.call(call_id)
        self.assertEqual((call.followup_status, call.followup_detail), ("sent", "Message sent on WhatsApp."))

    def test_a_crash_is_recorded_on_the_call(self):
        call_id = self.add_call(status="busy")
        with patch.object(whatsapp_link, "send_followup", side_effect=RuntimeError("boom")), self.assertLogs("aios.voice", "ERROR"):
            calls.after_call(call_id)
        self.assertEqual(self.call(call_id).followup_status, "failed")


if __name__ == "__main__":
    unittest.main()
