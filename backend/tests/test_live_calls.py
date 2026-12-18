"""What the deploy script asks before restarting the API: the calls a restart would cut off
(/api/voice/live-calls), answered only on the server itself. In-memory DB only."""
import asyncio
import unittest
from datetime import timedelta
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.database.base import utcnow
from app.models.voice import CallRecord
from app.services.voice.bridge import CallBridge
import test_new_voice  # the module, not its test class, or its tests would run twice


class LiveCallsTests(unittest.TestCase):
    setUp = test_new_voice.NewVoiceTests.setUp
    tearDown = test_new_voice.NewVoiceTests.tearDown
    login = test_new_voice.NewVoiceTests.login

    def ask(self, host="127.0.0.1", **headers):
        client = TestClient(self.app, client=(host, 50000))  # not as a context manager: no app startup
        try:
            return client.get("/api/voice/live-calls", headers=headers)
        finally:
            client.close()

    def add_call(self, status, minutes_ago=0, direction="outbound"):
        when = utcnow() - timedelta(minutes=minutes_ago)
        self.db.add(CallRecord(agent_id=self.legacy.id, direction=direction, from_number="+910000000000", to_number="+910000000001", status=status, created_at=when, started_at=when))
        self.db.commit()

    def test_counts_streams_and_outgoing_calls_still_ringing(self):
        self.assertEqual(self.ask().json(), {"streams": 0, "dialling": 0})
        self.add_call("queued")
        self.add_call("ringing", minutes_ago=1)
        self.add_call("ringing", minutes_ago=5)  # never answered: no longer counts
        self.add_call("in_progress")  # carried by a stream, counted there
        self.add_call("completed")
        self.add_call("ringing", direction="inbound")
        with patch.object(CallBridge, "active", 2):
            self.assertEqual(self.ask().json(), {"streams": 2, "dialling": 2})

    def test_not_available_through_nginx_or_from_elsewhere(self):
        self.assertEqual(self.ask(**{"X-Forwarded-For": "203.0.113.7"}).status_code, 404)
        self.assertEqual(self.ask(**{"X-Real-IP": "203.0.113.7"}).status_code, 404)
        self.assertEqual(self.ask(host="203.0.113.7").status_code, 404)
        self.assertEqual(self.ask(host="::1").status_code, 200)

    def test_a_call_counts_while_its_stream_runs(self):
        seen = []

        async def carry(bridge):
            seen.append(CallBridge.active)

        async def crash(bridge):
            raise RuntimeError("stream failed")

        with patch.object(CallBridge, "_run", carry):
            asyncio.run(CallBridge(None).run())
        self.assertEqual((seen, CallBridge.active), ([1], 0))
        with patch.object(CallBridge, "_run", crash), self.assertRaises(RuntimeError):
            asyncio.run(CallBridge(None).run())
        self.assertEqual(CallBridge.active, 0)


if __name__ == "__main__":
    unittest.main()
