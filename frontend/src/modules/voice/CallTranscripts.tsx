import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, FileText, Headphones, MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { EmptyState, ErrorState, PageLoader } from "@/components/ui/Feedback";
import { useResource } from "@/hooks/useResource";
import { CallStatusBadge, FollowupBadge } from "@/modules/voice/shared";
import { voiceApi } from "@/services/voice";
import { useAuthStore } from "@/stores/authStore";
import { cn } from "@/utils/cn";
import { formatDateTime, formatDuration } from "@/utils/format";
import { hasPermission } from "@/utils/permissions";

function offset(ms: number) {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function TranscriptView({ callId }: { callId: number }) {
  const { data, loading, error, reload } = useResource(() => voiceApi.call(callId), [callId]);
  const canWhatsApp = hasPermission(useAuthStore((s) => s.user), "whatsapp.manage");
  if (loading && !data) return <PageLoader />;
  if (error || !data) return <ErrorState message={error ?? "Could not load call."} onRetry={reload} />;
  return (
    <div className="flex h-full flex-col">
      <div className="shrink-0 border-b border-line px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold">{data.agent_name ?? "Call"}</span>
          <CallStatusBadge status={data.status} />
          <FollowupBadge call={data} />
        </div>
        <div className="mt-0.5 text-xs text-muted">
          {formatDateTime(data.started_at)} · {formatDuration(data.duration_seconds)} · {data.from_number} → {data.to_number}
          {data.contact_name ? ` · ${data.contact_name}` : ""}
        </div>
        {data.summary && <p className="mt-2 text-sm text-ink">{data.summary}</p>}
        {data.error && <p className="mt-2 text-sm text-danger">{data.error}</p>}
        {data.followup_detail && data.followup_status !== "pending" && <p className="mt-1 text-xs text-muted">WhatsApp: {data.followup_detail}</p>}
        {(data.recording_url || (data.conversation_id && canWhatsApp)) && (
          <div className="mt-2 flex flex-wrap gap-2">
            {data.recording_url && (
              <a href={data.recording_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-sm font-medium text-accent hover:underline">
                <Headphones className="h-4 w-4" /> Recording
              </a>
            )}
            {data.conversation_id && canWhatsApp && (
              <Link to={`/whatsapp/inbox/${data.conversation_id}`} className="inline-flex items-center gap-1.5 text-sm font-medium text-accent hover:underline">
                <MessageCircle className="h-4 w-4" /> WhatsApp chat
              </Link>
            )}
          </div>
        )}
      </div>
      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-4 py-4">
        {data.transcript.length === 0 ? (
          <p className="text-sm text-muted">No transcript for this call.</p>
        ) : (
          <ol className="flex flex-col gap-3">
            {data.transcript.map((t) => (
              <li key={t.id} className={cn("flex flex-col", t.speaker === "agent" ? "items-start" : "items-end")}>
                <span className="mb-1 text-[11px] text-subtle">
                  {t.speaker === "agent" ? "Agent" : "Caller"} · {offset(t.offset_ms)}
                </span>
                <span
                  className={cn(
                    "max-w-[85%] whitespace-pre-wrap rounded-2xl px-3.5 py-2 text-sm",
                    t.speaker === "agent" ? "rounded-bl-md border border-line bg-white" : "rounded-br-md bg-surface",
                  )}
                >
                  {t.text}
                </span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}

export default function CallTranscripts() {
  const navigate = useNavigate();
  const { callId } = useParams();
  const selected = callId ? Number(callId) : null;
  const calls = useResource(() => voiceApi.calls({ with_transcript: true }));

  if (calls.loading && !calls.data) return <PageLoader />;
  if (calls.error) return <ErrorState message={calls.error} onRetry={calls.reload} />;
  if (!calls.data?.length) return <EmptyState icon={FileText} title="No transcripts yet" />;

  return (
    <div className="flex h-full min-h-[480px]">
      <div className={cn("scroll-thin w-full shrink-0 overflow-y-auto border-r border-line md:w-80", selected && "hidden md:block")}>
        <ul>
          {calls.data.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                onClick={() => navigate(`/voice/transcripts/${c.id}`)}
                className={cn("w-full border-b border-line px-4 py-3 text-left hover:bg-hover", c.id === selected && "bg-active")}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-sm font-medium">{c.agent_name ?? "Call"}</span>
                  <span className="shrink-0 text-xs text-muted">{formatDuration(c.duration_seconds)}</span>
                </div>
                <div className="mt-0.5 truncate text-xs text-muted">
                  {formatDateTime(c.started_at)} · {c.direction === "inbound" ? c.from_number : c.to_number}
                </div>
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div className={cn("min-w-0 flex-1", !selected && "hidden md:block")}>
        {selected ? (
          <div className="flex h-full flex-col">
            <div className="shrink-0 border-b border-line px-2 py-1 md:hidden">
              <Button variant="ghost" size="sm" onClick={() => navigate("/voice/transcripts")}>
                <ArrowLeft className="h-4 w-4" /> Calls
              </Button>
            </div>
            <div className="min-h-0 flex-1">
              <TranscriptView callId={selected} />
            </div>
          </div>
        ) : (
          <EmptyState className="h-full" icon={FileText} title="Select a call" />
        )}
      </div>
    </div>
  );
}
