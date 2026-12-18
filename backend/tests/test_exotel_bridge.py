"""The Exotel Voicebot stream: a phone call bridged to Gemini Live, from "start" to hang-up.

The bridge, the call records and the WebSocket are the real ones. Gemini is a stand-in the test
speaks for (LiveSession itself is covered by test_live_session), the clock only moves when the
test says so, and the database is in memory. No network or provider calls."""

import array
import asyncio
import base64
import json
import math
import unittest
from datetime import timedelta
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch

from sqlalchemy import select
from sqlalchemy.orm import sessionmaker
from starlette.websockets import WebSocket, WebSocketDisconnect
from websockets.exceptions import ConnectionClosedError

from app.database.base import utcnow
from app.models.voice import CallRecord, CallTranscript, VoiceAgent
from app.services import telephony_settings
from app.services.settings_service import set_setting
from app.services.voice import bridge as bridge_module
from app.services.voice import calls
from app.services.voice.audio import Resampler
from app.services.voice.bridge import CallBridge
from app.services.voice.live import LiveError
import test_new_voice  # the module, not its test class, or its tests would run twice
from test_live_session import bounded


def pcm(seconds: float, rate: int = 24000, level: int = 1000) -> bytes:
    return array.array("h", [level] * int(seconds * rate)).tobytes()


async def until(condition, timeout=5):
    async with asyncio.timeout(timeout):
        while not condition():
            await asyncio.sleep(0.001)


class Clock:
    """Time inside the bridge. Its watchdog sleeps until the test moves the clock on."""

    def __init__(self):
        self.now = 1000.0
        self.sleeper = None  # (wake-up time, future) of the watchdog

    def monotonic(self):
        return self.now

    async def sleep(self, delay):
        self.sleeper = (self.now + delay, asyncio.get_running_loop().create_future())
        await self.sleeper[1]

    async def advance(self, seconds, call):
        """Move on, letting the watchdog do its work at every tick. Stops when the call ends."""
        end = self.now + seconds
        while True:
            await until(lambda: self.sleeper or call.done())
            if call.done():
                return
            due, future = self.sleeper
            if due > end:
                self.now = end
                return
            self.now, self.sleeper = due, None
            if not future.done():
                future.set_result(None)


class BridgeAsyncio:
    """The asyncio module as the bridge sees it, with sleep() on the test's clock."""

    def __init__(self, clock):
        self.sleep = clock.sleep

    def __getattr__(self, name):
        return getattr(asyncio, name)


class Phone:
    """Exotel's end of the stream, on a real Starlette WebSocket."""

    def __init__(self):
        self.inbox: asyncio.Queue = asyncio.Queue()
        self.inbox.put_nowait({"type": "websocket.connect"})
        self.sent: list[dict] = []
        self.close_code: int | None = None
        self.ws = WebSocket({"type": "websocket", "path": "/", "headers": [], "query_string": b""}, self.inbox.get, self._on_send)

    async def _on_send(self, message):
        if message["type"] == "websocket.send":
            self.sent.append(json.loads(message["text"]))
        elif message["type"] == "websocket.close":
            self.close_code = message["code"]

    def raw(self, text):
        self.inbox.put_nowait({"type": "websocket.receive", "text": text})

    def event(self, name, **fields):
        self.raw(json.dumps({"event": name, "stream_sid": "ST1", **fields}))

    def start(self, *, sid="CA1", caller="09800000001", called="08040000000", rate="8000", custom=None):
        self.event("connected")
        self.event(
            "start",
            sequence_number=1,
            start={
                "stream_sid": "ST1",
                "call_sid": sid,
                "account_sid": "acme1",
                "from": caller,
                "to": called,
                "custom_parameters": custom or {},
                "media_format": {"encoding": "base64", "sample_rate": rate, "bit_rate": "128kbps"},
            },
        )

    def speak(self, audio: bytes):
        self.event("media", sequence_number=3, media={"chunk": 2, "timestamp": "10", "payload": base64.b64encode(audio).decode()})

    def press(self, digit):
        self.event("dtmf", dtmf={"duration": "100", "digit": digit})

    def stop(self):
        self.event("stop", stop={"call_sid": "CA1", "account_sid": "acme1", "reason": "callended"})

    def drop(self):
        self.inbox.put_nowait({"type": "websocket.disconnect", "code": 1006})

    @property
    def events(self):
        return [m["event"] for m in self.sent]

    @property
    def audio(self):
        return [base64.b64decode(m["media"]["payload"]) for m in self.sent if m["event"] == "media"]


