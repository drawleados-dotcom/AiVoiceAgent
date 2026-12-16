"""Deleting Call History: selected calls, one day, or everything. In-memory DB only."""
import unittest
from datetime import datetime, timedelta, timezone

from sqlalchemy import func, select

from app.database.base import utcnow
from app.models.system import ActivityLog
from app.models.voice import CallRecord, CallTranscript
import test_new_voice  # the module, not its test class, or its tests would run twice


class CallDeleteTests(unittest.TestCase):
    setUp = test_new_voice.NewVoiceTests.setUp
    tearDown = test_new_voice.NewVoiceTests.tearDown
    login = test_new_voice.NewVoiceTests.login

    def add_call(self, started_at=None, status="failed"):
        started_at = started_at or utcnow()
        call = CallRecord(agent_id=self.legacy.id, direction="outbound", from_number="+910000000000", to_number="+910000000001", status=status, started_at=started_at, created_at=started_at)
        self.db.add(call); self.db.flush()
        self.db.add(CallTranscript(call_id=call.id, speaker="agent", text="Hello")); self.db.commit()
        return call.id

    def remaining(self):
        with self.factory() as db:
            calls = set(db.scalars(select(CallRecord.id)))
            self.assertEqual(set(db.scalars(select(CallTranscript.call_id))), calls)  # no orphaned transcripts
            return calls

    def delete(self, body, status=200):
        response = self.client.post("/api/calls/delete", json=body)
        self.assertEqual(response.status_code, status, response.text)
        return response.json()

    def test_selected_calls_only(self):
        a, b, c = (self.add_call() for _ in range(3))
        self.assertEqual(self.delete({"ids": [a, c, 9999]}), {"deleted": 2, "skipped": 0})
        self.assertEqual(self.remaining(), {b})
        with self.factory() as db:
            entry = db.scalar(select(ActivityLog).where(ActivityLog.action == "calls_deleted"))
            self.assertEqual((entry.user_id, entry.summary), (self.users[0].id, "Deleted 2 calls selected in Call History"))

    def test_day_uses_the_app_timezone(self):
        # 14 Dec 2026 in Asia/Kolkata (UTC+5:30) is 13 Dec 18:30 to 14 Dec 18:30 UTC.
        before = self.add_call(datetime(2026, 12, 13, 18, 29, 59, tzinfo=timezone.utc))
        self.add_call(datetime(2026, 12, 13, 18, 30, tzinfo=timezone.utc))
        self.add_call(datetime(2026, 12, 14, 18, 29, 59, tzinfo=timezone.utc))
        after = self.add_call(datetime(2026, 12, 14, 18, 30, tzinfo=timezone.utc))
        self.assertEqual(self.client.get("/api/calls/count", params={"day": "2026-12-14"}).json(), {"deletable": 2, "in_progress": 0})
        self.assertEqual(self.delete({"day": "2026-12-14"}), {"deleted": 2, "skipped": 0})
        self.assertEqual(self.remaining(), {before, after})

    def test_whole_history_keeps_calls_in_progress(self):
        self.add_call()
        self.add_call(status="completed")
        stuck = utcnow() - timedelta(days=1)
        self.add_call(stuck, status="queued")  # its status callback never came
        live = self.add_call(status="in_progress")
        self.assertEqual(self.client.get("/api/calls/count").json(), {"deletable": 3, "in_progress": 1})
        self.assertEqual(self.delete({"all": True}), {"deleted": 3, "skipped": 1})
        self.assertEqual(self.remaining(), {live})
        self.assertEqual(self.delete({"ids": [live]}), {"deleted": 0, "skipped": 1})

    def test_unclear_requests_delete_nothing(self):
        call = self.add_call()
        for body in ({}, {"all": False}, {"ids": []}, {"ids": [call], "all": True}, {"day": "2026-12-14", "all": True}, {"day": "9999-12-31"}, {"day": "soon"}):
            self.delete(body, status=422)
        self.assertEqual(self.remaining(), {call})

    def test_needs_permission_and_csrf(self):
        call = self.add_call()
        self.login(2)
        self.delete({"all": True}, status=403)
        self.assertEqual(self.client.get("/api/calls/count").status_code, 403)
        self.login(0)
        self.client.headers.pop("X-CSRF-Token")
        self.delete({"all": True}, status=403)
        self.client.cookies.clear()
        self.delete({"all": True}, status=401)
        self.assertEqual(self.remaining(), {call})

    def test_agents_are_kept(self):
        self.add_call()
        self.delete({"all": True})
        self.assertEqual([a["id"] for a in self.client.get("/api/agents").json()], [self.legacy.id])
        self.assertEqual(self.client.get("/api/voice/overview").json()["total_calls"], 0)
        with self.factory() as db:
            self.assertEqual(db.scalar(select(func.count(CallTranscript.id))), 0)


if __name__ == "__main__":
    unittest.main()
