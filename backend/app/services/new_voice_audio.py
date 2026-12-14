"""Authenticated browser PCM bridge, independent of all legacy call records."""
import asyncio
import base64
import hmac
import json
import time
from fastapi import WebSocket, WebSocketDisconnect
from fastapi.concurrency import run_in_threadpool
from app.auth.deps import load_session
from app.core.config import settings
from app.database.session import SessionLocal
from app.models.new_voice import NewVoiceAgent
from app.schemas.new_voice import AgentConfig
from app.services.new_voice import context, log
from app.services.voice.live import LiveSession


def authorize(ws, agent_id, token):
    with SessionLocal() as db:
        session = load_session(ws, db)
        if not session or session.user.must_change_password or not session.user.has_permission("voice.manage"):
            return None
        if not isinstance(token, str) or not hmac.compare_digest(token, session.csrf_token):
            return None
        agent = db.get(NewVoiceAgent, agent_id)
        if not agent or agent.owner_id != session.user.id:
            return None
        config = AgentConfig.model_validate(agent.config)
        prompt, _ = context(db, agent_id, config, config.instructions + " " + config.knowledge.business_information)
        return config, prompt


def save_run(agent_id, data, redact):
    with SessionLocal() as db:
        if db.get(NewVoiceAgent, agent_id):
            log(db, agent_id, "audio", data, redact)


async def browser_audio(ws: WebSocket, agent_id: int):
    allowed = set(settings.cors_origin_list) | {settings.frontend_url.rstrip("/")}
    if ws.headers.get("origin") not in allowed:
        await ws.close(code=1008)
        return
    await ws.accept()
    live = None
    tasks = []
    transcript = []
    started = time.monotonic()
    state = {"last_activity": started}
    authorized = None
    error = None
    try:
        first = await asyncio.wait_for(ws.receive_text(), timeout=10)
        if len(first) > 4096:
            raise ValueError("Invalid authentication message")
        authorized = await run_in_threadpool(authorize, ws, agent_id, json.loads(first).get("csrf"))
        if not authorized:
            await ws.send_json({"type": "error", "message": "Session expired or access denied."})
            await ws.close(code=1008)
            return
        config, prompt = authorized

        def setup(model, drop):
            speech = {"voiceConfig": {"prebuiltVoiceConfig": {"voiceName": "Kore" if "voice" in drop else config.voice}}}
            if config.language != "auto" and "language" not in drop:
                speech["languageCode"] = "ta-IN" if config.language == "ta" else "en-IN"
            result = {"model": f"models/{model}", "generationConfig": {"responseModalities": ["AUDIO"], "speechConfig": speech},
                      "systemInstruction": {"parts": [{"text": prompt}]}}
            if config.transcription.input:
                result["inputAudioTranscription"] = {}
            if config.transcription.output:
                result["outputAudioTranscription"] = {}
            return {"setup": result}

        live = await LiveSession.open(setup)
        started = time.monotonic()
        state["last_activity"] = started
        await ws.send_json({"type": "ready", "model": live.model})
        await live.send_text("Begin this sandbox conversation with this greeting: " + config.greeting)

        async def incoming():
            while True:
                raw = await ws.receive_text()
                if len(raw) > 24000:
                    raise ValueError("Audio frame too large")
                msg = json.loads(raw)
                if msg.get("type") == "end":
                    return
                if msg.get("type") != "audio":
                    continue
                pcm = base64.b64decode(msg.get("data", ""), validate=True)
                if len(pcm) > 16384 or len(pcm) % 2:
                    raise ValueError("Invalid PCM frame")
                # Audio activity is measured from PCM, never trusted from a client flag.
                import array
                samples = array.array("h", pcm)
                if samples and max(abs(s) for s in samples) > 700:
                    state["last_activity"] = time.monotonic()
                await live.send_audio(msg["data"], 16000)

        async def outgoing():
            while True:
                message = await live.recv()
                content = message.get("serverContent", {})
                if content.get("interrupted"):
                    await ws.send_json({"type": "interrupted"})
                for part in content.get("modelTurn", {}).get("parts", []):
                    audio = part.get("inlineData", {})
                    if audio.get("data") and str(audio.get("mimeType", "")).startswith("audio/pcm"):
                        state["last_activity"] = time.monotonic()
                        await ws.send_json({"type": "audio", "data": audio["data"], "rate": 24000})
                for key, role in (("inputTranscription", "user"), ("outputTranscription", "assistant")):
                    text = content.get(key, {}).get("text")
                    if text:
                        state["last_activity"] = time.monotonic()
                        if sum(len(t["content"]) for t in transcript) < 100000:
                            transcript.append({"role": role, "content": text})
                        await ws.send_json({"type": "transcript", "role": role, "content": text})

        async def watchdog():
            last_auth = started
            while True:
                await asyncio.sleep(1)
                now = time.monotonic()
                if now - started >= config.calls.max_duration_seconds or now - state["last_activity"] >= config.calls.silence_timeout_seconds:
                    await ws.send_json({"type": "ended", "message": "Call duration or silence limit reached."})
                    return
                if now - last_auth >= 30:
                    if not await run_in_threadpool(authorize, ws, agent_id, json.loads(first).get("csrf")):
                        await ws.send_json({"type": "ended", "message": "Authorization expired."})
                        return
                    last_auth = now

        tasks = [asyncio.create_task(incoming()), asyncio.create_task(outgoing()), asyncio.create_task(watchdog())]
        done, _ = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
        for task in done:
            task.result()
    except WebSocketDisconnect:
        pass
    except Exception:
        error = "Audio connection failed. Check microphone access and server Gemini Live configuration."
        try:
            await ws.send_json({"type": "error", "message": error})
        except Exception:
            pass
    finally:
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        if live:
            await live.close()
        if authorized:
            config, _ = authorized
            duration = round(time.monotonic() - started, 1)
            await run_in_threadpool(save_run, agent_id, {"messages": transcript, "duration_seconds": duration, "error": error,
                "estimated_cost": None if config.calls.estimated_cost_per_minute is None else round(duration / 60 * config.calls.estimated_cost_per_minute, 6),
                "currency": config.calls.currency, "sandbox": True}, config.security.redact_sensitive_data)
        try:
            await ws.close()
        except RuntimeError:
            pass
