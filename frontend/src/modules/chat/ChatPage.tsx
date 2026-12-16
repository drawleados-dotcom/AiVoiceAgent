import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { History, MessageSquare, Settings2, SquarePen } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Drawer } from "@/components/ui/Drawer";
import { EmptyState, Notice, PageLoader } from "@/components/ui/Feedback";
import { useDebounced } from "@/hooks/useDebounced";
import { useBreakpoint } from "@/hooks/useMediaQuery";
import { Composer } from "@/modules/chat/Composer";
import { ConversationList } from "@/modules/chat/ConversationList";
import { MessageItem } from "@/modules/chat/MessageItem";
import { useVoiceChat } from "@/modules/chat/useVoiceChat";
import type { SpeechLang } from "@/modules/chat/voice";
import { VoiceBar } from "@/modules/chat/VoiceBar";
import { errorMessage, isApiError } from "@/services/api";
import { chatApi, streamChat, type ChatStreamRequest } from "@/services/chat";
import { toast } from "@/stores/toastStore";
import type { ChatAttachment, ChatMessage, ChatStatus, Conversation } from "@/types/chat";

let tempSeq = 0;
const tempId = () => -(++tempSeq + Date.now());

const LANG_KEY = "aios.chat.voiceLang";
const savedLang = (): SpeechLang => (localStorage.getItem(LANG_KEY) === "ta-IN" ? "ta-IN" : "en-IN");

