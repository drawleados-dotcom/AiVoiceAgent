"""LiveSession against a local stand-in for the Gemini Live server: session resumption after
goAway and after a dropped connection, replay of caller audio, and setups a model rejects.
Run with python -m unittest discover -s tests -v. No network or provider calls."""

import asyncio
import functools
import json
import unittest
from unittest.mock import patch

from websockets.asyncio.server import serve
from websockets.exceptions import ConnectionClosed
from websockets.protocol import State

from app.core.config import settings
from app.services.voice.live import LiveError, LiveSession, _seconds

SETUP_OK = json.dumps({"setupComplete": {}})


def setup_builder(model: str, drop: frozenset[str]) -> dict:
    return {"setup": {"model": f"models/{model}", "generationConfig": {"responseModalities": ["AUDIO"]}}}


def handle(value: str) -> str:
    return json.dumps({"sessionResumptionUpdate": {"newHandle": value, "resumable": True}})


def content(**fields) -> str:
    return json.dumps({"serverContent": fields})


def said(text: str) -> str:
    return content(modelTurn={"parts": [{"text": text}]})


def text_of(msg: dict) -> str:
    return msg["serverContent"]["modelTurn"]["parts"][0]["text"]


def audio_of(msg: dict) -> str:
    return msg["realtimeInput"]["audio"]["data"]


class FakeGemini:
    """Plays one script per connection, in order, and records each setup and what the client sent."""

    def __init__(self, *scripts):
        self.scripts = scripts
        self.setups: list[dict] = []
        self.received: list[list[dict]] = []

    async def _handler(self, ws):
        index = len(self.setups)
        self.setups.append(json.loads(await ws.recv())["setup"])
        self.received.append([])
        await self.scripts[index](ws, self.received[index])

    async def __aenter__(self):
        self.server = await serve(self._handler, "127.0.0.1", 0)
        port = self.server.sockets[0].getsockname()[1]
        self.patches = [
            patch.object(settings, "gemini_api_key", "test-key"),
            patch.object(settings, "gemini_live_url", f"ws://127.0.0.1:{port}"),
            patch.object(settings, "gemini_live_models", "test-live"),
        ]
        for p in self.patches:
            p.start()
        return self

    async def __aexit__(self, *exc):
        for p in self.patches:
            p.stop()
        self.server.close()
        await self.server.wait_closed()


async def take(ws, received, count=1):
    """Wait for the client's next messages."""
    for _ in range(count):
        received.append(json.loads(await ws.recv()))


async def until_closed(ws, received):
    try:
        async for raw in ws:
            received.append(json.loads(raw))
    except ConnectionClosed:
        pass


def reject(reason):
    async def script(ws, received):
        await ws.close(1008, reason)

    return script


def bounded(test):
    """Fail a test that hangs, instead of waiting forever."""

    @functools.wraps(test)
    async def run(self):
        await asyncio.wait_for(test(self), 15)

    return run


