import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Bot, Info, MessageCircle, Phone, PhoneIncoming, PhoneOutgoing, Send, X } from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Drawer } from "@/components/ui/Drawer";
import { EmptyState, ErrorState, Notice, PageLoader, Spinner } from "@/components/ui/Feedback";
import { SearchInput, Select, Toggle } from "@/components/ui/Form";
import { useDebounced } from "@/hooks/useDebounced";
import { useInterval } from "@/hooks/useInterval";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { useResource } from "@/hooks/useResource";
import { CallStatusBadge, isLiveCall, PlaceCallModal } from "@/modules/voice/shared";
import { ConnectionBadge, MessageStatusIcon } from "@/modules/whatsapp/shared";
import { errorMessage } from "@/services/api";
import { authApi } from "@/services/auth";
import { waApi } from "@/services/whatsapp";
import { useAuthStore } from "@/stores/authStore";
import { toast } from "@/stores/toastStore";
import type { UserBrief } from "@/types/auth";
import type { WaConversation, WaConversationDetail, WaStatus } from "@/types/whatsapp";
import { cn } from "@/utils/cn";
import { formatDateTime, formatDuration, formatPhone, formatTime, relativeTime, shortStamp } from "@/utils/format";
import { hasPermission } from "@/utils/permissions";

type Filter = "open" | "closed" | "me" | "unassigned" | "all";
const FILTERS: { value: Filter; label: string }[] = [
  { value: "open", label: "Open" },
  { value: "me", label: "Mine" },
  { value: "unassigned", label: "Unassigned" },
  { value: "closed", label: "Closed" },
  { value: "all", label: "All" },
];

function displayName(c: WaConversation) {
  return c.contact.name || formatPhone(c.contact.wa_id);
}