export default function ChatPage() {
  const navigate = useNavigate();
  const params = useParams();
  const activeId = params.conversationId ? Number(params.conversationId) : null;
  const bp = useBreakpoint();

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [listLoading, setListLoading] = useState(true);
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounced(search, 250);
  const [historyOpen, setHistoryOpen] = useState(false);

  const [status, setStatus] = useState<ChatStatus | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loadingConv, setLoadingConv] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [lang, setLangState] = useState<SpeechLang>(savedLang);
  const setLang = (l: SpeechLang) => {
    setLangState(l);
    localStorage.setItem(LANG_KEY, l);
  };

  const abortRef = useRef<AbortController | null>(null);
  const streamingRef = useRef(false);
  const skipLoadRef = useRef<number | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);

  const loadStatus = useCallback(() => {
    chatApi.status().then(setStatus).catch(() => setStatus({ configured: false, provider: null, label: null, model: null }));
  }, []);

  useEffect(loadStatus, [loadStatus]);

  useEffect(() => {
    let cancelled = false;
    setListLoading(true);
    chatApi
      .list(debouncedSearch.trim() || undefined)
      .then((list) => !cancelled && setConversations(list))
      .catch((e) => !cancelled && toast.error(errorMessage(e)))
      .finally(() => !cancelled && setListLoading(false));
    return () => {
      cancelled = true;
    };
  }, [debouncedSearch]);

  useEffect(() => {
    if (activeId === null) {
      if (!streamingRef.current) setMessages([]);
      return;
    }
    if (skipLoadRef.current === activeId) {
      skipLoadRef.current = null;
      return;
    }
    let cancelled = false;
    setLoadingConv(true);
    chatApi
      .get(activeId)
      .then((d) => {
        if (cancelled) return;
        stickRef.current = true;
        setMessages(d.messages);
      })
      .catch((e) => {
        if (cancelled) return;
        toast.error(errorMessage(e));
        navigate("/chat", { replace: true });
      })
      .finally(() => !cancelled && setLoadingConv(false));
    return () => {
      cancelled = true;
    };
  }, [activeId, navigate]);

  useEffect(() => () => abortRef.current?.abort(), []);

  // Follow new content while the user is at the bottom.
  useEffect(() => {
    const el = scrollRef.current;
    if (el && stickRef.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const onScroll = () => {
    const el = scrollRef.current;
    if (el) stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  };

  const upsertConversation = (conv: Conversation) =>
    setConversations((cs) => [conv, ...cs.filter((c) => c.id !== conv.id)]);

  const stop = () => abortRef.current?.abort();

  const runStream = async (body: ChatStreamRequest, tempAssistantId: number, tempUserId?: number, voiceTurn = false): Promise<boolean> => {
    const controller = new AbortController();
    abortRef.current = controller;
    streamingRef.current = true;
    setStreaming(true);
    let assistantId = tempAssistantId;
    let conversation: Conversation | null = null;
    let started = false;
    const patchAssistant = (fn: (m: ChatMessage) => ChatMessage) =>
      setMessages((ms) => ms.map((m) => (m.id === assistantId ? fn(m) : m)));

    try {
      await streamChat(
        body,
        {
          onMeta: (meta) => {
            started = true;
            conversation = meta.conversation;
            setMessages((ms) =>
              ms.map((m) => {
                if (m.id === tempAssistantId) return meta.assistant_message;
                if (tempUserId !== undefined && m.id === tempUserId && meta.user_message) return meta.user_message;
                return m;
              }),
            );
            assistantId = meta.assistant_message.id;
            upsertConversation(meta.conversation);
            if (voiceTurn) voice.replyStart();
            if (body.conversation_id === null) {
              skipLoadRef.current = meta.conversation.id;
              navigate(`/chat/${meta.conversation.id}`, { replace: true });
            }
          },
          onDelta: (text) => {
            patchAssistant((m) => ({ ...m, content: m.content + text }));
            if (voiceTurn) voice.replyDelta(text);
          },
          onDone: (msg) => {
            patchAssistant((m) => msg ?? { ...m, status: "complete" });
            if (voiceTurn) voice.replyDone();
            if (conversation) upsertConversation({ ...conversation, last_message_at: new Date().toISOString() });
          },
          onError: (err) => {
            patchAssistant((m) => err.assistant_message ?? { ...m, status: "error", error: err.message });
            if (voiceTurn) voice.replyFailed();
          },
        },
        controller.signal,
      );
      return true;
    } catch (e) {
      if ((e as Error).name === "AbortError") {
        patchAssistant((m) => ({ ...m, status: "stopped" }));
        return true;
      }
      if (!started) {
        setMessages((ms) => ms.filter((m) => m.id !== tempAssistantId && m.id !== tempUserId));
        toast.error(errorMessage(e));
        if (isApiError(e, "ai_provider_not_configured")) loadStatus();
        if (body.regenerate && body.conversation_id) {
          chatApi.get(body.conversation_id).then((d) => setMessages(d.messages)).catch(() => undefined);
        }
        return false;
      }
      patchAssistant((m) => ({ ...m, status: "error", error: errorMessage(e) }));
      if (voiceTurn) voice.replyFailed();
      return true;
    } finally {
      streamingRef.current = false;
      abortRef.current = null;
      setStreaming(false);
    }
  };

  const send = async (text: string, attachments: ChatAttachment[], voiceTurn = false) => {
    if (streamingRef.current) return false;
    const now = new Date().toISOString();
    const userTemp: ChatMessage = {
      id: tempId(),
      conversation_id: activeId ?? 0,
      role: "user",
      content: text,
      status: "complete",
      provider: null,
      model: null,
      attachments: attachments.map((a) => ({ name: a.name, size: a.size })),
      error: null,
      created_at: now,
    };
    const assistantTemp: ChatMessage = { ...userTemp, id: tempId(), role: "assistant", content: "", status: "streaming", attachments: [] };
    stickRef.current = true;
    setMessages((ms) => [...ms, userTemp, assistantTemp]);
    return runStream({ conversation_id: activeId, message: text, attachments, voice: voiceTurn }, assistantTemp.id, userTemp.id, voiceTurn);
  };

  const regenerate = async () => {
    if (!activeId || streamingRef.current) return;
    const temp: ChatMessage = {
      id: tempId(),
      conversation_id: activeId,
      role: "assistant",
      content: "",
      status: "streaming",
      provider: null,
      model: null,
      attachments: [],
      error: null,
      created_at: new Date().toISOString(),
    };
    stickRef.current = true;
    setMessages((ms) => {
      const copy = [...ms];
      if (copy.length && copy[copy.length - 1].role === "assistant") copy.pop();
      return [...copy, temp];
    });
    await runStream({ conversation_id: activeId, regenerate: true }, temp.id);
  };

  const voice = useVoiceChat({ lang, onUtterance: (text) => send(text, [], true), onStopReply: stop });

  const selectConversation = (id: number) => {
    setHistoryOpen(false);
    if (id === activeId) return;
    voice.end();
    abortRef.current?.abort();
    navigate(`/chat/${id}`);
  };

  const newChat = () => {
    setHistoryOpen(false);
    voice.end();
    abortRef.current?.abort();
    setMessages([]);
    navigate("/chat");
  };

  const rename = async (id: number, title: string) => {
    try {
      const updated = await chatApi.rename(id, title);
      setConversations((cs) => cs.map((c) => (c.id === id ? updated : c)));
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const remove = async (id: number) => {
    await chatApi.remove(id);
    setConversations((cs) => cs.filter((c) => c.id !== id));
    if (id === activeId) newChat();
  };

  const configured = status?.configured ?? true;
  const activeTitle = conversations.find((c) => c.id === activeId)?.title;
  const lastAssistantIdx = messages.map((m) => m.role).lastIndexOf("assistant");

  const list = (
    <ConversationList
      conversations={conversations}
      loading={listLoading}
      activeId={activeId}
      search={search}
      onSearch={setSearch}
      onSelect={selectConversation}
      onNew={newChat}
      onRename={rename}
      onDelete={remove}
      onClose={bp === "desktop" ? undefined : () => setHistoryOpen(false)}
    />
  );

  let body: React.ReactNode;
  if (loadingConv) body = <PageLoader />;
  else if (!messages.length && status && !status.configured)
    body = (
      <EmptyState
        className="h-full"
        icon={Settings2}
        title="AI provider not configured"
        description="Add provider credentials on the server, then select a provider and model in Settings → AI Models."
        action={
          <Button variant="primary" onClick={() => navigate("/settings/ai")}>
            Open AI settings
          </Button>
        }
      />
    );
  else if (!messages.length)
    body = <EmptyState className="h-full" icon={MessageSquare} title="Start a conversation" />;
  else
    body = (
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-6 sm:px-6">
        {messages.map((m, i) => (
          <MessageItem
            key={m.id}
            message={m}
            canRegenerate={i === lastAssistantIdx && i === messages.length - 1 && !streaming && configured && !!activeId}
            onRegenerate={regenerate}
          />
        ))}
      </div>
    );

  return (
    <div className="flex h-full">
      {bp === "desktop" ? (
        <aside className="flex w-64 shrink-0 flex-col border-r border-line bg-white xl:w-72">{list}</aside>
      ) : (
        <Drawer open={historyOpen} onClose={() => setHistoryOpen(false)} label="Chat history">
          {list}
        </Drawer>
      )}

      <section className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-12 shrink-0 items-center gap-2 border-b border-line px-2 sm:px-4">
          {bp !== "desktop" && (
            <Button variant="ghost" size="icon-sm" aria-label="Chat history" onClick={() => setHistoryOpen(true)}>
              <History className="h-[18px] w-[18px]" />
            </Button>
          )}
          <div className="min-w-0 flex-1 truncate text-sm font-medium text-ink">{activeId ? activeTitle ?? "Conversation" : "New chat"}</div>
          {status &&
            (status.configured ? (
              <Badge tone="neutral" className="hidden max-w-[45%] sm:inline-flex">
                <span className="truncate">
                  {status.label} · {status.model}
                </span>
              </Badge>
            ) : (
              <Badge tone="warning" dot className="hidden sm:inline-flex">
                AI not configured
              </Badge>
            ))}
          {bp !== "desktop" && (
            <Button variant="ghost" size="icon-sm" aria-label="New chat" onClick={newChat}>
              <SquarePen className="h-[18px] w-[18px]" />
            </Button>
          )}
        </div>

        <div ref={scrollRef} onScroll={onScroll} className="scroll-thin min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
          {body}
        </div>

        {!configured && messages.length > 0 && (
          <div className="mx-auto w-full max-w-3xl px-3 sm:px-4">
            <Notice
              tone="warning"
              action={
                <button type="button" onClick={() => navigate("/settings/ai")} className="text-sm font-medium underline underline-offset-2">
                  Settings
                </button>
              }
            >
              AI provider not configured.
            </Notice>
          </div>
        )}

        {voice.active ? (
          <VoiceBar voice={voice} lang={lang} onLangChange={setLang} />
        ) : (
          <Composer
            disabled={!configured}
            placeholder={configured ? "Message Ai Voice Vision" : "AI provider not configured"}
            streaming={streaming}
            onSend={(text, attachments) => send(text, attachments)}
            onStop={stop}
            focusKey={activeId}
            lang={lang}
            onLangChange={setLang}
            onVoice={voice.supported ? voice.start : undefined}
          />
        )}
      </section>
    </div>
  );
}