class FakeLive:
    """Gemini Live: the test queues what it says, and reads what the bridge sent it."""

    model = "test-live"

    def __init__(self):
        self.inbox: asyncio.Queue = asyncio.Queue()
        self.audio: list[tuple[str, int]] = []
        self.texts: list[str] = []
        self.tool_responses: list[dict] = []
        self.closed = False

    async def send_audio(self, data, rate):
        self.audio.append((data, rate))

    async def send_text(self, text):
        self.texts.append(text)

    async def send_tool_responses(self, responses):
        self.tool_responses.extend(responses)

    async def recv(self):
        message = await self.inbox.get()
        if isinstance(message, Exception):
            raise message
        return message

    async def close(self):
        self.closed = True

    def content(self, **fields):
        self.inbox.put_nowait({"serverContent": fields})

    def say(self, text, seconds=0.3, done=True):
        audio = base64.b64encode(pcm(seconds)).decode()
        self.content(modelTurn={"parts": [{"inlineData": {"mimeType": "audio/pcm;rate=24000", "data": audio}}]})
        self.content(outputTranscription={"text": text})
        if done:
            self.content(generationComplete=True)
            self.content(turnComplete=True)

    def hear(self, text):
        self.content(inputTranscription={"text": text})

    def call_tool(self, name, id="1"):
        self.inbox.put_nowait({"toolCall": {"functionCalls": [{"id": id, "name": name, "args": {}}]}})

    async def caught_up(self):
        """Wait until the bridge has handled everything said so far: it refuses an unknown tool."""
        count = len(self.tool_responses)
        self.call_tool("no_such_tool")
        await until(lambda: len(self.tool_responses) > count)
        self.tool_responses.pop()


class VoiceTestCase:
    """An agent that takes calls, and call records in the in-memory database."""

    tearDown = test_new_voice.NewVoiceTests.tearDown
    login = test_new_voice.NewVoiceTests.login

    def setUp(self):
        test_new_voice.NewVoiceTests.setUp(self)
        self.sessions = sessionmaker(bind=self.engine, autoflush=False, expire_on_commit=False)  # as in the app
        self.agent = self.legacy
        self.agent.is_active = self.agent.inbound_enabled = self.agent.outbound_enabled = True
        self.db.commit()
        self.start_patch(patch.object(calls, "SessionLocal", self.sessions))

    def start_patch(self, patcher):
        self.addCleanup(patcher.stop)
        return patcher.start()

    def add_agent(self, name, **fields):
        agent = VoiceAgent(name=name, **{"is_active": True, "inbound_enabled": True, **fields})
        self.db.add(agent)
        self.db.commit()
        return agent

    def add_call(self, **fields):
        values = {"direction": "outbound", "from_number": "08040000000", "to_number": "+919800000001", "status": "queued", "provider": "exotel", "agent_id": self.agent.id}
        call = CallRecord(**{**values, **fields})
        self.db.add(call)
        self.db.commit()
        return call.id

    def call(self, call_id=None):
        """The stored call: the given one, or the only one."""
        with self.sessions() as db:
            return db.get(CallRecord, call_id) if call_id else db.scalars(select(CallRecord)).one()

    def voice_settings(self, **values):
        set_setting(self.db, "voice", values)
        self.db.commit()


