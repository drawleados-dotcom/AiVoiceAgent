import json
from collections.abc import AsyncIterator
from typing import Any

from fastapi import APIRouter, Depends, Query, Response
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth.deps import require_permission
from app.auth.permissions import CHAT
from app.core.errors import AppError, not_found
from app.database.base import utcnow
from app.database.session import SessionLocal, get_db
from app.models.chat import ChatMessage, Conversation
from app.models.user import User
from app.schemas.chat import (
    ChatMessageOut,
    ChatRequest,
    ChatStatusOut,
    ConversationCreate,
    ConversationDetail,
    ConversationOut,
    ConversationUpdate,
    SpeechRequest,
)
from app.services.ai import AIMessage, AIProviderError, build_provider
from app.services.ai.speech import SpeechUnavailable, check_rate, speech_enabled, synthesize
from app.services.ai.registry import active_status

router = APIRouter(tags=["chat"])

# Added to the system prompt when the user talks by voice and hears the reply read aloud.
VOICE_INSTRUCTION = (
    "The user is talking to you by voice and will hear your reply read aloud. "
    "Answer in a few short, natural spoken sentences. Do not use markdown, headings, lists, tables, "
    "code blocks, links or emojis. Reply in the language the user speaks (English or Tamil)."
)


def _get_conversation(db: Session, user: User, conversation_id: int) -> Conversation:
    conv = db.get(Conversation, conversation_id)
    if conv is None or conv.user_id != user.id:
        raise not_found("Conversation")
    return conv


def _detail(conv: Conversation) -> ConversationDetail:
    return ConversationDetail(
        id=conv.id,
        title=conv.title,
        created_at=conv.created_at,
        updated_at=conv.updated_at,
        last_message_at=conv.last_message_at,
        messages=[ChatMessageOut.from_model(m) for m in conv.messages],
    )


@router.get("/conversations", response_model=list[ConversationOut])
def list_conversations(
    q: str | None = Query(default=None, max_length=200),
    user: User = Depends(require_permission(CHAT)),
    db: Session = Depends(get_db),
) -> list[Conversation]:
    query = select(Conversation).where(Conversation.user_id == user.id)
    if q:
        query = query.where(Conversation.title.ilike(f"%{q.strip()}%"))
    return list(db.scalars(query.order_by(Conversation.last_message_at.desc()).limit(500)))


@router.post("/conversations", response_model=ConversationOut, status_code=201)
def create_conversation(
    payload: ConversationCreate, user: User = Depends(require_permission(CHAT)), db: Session = Depends(get_db)
) -> Conversation:
    conv = Conversation(user_id=user.id, title=payload.title.strip())
    db.add(conv)
    db.commit()
    db.refresh(conv)
    return conv


@router.get("/conversations/{conversation_id}", response_model=ConversationDetail)
def get_conversation(
    conversation_id: int, user: User = Depends(require_permission(CHAT)), db: Session = Depends(get_db)
) -> ConversationDetail:
    return _detail(_get_conversation(db, user, conversation_id))


@router.patch("/conversations/{conversation_id}", response_model=ConversationOut)
def rename_conversation(
    conversation_id: int,
    payload: ConversationUpdate,
    user: User = Depends(require_permission(CHAT)),
    db: Session = Depends(get_db),
) -> Conversation:
    conv = _get_conversation(db, user, conversation_id)
    conv.title = payload.title.strip()
    db.commit()
    return conv


@router.delete("/conversations/{conversation_id}", status_code=204)
def delete_conversation(
    conversation_id: int, user: User = Depends(require_permission(CHAT)), db: Session = Depends(get_db)
) -> Response:
    conv = _get_conversation(db, user, conversation_id)
    db.delete(conv)
    db.commit()
    return Response(status_code=204)


@router.get("/chat/status", response_model=ChatStatusOut)
def chat_status(_: User = Depends(require_permission(CHAT)), db: Session = Depends(get_db)) -> ChatStatusOut:
    return ChatStatusOut(**active_status(db))


def _compose(m: ChatMessage) -> str:
    """User content plus any attached text files, as sent to the model."""
    parts = [m.content]
    for a in m.attachments or []:
        if a.get("content"):
            parts.append(f"\n\nAttached file: {a.get('name')}\n```\n{a['content']}\n```")
    return "".join(parts).strip()


def _sse(event: str, data: Any) -> str:
    return f"event: {event}\ndata: {json.dumps(data, default=str)}\n\n"


def _finalize(message_id: int, content: str, status: str, error: str | None) -> dict[str, Any] | None:
    with SessionLocal() as db:
        msg = db.get(ChatMessage, message_id)
        if msg is None:  # conversation deleted mid-stream
            return None
        msg.content = content
        msg.status = status
        msg.error = error
        conv = db.get(Conversation, msg.conversation_id)
        if conv is not None:
            conv.last_message_at = utcnow()
        db.commit()
        return ChatMessageOut.from_model(msg).model_dump(mode="json")