function DetailsPanel({
  conv,
  users,
  onUpdate,
  onClose,
}: {
  conv: WaConversation;
  users: UserBrief[];
  onUpdate: (patch: Partial<Pick<WaConversation, "status" | "assigned_user_id" | "ai_reply_enabled">>) => Promise<void>;
  onClose?: () => void;
}) {
  const activity = useResource(() => waApi.conversationActivity(conv.id), [conv.id, conv.status, conv.assigned_user_id, conv.ai_reply_enabled]);
  const navigate = useNavigate();
  const canVoice = hasPermission(useAuthStore((s) => s.user), "voice.manage");
  const calls = useResource(() => waApi.conversationCalls(conv.id), [conv.id]);
  const [calling, setCalling] = useState(false);
  const liveCall = calls.data?.some((c) => isLiveCall(c) || c.followup_status === "pending");
  const reloadCalls = calls.reload;
  const reloadActivity = activity.reload;
  const refreshCalls = useCallback(() => {
    if (liveCall) {
      void reloadCalls();
      void reloadActivity();
    }
  }, [liveCall, reloadCalls, reloadActivity]);
  useInterval(refreshCalls, 5000);
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-14 shrink-0 items-center justify-between border-b border-line px-4">
        <span className="text-sm font-semibold">Details</span>
        {onClose && (
          <Button variant="ghost" size="icon-sm" aria-label="Close details" onClick={onClose}>
            <X className="h-4 w-4" />
          </Button>
        )}
      </div>
      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto p-4">
        <div className="flex items-center gap-3">
          <Avatar name={displayName(conv)} size={40} />
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold">{displayName(conv)}</div>
            <div className="text-xs text-muted">{formatPhone(conv.contact.wa_id)}</div>
          </div>
        </div>

        <div className="mt-5 flex flex-col gap-4">
          <div>
            <div className="mb-1.5 text-xs font-medium text-muted">Status</div>
            <div className="inline-flex rounded-md border border-line p-0.5">
              {(["open", "closed"] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => conv.status !== s && void onUpdate({ status: s })}
                  className={cn(
                    "h-8 rounded-[4px] px-3 text-sm capitalize",
                    conv.status === s ? "bg-active font-medium text-ink" : "text-muted hover:text-ink",
                  )}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-muted" htmlFor="wa-assignee">
              Assigned to
            </label>
            <Select
              id="wa-assignee"
              value={conv.assigned_user_id ?? ""}
              onChange={(e) => void onUpdate({ assigned_user_id: e.target.value ? Number(e.target.value) : null })}
            >
              <option value="">Unassigned</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </Select>
          </div>
          <Toggle label="AI replies" checked={conv.ai_reply_enabled} onChange={(v) => void onUpdate({ ai_reply_enabled: v })} />
          {conv.contact.tags.length > 0 && (
            <div>
              <div className="mb-1.5 text-xs font-medium text-muted">Tags</div>
              <div className="flex flex-wrap gap-1.5">
                {conv.contact.tags.map((t) => (
                  <Badge key={t}>{t}</Badge>
                ))}
              </div>
            </div>
          )}
          {conv.contact.notes && (
            <div>
              <div className="mb-1.5 text-xs font-medium text-muted">Notes</div>
              <p className="whitespace-pre-wrap text-sm text-ink">{conv.contact.notes}</p>
            </div>
          )}
          <div>
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-muted">Voice calls</span>
              {canVoice && (
                <Button size="sm" icon={Phone} onClick={() => setCalling(true)}>
                  Call
                </Button>
              )}
            </div>
            {calls.loading && !calls.data ? (
              <Spinner className="h-4 w-4" />
            ) : !calls.data?.length ? (
              <p className="text-xs text-muted">No calls with this contact.</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {calls.data.slice(0, 6).map((c) => (
                  <li key={c.id} className="rounded-md border border-line px-2.5 py-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-ink">
                        {c.direction === "inbound" ? <PhoneIncoming className="h-3.5 w-3.5 text-muted" /> : <PhoneOutgoing className="h-3.5 w-3.5 text-muted" />}
                        <span title={formatDateTime(c.started_at)}>{relativeTime(c.started_at)}</span>
                        {c.duration_seconds > 0 && <span className="text-muted">· {formatDuration(c.duration_seconds)}</span>}
                      </span>
                      <CallStatusBadge status={c.status} />
                    </div>
                    {c.agent_name && <div className="mt-1 text-muted">{c.agent_name}</div>}
                    {c.summary && <p className="mt-1 line-clamp-3 text-ink">{c.summary}</p>}
                    {c.error && <p className="mt-1 text-danger">{c.error}</p>}
                    {canVoice && c.has_transcript && (
                      <button type="button" className="mt-1 font-medium text-accent hover:underline" onClick={() => navigate(`/voice/transcripts/${c.id}`)}>
                        Transcript
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <div className="mb-2 text-xs font-medium text-muted">Activity</div>
            {activity.loading && !activity.data ? (
              <Spinner className="h-4 w-4" />
            ) : !activity.data?.length ? (
              <p className="text-xs text-muted">No activity yet.</p>
            ) : (
              <ol className="flex flex-col gap-2.5 border-l border-line pl-3">
                {activity.data.map((a) => (
                  <li key={a.id} className="text-xs">
                    <div className="text-ink">{a.summary}</div>
                    <div className="text-subtle" title={formatDateTime(a.created_at)}>
                      {relativeTime(a.created_at)}
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>
      </div>
      <PlaceCallModal
        open={calling}
        onClose={() => setCalling(false)}
        number={`+${conv.contact.wa_id}`}
        title={`Call ${displayName(conv)}`}
        onPlaced={() => {
          void calls.reload();
          void activity.reload();
        }}
      />
    </div>
  );
}

function Thread({
  id,
  status,
  users,
  onChanged,
  onBack,
}: {
  id: number;
  status: WaStatus | undefined;
  users: UserBrief[];
  onChanged: () => void;
  onBack: () => void;
}) {
  const showDetailsInline = useMediaQuery("(min-width: 1280px)");
  const { data, setData, error, reload } = useResource(() => waApi.conversation(id), [id]);
  const templates = useResource(waApi.templates);
  const [text, setText] = useState("");
  const [templateId, setTemplateId] = useState("");
  const [sending, setSending] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const count = data?.messages.length ?? 0;

  useInterval(reload, 10_000);

  // Opening a thread marks it read on the server; refresh the list badge.
  const loadedId = data?.id;
  useEffect(() => {
    if (loadedId) onChanged();
  }, [loadedId, onChanged]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [count, id]);

  const update = async (patch: Partial<Pick<WaConversation, "status" | "assigned_user_id" | "ai_reply_enabled">>) => {
    try {
      const updated = await waApi.updateConversation(id, patch);
      setData((d) => (d ? { ...d, ...updated } : d));
      onChanged();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const sendText = async () => {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    try {
      const msg = await waApi.send({ conversation_id: id, body });
      setText("");
      setData((d) => (d ? ({ ...d, messages: [...d.messages, msg] } as WaConversationDetail) : d));
      if (msg.status === "failed") toast.error(msg.error ?? "Message could not be sent.");
      onChanged();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSending(false);
    }
  };

  const sendTemplate = async () => {
    if (!templateId || sending) return;
    setSending(true);
    try {
      const msg = await waApi.send({ conversation_id: id, template_id: Number(templateId) });
      setData((d) => (d ? ({ ...d, messages: [...d.messages, msg] } as WaConversationDetail) : d));
      if (msg.status === "failed") toast.error(msg.error ?? "Template could not be sent.");
      onChanged();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSending(false);
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && window.matchMedia("(pointer: fine)").matches) {
      e.preventDefault();
      void sendText();
    }
  };

  if (error && !data) return <ErrorState message={error} onRetry={reload} />;
  if (!data) return <PageLoader />;

  const approved = templates.data?.filter((t) => t.status === "approved") ?? [];
  const canSend = !!status?.can_send;

  return (
    <div className="flex h-full min-w-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-14 shrink-0 items-center gap-2 border-b border-line px-2 sm:px-4">
          <Button variant="ghost" size="icon-sm" className="md:hidden" aria-label="Back to conversations" onClick={onBack}>
            <ArrowLeft className="h-[18px] w-[18px]" />
          </Button>
          <Avatar name={displayName(data)} size={32} />
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-semibold">{displayName(data)}</div>
            <div className="truncate text-xs text-muted">
              {formatPhone(data.contact.wa_id)}
              {data.assigned_user_name ? ` · ${data.assigned_user_name}` : ""}
            </div>
          </div>
          <Badge tone={data.status === "open" ? "success" : "neutral"}>{data.status === "open" ? "Open" : "Closed"}</Badge>
          {!showDetailsInline && (
            <Button variant="ghost" size="icon-sm" aria-label="Conversation details" onClick={() => setDetailsOpen(true)}>
              <Info className="h-[18px] w-[18px]" />
            </Button>
          )}
        </div>

        <div ref={scrollRef} className="scroll-thin min-h-0 flex-1 overflow-y-auto bg-surface/40 px-3 py-4 sm:px-5">
          {data.messages.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted">No messages yet.</p>
          ) : (
            <div className="mx-auto flex max-w-3xl flex-col gap-2">
              {data.messages.map((m) => {
                const out = m.direction === "outbound";
                return (
                  <div key={m.id} className={cn("flex", out ? "justify-end" : "justify-start")}>
                    <div
                      className={cn(
                        "max-w-[85%] whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2 text-sm sm:max-w-[70%]",
                        out ? "rounded-br-md bg-accent-soft text-ink" : "rounded-bl-md border border-line bg-white",
                      )}
                    >
                      {m.body}
                      <div className="mt-1 flex items-center justify-end gap-1 text-[11px] text-subtle">
                        {m.is_automated && <Bot className="h-3 w-3" aria-label="Automated" />}
                        <span title={formatDateTime(m.created_at)}>{formatTime(m.created_at)}</span>
                        {out && <MessageStatusIcon status={m.status} />}
                      </div>
                      {m.status === "failed" && m.error && <div className="mt-1 text-xs text-danger">{m.error}</div>}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="shrink-0 border-t border-line bg-white p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          {!canSend ? (
            <Notice>WhatsApp is not configured. Messages cannot be sent.</Notice>
          ) : !data.within_service_window ? (
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <span className="text-xs text-muted sm:w-48 sm:shrink-0">24-hour window closed. Send an approved template.</span>
              <Select value={templateId} onChange={(e) => setTemplateId(e.target.value)} className="flex-1" aria-label="Template">
                <option value="">{approved.length ? "Select template" : "No approved templates"}</option>
                {approved.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.language})
                  </option>
                ))}
              </Select>
              <Button variant="primary" icon={Send} loading={sending} disabled={!templateId} onClick={sendTemplate}>
                Send
              </Button>
            </div>
          ) : (
            <div className="flex items-end gap-2">
              <textarea
                rows={1}
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={onKeyDown}
                placeholder="Type a message"
                aria-label="Message"
                maxLength={4096}
                className="scroll-thin max-h-32 min-h-10 flex-1 resize-none rounded-md border border-line px-3 py-2 text-base outline-none focus:border-accent focus:ring-2 focus:ring-accent/15 sm:text-sm"
              />
              <Button variant="primary" size="icon" aria-label="Send" loading={sending} disabled={!text.trim()} onClick={sendText}>
                {!sending && <Send className="h-4 w-4" />}
              </Button>
            </div>
          )}
        </div>
      </div>

      {showDetailsInline ? (
        <aside className="w-80 shrink-0 border-l border-line bg-white">
          <DetailsPanel conv={data} users={users} onUpdate={update} />
        </aside>
      ) : (
        <Drawer open={detailsOpen} onClose={() => setDetailsOpen(false)} side="right" label="Conversation details">
          <DetailsPanel conv={data} users={users} onUpdate={update} onClose={() => setDetailsOpen(false)} />
        </Drawer>
      )}
    </div>
  );
}

export default function Inbox() {
  const navigate = useNavigate();
  const { conversationId } = useParams();
  const activeId = conversationId ? Number(conversationId) : null;
  const [q, setQ] = useState("");
  const dq = useDebounced(q, 250);
  const [filter, setFilter] = useState<Filter>("open");

  const status = useResource(waApi.status);
  const users = useResource(authApi.users);
  const list = useResource(() => {
    const params: { q?: string; status?: string; assigned?: string } = {};
    if (dq.trim()) params.q = dq.trim();
    if (filter === "open" || filter === "closed") params.status = filter;
    if (filter === "me" || filter === "unassigned") params.assigned = filter;
    return waApi.conversations(params);
  }, [dq, filter]);

  const reloadList = list.reload;
  const refresh = useCallback(() => void reloadList(), [reloadList]);
  useInterval(refresh, 15_000);

  return (
    <div className="flex h-full min-h-0">
      <div className={cn("flex w-full shrink-0 flex-col border-r border-line md:w-80 lg:w-[22rem]", activeId && "hidden md:flex")}>
        <div className="flex shrink-0 flex-col gap-2 border-b border-line p-3">
          <div className="flex items-center justify-between gap-2">
            <SearchInput placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} className="flex-1" aria-label="Search conversations" />
            {status.data && <ConnectionBadge state={status.data.state} />}
          </div>
          <div className="no-scrollbar -mx-1 flex gap-1 overflow-x-auto px-1">
            {FILTERS.map((f) => (
              <button
                key={f.value}
                type="button"
                onClick={() => setFilter(f.value)}
                className={cn(
                  "h-8 shrink-0 rounded-[4px] px-2.5 text-[13px]",
                  filter === f.value ? "bg-active font-medium text-ink" : "text-muted hover:bg-hover hover:text-ink",
                )}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>
        <div className="scroll-thin min-h-0 flex-1 overflow-y-auto">
          {list.loading && !list.data ? (
            <PageLoader />
          ) : list.error && !list.data ? (
            <ErrorState message={list.error} onRetry={list.reload} />
          ) : !list.data?.length ? (
            <EmptyState icon={MessageCircle} title={q ? "No matching conversations" : "No conversations"} />
          ) : (
            <ul>
              {list.data.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => navigate(`/whatsapp/inbox/${c.id}`)}
                    className={cn("flex w-full gap-3 border-b border-line px-3 py-3 text-left hover:bg-hover", c.id === activeId && "bg-active")}
                  >
                    <Avatar name={displayName(c)} size={36} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-2">
                        <span className={cn("truncate text-sm", c.unread_count ? "font-semibold" : "font-medium")}>{displayName(c)}</span>
                        <span className="shrink-0 text-[11px] text-subtle">{shortStamp(c.last_message_at)}</span>
                      </span>
                      <span className="mt-0.5 flex items-center justify-between gap-2">
                        <span className="truncate text-xs text-muted">{c.last_message_preview || "—"}</span>
                        {c.unread_count > 0 && (
                          <span className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-accent px-1.5 text-[10px] font-semibold text-white">
                            {c.unread_count}
                          </span>
                        )}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className={cn("min-w-0 flex-1", activeId ? "flex" : "hidden md:flex")}>
        {activeId ? (
          <Thread
            key={activeId}
            id={activeId}
            status={status.data}
            users={users.data ?? []}
            onChanged={refresh}
            onBack={() => navigate("/whatsapp/inbox")}
          />
        ) : (
          <EmptyState className="h-full w-full" icon={MessageCircle} title="Select a conversation" />
        )}
      </div>
    </div>
  );
}