class ExotelBridgeTests(VoiceTestCase, unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        super().setUp()
        self.clock, self.live, self.setup = Clock(), FakeLive(), None
        self.start_patch(patch.object(bridge_module, "time", SimpleNamespace(monotonic=self.clock.monotonic)))
        self.start_patch(patch.object(bridge_module, "asyncio", BridgeAsyncio(self.clock)))
        self.after_call = self.start_patch(patch.object(calls, "after_call", Mock()))

        async def open_live(build_setup):
            self.setup = build_setup("test-live", frozenset())["setup"]
            return self.live

        self.open_live = self.start_patch(patch.object(bridge_module.LiveSession, "open", AsyncMock(side_effect=open_live)))

    def run_bridge(self):
        phone = Phone()
        task = asyncio.create_task(CallBridge(phone.ws).run())

        async def stop():
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)

        self.addAsyncCleanup(stop)
        return phone, task

    async def connect(self, **start):
        """A call that has reached Gemini; the agent has yet to greet the caller."""
        phone, task = self.run_bridge()
        phone.start(**start)
        await until(lambda: self.live.texts or task.done())
        self.assertFalse(task.done(), "the bridge ended before the call began")
        return phone, task

    async def greeted(self, **start):
        """A call in which the agent has said hello and the caller has heard it."""
        phone, task = await self.connect(**start)
        self.live.say("Hello.")
        await self.live.caught_up()
        await self.clock.advance(1, task)
        phone.sent.clear()
        return phone, task

    def transcript(self):
        with self.sessions() as db:
            return [(t.speaker, t.text) for t in db.scalars(select(CallTranscript).order_by(CallTranscript.id))]

    # ---------- a call from start to finish ----------

    @bounded
    async def test_incoming_call_from_start_to_hang_up(self):
        phone, task = await self.connect()
        call = self.call()
        self.assertEqual((call.direction, call.status, call.agent_id, call.provider_call_id), ("inbound", "in_progress", self.agent.id, "CA1"))
        self.assertEqual((call.from_number, call.to_number), ("+919800000001", "+918040000000"))
        self.assertEqual(CallBridge.active, 1)
        prompt = self.setup["systemInstruction"]["parts"][0]["text"]
        self.assertIn("Keep exactly", prompt)
        self.assertIn("+919800000001", prompt)
        self.assertIn("The customer called the business.", prompt)
        self.assertEqual(len(self.live.texts), 1)
        self.assertIn("Legacy greeting", self.live.texts[0])

        self.live.say("Hello, how can I help?")
        self.live.hear("What are your ")
        self.live.hear("opening hours?")
        self.live.say("Nine to six.")
        caller_audio = pcm(0.02, rate=8000)
        phone.speak(caller_audio)
        await self.live.caught_up()
        await until(lambda: self.live.audio)
        self.assertEqual(self.live.audio, [(base64.b64encode(caller_audio).decode(), 8000)])  # passed on as it came
        self.assertEqual({m["stream_sid"] for m in phone.sent}, {"ST1"})
        self.assertEqual(set(phone.events), {"media"})

        phone.stop()
        await task
        call = self.call()
        self.assertEqual((call.status, call.error), ("completed", None))
        self.assertIsNotNone(call.ended_at)
        self.assertEqual(
            self.transcript(),
            [("agent", "Hello, how can I help?"), ("caller", "What are your opening hours?"), ("agent", "Nine to six.")],
        )
        self.assertTrue(self.live.closed)
        self.assertEqual(phone.close_code, 1000)
        self.assertEqual(CallBridge.active, 0)
        await until(lambda: self.after_call.called)
        self.after_call.assert_called_once_with(call.id)

    @bounded
    async def test_caller_hanging_up_mid_sentence_keeps_what_was_said(self):
        phone, task = await self.connect()
        self.live.say("Our address is", done=False)
        await self.live.caught_up()
        phone.drop()  # the socket goes away without a "stop"
        await task
        self.assertEqual(self.transcript(), [("agent", "Our address is")])
        self.assertEqual(self.call().status, "completed")

    @bounded
    async def test_outgoing_call_uses_the_record_made_when_it_was_placed(self):
        call_id = self.add_call()
        phone, task = await self.connect(caller="08040000000", called="09800000001", custom={"call": str(call_id)})
        call = self.call()  # still the only one
        self.assertEqual((call.id, call.status, call.provider_call_id), (call_id, "in_progress", "CA1"))
        self.assertIn("You phoned the customer", self.live.texts[0])
        self.assertIn("You phoned the customer.", self.setup["systemInstruction"]["parts"][0]["text"])
        phone.stop()
        await task
        self.assertEqual(self.call().status, "completed")

    # ---------- audio to Exotel ----------

    @bounded
    async def test_agent_audio_follows_exotels_chunk_rules(self):
        # Multiples of 320 bytes, at least 3,200, at the stream's rate. Unknown rates fall back to 8 kHz.
        for announced, rate, chunk in (("8000", 8000, 3200), ("16000", 16000, 3200), ("24000", 24000, 4800), ("44100", 8000, 3200)):
            with self.subTest(sample_rate=announced):
                self.live = FakeLive()
                phone, task = await self.connect(sid=f"CA{announced}", rate=announced)
                self.live.say("One second of speech.", seconds=1)
                phone.speak(b"\0" * 320)
                await self.live.caught_up()
                await until(lambda: self.live.audio)
                self.assertEqual(self.live.audio[0][1], rate)
                self.assertEqual({len(a) for a in phone.audio}, {chunk})
                second = rate * 2
                self.assertGreaterEqual(sum(map(len, phone.audio)), second - 32)
                self.assertLess(sum(map(len, phone.audio)), second + chunk)
                phone.stop()
                await task

    @bounded
    async def test_interruption_stops_what_the_caller_is_hearing(self):
        phone, task = await self.connect()
        self.live.say("A long answer", seconds=0.5, done=False)  # two chunks, and half of one held back
        self.live.content(interrupted=True)
        await self.live.caught_up()
        self.assertEqual(phone.events, ["media", "media", "clear"])
        self.assertEqual(phone.sent[-1], {"event": "clear", "stream_sid": "ST1"})
        self.assertEqual(self.transcript(), [("agent", "A long answer")])
        # The half chunk is gone: with it, this reply would take two.
        self.live.say("Sorry, go on.", seconds=0.15)
        await self.live.caught_up()
        self.assertEqual(phone.events, ["media", "media", "clear", "media"])

    @bounded
    async def test_talking_over_the_end_of_a_finished_reply_clears_it(self):
        phone, task = await self.connect()
        self.live.say("Done generating, still playing", seconds=0.5)
        started_talking = {"voiceActivity": {"type": "ACTIVITY_START"}}
        self.live.inbox.put_nowait(started_talking)
        await self.live.caught_up()
        self.assertEqual(phone.events, ["media", "media", "media", "clear"])
        # With nothing left playing there is nothing to clear.
        await self.clock.advance(2, task)
        self.live.inbox.put_nowait(started_talking)
        await self.live.caught_up()
        self.assertEqual(phone.events.count("clear"), 1)

    # ---------- other messages ----------

    @bounded
    async def test_keypad_presses_reach_the_agent(self):
        phone, task = await self.greeted()
        phone.press("5")
        phone.press("#")
        await until(lambda: len(self.live.texts) == 3)
        self.assertEqual(self.live.texts[1:], [f"[The caller pressed {d} on the phone keypad.]" for d in "5#"])

    @bounded
    async def test_messages_the_bridge_does_not_know_are_ignored(self):
        phone, task = await self.greeted()
        phone.raw("not json")
        phone.raw("[1, 2]")
        phone.event("mark", mark={"name": "x"})
        phone.event("media")
        phone.event("media", media={"chunk": 1})
        phone.event("dtmf")
        phone.press("1")
        await until(lambda: len(self.live.texts) == 2)
        self.assertFalse(task.done())
        self.assertEqual(self.live.audio, [])

    # ---------- calls that cannot be taken ----------

    @bounded
    async def test_stream_that_stops_before_it_starts_leaves_no_call(self):
        phone, task = self.run_bridge()
        phone.event("connected")
        phone.stop()
        await task
        with self.sessions() as db:
            self.assertIsNone(db.scalar(select(CallRecord)))
        self.assertEqual(phone.close_code, 1000)
        self.open_live.assert_not_called()

    @bounded
    async def test_incoming_call_no_agent_takes_is_closed(self):
        self.agent.inbound_enabled = False
        self.db.commit()
        phone, task = self.run_bridge()
        phone.start()
        await task
        with self.sessions() as db:
            self.assertIsNone(db.scalar(select(CallRecord)))
        self.assertEqual(phone.close_code, 1000)
        self.open_live.assert_not_called()

    @bounded
    async def test_call_fails_with_the_reason_when_the_ai_voice_cannot_start(self):
        self.open_live.side_effect = LiveError("test-live: quota exceeded")
        phone, task = self.run_bridge()
        phone.start()
        with self.assertLogs("aios.voice", "ERROR"):
            await task
        call = self.call()
        self.assertEqual((call.status, call.error), ("failed", "The AI voice could not start: test-live: quota exceeded"))
        self.assertIsNotNone(call.ended_at)
        self.assertEqual(phone.close_code, 1000)
        self.assertEqual(CallBridge.active, 0)

    @bounded
    async def test_losing_gemini_ends_the_call_and_keeps_the_transcript(self):
        phone, task = await self.greeted()
        self.live.hear("Are you there?")
        self.live.inbox.put_nowait(ConnectionClosedError(None, None))
        await task
        self.assertEqual(self.transcript(), [("agent", "Hello."), ("caller", "Are you there?")])
        self.assertIsNotNone(self.call().ended_at)
        self.assertEqual(phone.close_code, 1000)

    # ---------- silence, time limit ----------

    @bounded
    async def test_silent_caller_is_asked_once_then_the_call_ends(self):
        phone, task = await self.greeted()
        await self.clock.advance(6, task)  # 8 seconds is the default
        self.assertEqual(len(self.live.texts), 1)
        await self.clock.advance(3, task)
        self.assertIn("ask if they are still there", self.live.texts[-1])
        self.live.say("Are you still there?")
        await self.live.caught_up()
        await self.clock.advance(10, task)
        self.assertEqual(len(self.live.texts), 3)
        self.assertIn("Say a short goodbye", self.live.texts[-1])
        self.live.say("Goodbye.")
        await self.live.caught_up()
        self.assertFalse(task.done())  # the goodbye is still playing
        await self.clock.advance(3, task)
        await task
        self.assertEqual(self.call().status, "completed")

    @bounded
    async def test_a_caller_who_answers_is_not_hung_up_on(self):
        phone, task = await self.greeted()
        await self.clock.advance(9, task)
        self.live.say("Are you still there?")
        self.live.hear("Yes, one moment.")
        await self.live.caught_up()
        await self.clock.advance(10, task)
        self.assertEqual(len(self.live.texts), 3)
        self.assertIn("ask if they are still there", self.live.texts[-1])  # asked again, no goodbye

    @bounded
    async def test_time_limit_warns_the_agent_then_ends_the_call(self):
        self.voice_settings(max_call_minutes=1, silence_timeout_seconds=1000)
        phone, task = await self.greeted()  # one second in
        await self.clock.advance(33, task)
        self.assertEqual(len(self.live.texts), 1)
        await self.clock.advance(2, task)
        self.assertIn("time limit is almost reached", self.live.texts[-1])
        await self.clock.advance(23, task)
        self.assertFalse(task.done())
        await self.clock.advance(2, task)
        await task
        self.assertEqual(len(self.live.texts), 2)  # warned once
        self.assertEqual((self.call().status, phone.close_code), ("completed", 1000))

    # ---------- the agent hangs up ----------

    @bounded
    async def test_end_call_waits_for_the_goodbye_to_play(self):
        phone, task = await self.greeted()
        self.live.say("Thanks for calling, goodbye!", seconds=2, done=False)
        self.live.call_tool("end_call")
        self.live.content(turnComplete=True)
        await self.live.caught_up()
        played = len(phone.audio)
        self.live.say("One more thing", seconds=1)  # too late: nothing follows the goodbye
        await self.live.caught_up()
        self.assertEqual(len(phone.audio), played)
        await self.clock.advance(1.5, task)
        self.assertFalse(task.done())
        await self.clock.advance(2, task)
        await task
        self.assertEqual(self.live.tool_responses, [])  # an answer would make the model speak again
        self.assertEqual(self.transcript()[-1], ("agent", "Thanks for calling, goodbye!"))
        self.assertEqual((self.call().status, phone.close_code), ("completed", 1000))

    @bounded
    async def test_end_call_without_a_goodbye_gets_an_answer_so_the_agent_says_one(self):
        phone, task = await self.greeted()
        self.live.hear("That's all, bye.")
        self.live.call_tool("end_call", id="7")
        await self.live.caught_up()
        await self.clock.advance(2, task)
        self.assertEqual(self.live.tool_responses, [])
        await self.clock.advance(1.5, task)
        self.assertEqual(self.live.tool_responses, [{"id": "7", "name": "end_call", "response": {"result": "ok"}}])
        self.live.say("Goodbye!")
        await self.live.caught_up()
        self.assertFalse(task.done())
        await self.clock.advance(2, task)
        await task
        self.assertEqual(self.transcript()[-1], ("agent", "Goodbye!"))

    @bounded
    async def test_end_call_hangs_up_even_if_the_agent_never_stops(self):
        phone, task = await self.greeted()
        self.live.call_tool("end_call")
        await self.live.caught_up()
        asked = self.clock.now
        while not task.done() and self.clock.now < asked + 30:
            self.live.say("and another thing,", seconds=0.1, done=False)
            await self.live.caught_up()
            await self.clock.advance(1, task)
        self.assertTrue(task.done())
        self.assertAlmostEqual(self.clock.now - asked, 16, delta=1)
        self.assertEqual(self.call().status, "completed")

    @bounded
    async def test_end_call_after_the_goodbye_hangs_up_without_an_end_of_turn(self):
        phone, task = await self.greeted()
        self.live.hear("Bye.")
        await self.live.caught_up()
        await self.clock.advance(1, task)
        self.live.say("Goodbye!", done=False)
        self.live.call_tool("end_call")  # and then the model waits for an answer
        await self.live.caught_up()
        await self.clock.advance(2, task)
        self.assertFalse(task.done())
        await self.clock.advance(2, task)
        self.assertTrue(task.done())
        self.assertEqual(self.live.tool_responses, [])  # an answer would make it say goodbye twice

    @bounded
    async def test_unknown_tool_is_refused(self):
        phone, task = await self.greeted()
        self.live.call_tool("transfer_money", id="9")
        await until(lambda: self.live.tool_responses)
        self.assertEqual(self.live.tool_responses, [{"id": "9", "name": "transfer_money", "response": {"error": "Unknown tool."}}])
        self.assertFalse(task.done())