@router.post("/chat")
async def chat(payload: ChatRequest, user: User = Depends(require_permission(CHAT))) -> StreamingResponse:
    """Streams the assistant reply as Server-Sent Events: meta, delta*, done | error."""
    with SessionLocal() as db:
        provider, ai_settings = build_provider(db)  # raises 503 if not configured (see main.py handler)

        if payload.conversation_id is not None:
            conv = _get_conversation(db, user, payload.conversation_id)
        else:
            conv = Conversation(user_id=user.id, title="New chat")
            db.add(conv)
            db.flush()

        user_msg: ChatMessage | None = None
        if payload.regenerate:
            last = db.scalars(
                select(ChatMessage).where(ChatMessage.conversation_id == conv.id).order_by(ChatMessage.id.desc()).limit(1)
            ).first()
            if last is not None and last.role == "assistant":
                db.delete(last)
                db.flush()
            last_user = db.scalars(
                select(ChatMessage)
                .where(ChatMessage.conversation_id == conv.id, ChatMessage.role == "user")
                .order_by(ChatMessage.id.desc())
                .limit(1)
            ).first()
            if last_user is None:
                raise AppError(400, "nothing_to_regenerate", "There is no message to regenerate a response for.")
        else:
            text = payload.message.strip()
            if not text and not payload.attachments:
                raise AppError(400, "empty_message", "Message cannot be empty.")
            user_msg = ChatMessage(
                conversation_id=conv.id,
                role="user",
                content=text,
                attachments=[a.model_dump() for a in payload.attachments],
            )
            db.add(user_msg)
            if conv.title == "New chat":
                title_source = text or payload.attachments[0].name
                conv.title = (title_source[:60] + ("…" if len(title_source) > 60 else "")).replace("\n", " ")

        limit = int(ai_settings.get("max_history_messages") or 20)
        db.flush()
        history_rows = list(
            db.scalars(
                select(ChatMessage)
                .where(ChatMessage.conversation_id == conv.id)
                .order_by(ChatMessage.id.desc())
                .limit(limit)
            )
        )[::-1]
        history = [
            AIMessage(role=m.role, content=_compose(m))
            for m in history_rows
            if m.role in ("user", "assistant") and m.status in ("complete", "stopped") and (m.content or m.attachments)
        ]

        assistant = ChatMessage(
            conversation_id=conv.id, role="assistant", content="", status="streaming", provider=provider.id, model=provider.model
        )
        db.add(assistant)
        conv.last_message_at = utcnow()
        db.commit()

        meta = {
            "conversation": ConversationOut.model_validate(conv).model_dump(mode="json"),
            "user_message": ChatMessageOut.from_model(user_msg).model_dump(mode="json") if user_msg else None,
            "assistant_message": ChatMessageOut.from_model(assistant).model_dump(mode="json"),
        }
        assistant_id = assistant.id
        system_prompt = str(ai_settings.get("system_prompt") or "")
        if payload.voice:
            system_prompt = f"{system_prompt}\n\n{VOICE_INSTRUCTION}".strip()

    async def event_stream() -> AsyncIterator[str]:
        parts: list[str] = []
        finalized = False

        def finalize(status: str, error: str | None = None) -> dict[str, Any] | None:
            nonlocal finalized
            finalized = True
            return _finalize(assistant_id, "".join(parts), status, error)

        try:
            yield _sse("meta", meta)
            async for chunk in provider.stream(history, system_prompt):
                parts.append(chunk)
                yield _sse("delta", {"text": chunk})
            yield _sse("done", {"message": finalize("complete")})
        except AIProviderError as exc:
            msg = finalize("error", exc.message)
            yield _sse("error", {"code": exc.code, "message": exc.message, "assistant_message": msg})
        finally:
            # Client aborted (Stop button / navigation): keep the partial answer.
            if not finalized:
                finalize("stopped")

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@router.get("/chat/voice")
def chat_voice(_: User = Depends(require_permission(CHAT))) -> dict[str, bool]:
    return {"ai_voice": speech_enabled()}


@router.post("/chat/speech")
async def chat_speech(payload: SpeechRequest, user: User = Depends(require_permission(CHAT))) -> Response:
    """Read one piece of a reply aloud with the AI voice. Returns audio/wav."""
    try:
        check_rate(user.id)
        audio = await synthesize(payload.text)
    except SpeechUnavailable as exc:
        status = 429 if exc.code == "tts_rate_limited" else 503
        raise AppError(status, exc.code, exc.message) from exc
    return Response(content=audio, media_type="audio/wav", headers={"Cache-Control": "no-store"})