class LiveSessionResumptionTests(unittest.IsolatedAsyncioTestCase):
    @bounded
    async def test_go_away_moves_to_a_new_connection_at_a_quiet_moment(self):
        async def first(ws, received):
            await ws.send(SETUP_OK)
            await ws.send(said("hello"))
            await ws.send(content(turnComplete=True))
            await ws.send(handle("h1"))
            await ws.send(content(inputTranscription={"text": "caller"}))
            await take(ws, received)  # caller audio sent after the handle
            await ws.send(json.dumps({"goAway": {"timeLeft": "50s"}}))
            await until_closed(ws, received)

        async def second(ws, received):
            await ws.send(SETUP_OK)
            await take(ws, received)  # the replayed caller audio
            await ws.send(said("resumed"))
            await until_closed(ws, received)

        async with FakeGemini(first, second) as gemini:
            session = await LiveSession.open(setup_builder)
            self.assertEqual(gemini.setups[0]["sessionResumption"], {})
            self.assertEqual(gemini.setups[0]["contextWindowCompression"], {"slidingWindow": {}})
            self.assertEqual(text_of(await session.recv()), "hello")
            self.assertTrue((await session.recv())["serverContent"]["turnComplete"])
            # The handle is taken in silently; the next message is the transcription.
            self.assertEqual((await session.recv())["serverContent"]["inputTranscription"]["text"], "caller")
            await session.send_audio("AAAA", 8000)
            # goAway is handled inside recv(): long before its 50 s, the session switches.
            self.assertEqual(text_of(await session.recv()), "resumed")
            self.assertEqual(gemini.setups[1]["sessionResumption"], {"handle": "h1"})
            self.assertEqual(gemini.setups[1]["contextWindowCompression"], {"slidingWindow": {}})
            self.assertEqual(gemini.setups[1]["model"], "models/test-live")
            self.assertEqual([audio_of(m) for m in gemini.received[1]], ["AAAA"])
            self.assertEqual(session.resumes, 1)
            await session.close()

    @bounded
    async def test_go_away_deadline_switches_mid_reply_and_reports_it_cut_off(self):
        async def first(ws, received):
            await ws.send(SETUP_OK)
            await ws.send(handle("h1"))
            await ws.send(said("a long reply"))  # never completed on this connection
            await ws.send(json.dumps({"goAway": {"timeLeft": "3.2s"}}))  # deadline in 0.2 s
            await until_closed(ws, received)

        async def second(ws, received):
            await ws.send(SETUP_OK)
            await ws.send(said("again"))
            await until_closed(ws, received)

        async with FakeGemini(first, second) as gemini:
            session = await LiveSession.open(setup_builder)
            self.assertEqual(text_of(await session.recv()), "a long reply")
            self.assertEqual(await session.recv(), {"serverContent": {"interrupted": True}})
            self.assertEqual(text_of(await session.recv()), "again")
            self.assertEqual(gemini.setups[1]["sessionResumption"], {"handle": "h1"})
            await session.close()

    @bounded
    async def test_dropped_connection_resumes_and_replays_audio_but_not_tool_answers(self):
        async def first(ws, received):
            await ws.send(SETUP_OK)
            await ws.send(handle("h1"))
            await ws.send(content(inputTranscription={"text": "caller"}))
            await take(ws, received, 2)  # audio, then a tool answer
            await ws.close(1011, "internal error")

        async def second(ws, received):
            await ws.send(SETUP_OK)
            await take(ws, received, 2)
            await ws.send(said("back"))
            await until_closed(ws, received)

        async with FakeGemini(first, second) as gemini:
            session = await LiveSession.open(setup_builder)
            await session.recv()  # the transcription
            await session.send_audio("BBBB", 8000)
            await session.send_tool_responses([{"id": "1", "name": "lookup", "response": {"result": "ok"}}])
            first_ws = session.ws
            while first_ws.state is not State.CLOSED:
                await asyncio.sleep(0.01)
            await session.send_audio("CCCC", 8000)  # sent into the dropped connection: no error
            self.assertEqual(text_of(await session.recv()), "back")
            self.assertEqual(gemini.setups[1]["sessionResumption"], {"handle": "h1"})
            self.assertEqual([audio_of(m) for m in gemini.received[1]], ["BBBB", "CCCC"])
            self.assertEqual(session.resumes, 1)
            await session.close()

    @bounded
    async def test_drop_before_any_handle_still_ends_the_session(self):
        async def first(ws, received):
            await ws.send(SETUP_OK)
            await ws.close(1011, "internal error")

        async with FakeGemini(first):
            session = await LiveSession.open(setup_builder)
            with self.assertRaises(ConnectionClosed):
                await session.recv()
            await session.close()

    @bounded
    async def test_failed_resume_ends_the_session_with_a_live_error(self):
        async def first(ws, received):
            await ws.send(SETUP_OK)
            await ws.send(handle("h1"))
            await ws.close(1011, "internal error")

        refused = [reject("session not found") for _ in range(3)]
        async with FakeGemini(first, *refused) as gemini:
            session = await LiveSession.open(setup_builder)
            with self.assertRaises(LiveError) as caught:
                await session.recv()
            self.assertIn("could not be resumed", caught.exception.message)
            self.assertEqual(len(gemini.setups), 4)
            with self.assertRaises(ConnectionClosed):
                await session.send_audio("DDDD", 8000)
            await session.close()

    @bounded
    async def test_model_that_rejects_resumption_is_used_without_it(self):
        async def first(ws, received):
            await ws.close(1007, 'Invalid JSON payload received. Unknown name "sessionResumption" at \'setup\'')

        async def second(ws, received):
            await ws.send(SETUP_OK)
            await ws.close(1011, "internal error")

        async with FakeGemini(first, second) as gemini:
            session = await LiveSession.open(setup_builder)
            self.assertFalse(session.resumable)
            self.assertNotIn("sessionResumption", gemini.setups[1])
            self.assertNotIn("contextWindowCompression", gemini.setups[1])
            with self.assertRaises(ConnectionClosed):
                await session.recv()
            await session.close()

    def test_go_away_time_left(self):
        self.assertEqual(_seconds("50s"), 50.0)
        self.assertEqual(_seconds("1.5s"), 1.5)
        self.assertEqual(_seconds(12), 12.0)
        self.assertIsNone(_seconds(None))
        self.assertIsNone(_seconds("soon"))


if __name__ == "__main__":
    unittest.main()