class StreamToCallTests(VoiceTestCase, unittest.TestCase):
    """Which call record and agent a new stream belongs to."""

    def attach(self, sid="CA1", caller="09800000001", called="08040000000", **custom):
        return calls.attach_stream(sid, caller, called, custom)

    def test_outgoing_call_is_found_by_its_call_sid(self):
        call_id = self.add_call(provider_call_id="CA1")
        self.add_call()  # a newer call to the same number
        ctx = self.attach()
        self.assertEqual((ctx.call_id, ctx.direction, ctx.customer_number), (call_id, "outbound", "+919800000001"))

    def test_outgoing_call_through_a_flow_is_found_by_its_number(self):
        self.add_call(to_number="+919811111111")
        call_id = self.add_call()
        ctx = self.attach(caller="09800000001")
        self.assertEqual((ctx.call_id, self.call(call_id).provider_call_id), (call_id, "CA1"))

    def test_old_or_finished_outgoing_calls_do_not_catch_an_incoming_call(self):
        old = self.add_call(created_at=utcnow() - timedelta(minutes=4))
        finished = self.add_call(status="completed")
        ctx = self.attach(call=str(finished))  # a replayed stream URL, too
        self.assertEqual(ctx.direction, "inbound")
        self.assertNotIn(ctx.call_id, (old, finished))

    def test_outgoing_call_whose_agent_was_deleted_fails(self):
        call_id = self.add_call(agent_id=None)
        self.assertIsNone(self.attach(call=str(call_id)))
        call = self.call(call_id)
        self.assertEqual((call.status, call.error), ("failed", "The agent for this call was deleted."))

    def test_incoming_call_goes_to_the_right_agent(self):
        by_number = self.add_agent("By number", inbound_number="+91 80 4000 0000")
        chosen = self.add_agent("In the URL", inbound_number="08041111111")
        inactive = self.add_agent("Off", inbound_number="08042222222", is_active=False)
        for expected, called, custom in (
            (by_number, "08040000000", {}),
            (chosen, "08040000000", {"agent": str(chosen.id)}),
            (by_number, "08040000000", {"agent": str(inactive.id)}),
            (self.agent, "08042222222", {}),  # no number of its own: takes the rest
        ):
            with self.subTest(expected.name, called=called, custom=custom):
                self.assertEqual(self.attach(sid="", called=called, **custom).agent.id, expected.id)

    def test_incoming_call_is_not_guessed_between_agents_with_other_numbers(self):
        self.agent.inbound_number = "08041111111"
        self.add_agent("Second", inbound_number="08042222222")
        with self.assertLogs("aios.voice", "WARNING"):
            self.assertIsNone(self.attach())


class StreamUrlTests(VoiceTestCase, unittest.TestCase):
    def test_wrong_token_is_refused(self):
        with patch("app.api.voice.CallBridge") as bridge:
            with self.assertRaises(WebSocketDisconnect), self.client.websocket_connect("/api/voice/exotel/stream/wrong"):
                pass
        bridge.assert_not_called()

    def test_the_url_given_to_exotel_reaches_the_bridge(self):
        with patch.object(telephony_settings.settings, "public_api_url", "https://voice.example.test/"):
            url = telephony_settings.stream_url()
        self.assertTrue(url.startswith("wss://voice.example.test/api/voice/exotel/stream/"), url)
        path = url.removeprefix("wss://voice.example.test")

        async def run(bridge):  # a stand-in: the real one would leave this test waiting if it broke
            await bridge.ws.accept()
            await bridge.ws.send_json(dict(bridge.ws.query_params))
            await bridge.ws.close()

        with patch.object(CallBridge, "run", run), self.client.websocket_connect(f"{path}?call=1") as ws:
            self.assertEqual(ws.receive_json(), {"call": "1"})


class ResamplerTests(unittest.TestCase):
    """Gemini's 24 kHz speech to the phone's 8 kHz."""

    def tone(self, hertz, seconds=0.5):
        return array.array("h", [round(10000 * math.sin(2 * math.pi * hertz * n / 24000)) for n in range(int(24000 * seconds))]).tobytes()

    def loudness(self, audio):
        samples = array.array("h", audio)[200:]  # past the filter's start
        return math.sqrt(sum(s * s for s in samples) / len(samples))

    def test_pieces_join_without_a_seam(self):
        speech = self.tone(440)
        whole = Resampler(24000, 8000).process(speech)
        pieces = Resampler(24000, 8000)
        joined = b"".join(pieces.process(speech[i : i + 1234]) for i in range(0, len(speech), 1234))
        self.assertEqual(joined, whole)
        self.assertAlmostEqual(len(whole), len(speech) // 3, delta=32)

    def test_speech_is_kept_and_sounds_above_the_phones_range_are_not(self):
        full = self.loudness(self.tone(1000))
        self.assertGreater(self.loudness(Resampler(24000, 8000).process(self.tone(1000))), 0.9 * full)
        self.assertLess(self.loudness(Resampler(24000, 8000).process(self.tone(7000))), 0.05 * full)  # would alias to 1 kHz

    def test_same_rate_is_untouched(self):
        self.assertEqual(Resampler(24000, 24000).process(b"\1\2\3\4"), b"\1\2\3\4")


if __name__ == "__main__":
    unittest.main()
