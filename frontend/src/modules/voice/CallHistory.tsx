import { useCallback, useState } from "react";
import { useNavigate } from "react-router-dom";
import { FileText, MessageCircle, Phone, PhoneIncoming, PhoneOff, PhoneOutgoing } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { EmptyState, ErrorState, PageLoader } from "@/components/ui/Feedback";
import { Select } from "@/components/ui/Form";
import { IconAction } from "@/components/ui/IconAction";
import { Page, Toolbar } from "@/components/ui/Page";
import { Table, td, th } from "@/components/ui/Table";
import { useInterval } from "@/hooks/useInterval";
import { useResource } from "@/hooks/useResource";
import { CallStatusBadge, FollowupBadge, isLiveCall, PlaceCallModal } from "@/modules/voice/shared";
import { voiceApi } from "@/services/voice";
import { useAuthStore } from "@/stores/authStore";
import { CALL_STATUSES } from "@/utils/constants";
import { formatDateTime, formatDuration } from "@/utils/format";
import { hasPermission } from "@/utils/permissions";

export default function CallHistory() {
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const canWhatsApp = hasPermission(user, "whatsapp.manage");
  const [agentId, setAgentId] = useState("");
  const [status, setStatus] = useState("");
  const [direction, setDirection] = useState("");
  const [calling, setCalling] = useState(false);

  const agents = useResource(voiceApi.agents);
  const overview = useResource(voiceApi.overview);
  const calls = useResource(
    () =>
      voiceApi.calls({
        agent_id: agentId ? Number(agentId) : undefined,
        status: status || undefined,
        direction: direction || undefined,
      }),
    [agentId, status, direction],
  );

  // Refresh while a call is being set up or in progress, and briefly after (summary, follow-up).
  const live = calls.data?.some((c) => isLiveCall(c) || c.followup_status === "pending");
  const reloadCalls = calls.reload;
  const refresh = useCallback(() => {
    if (live) void reloadCalls();
  }, [live, reloadCalls]);
  useInterval(refresh, 4000);

  const telephony = overview.data?.pipeline.telephony;

  return (
    <Page>
      <Toolbar
        actions={
          <Button variant="primary" icon={Phone} onClick={() => setCalling(true)} disabled={telephony === false} title={telephony === false ? "Connect Exotel in Voice Settings first" : undefined}>
            New call
          </Button>
        }
      >
        <Select value={agentId} onChange={(e) => setAgentId(e.target.value)} aria-label="Agent" className="sm:w-48">
          <option value="">All agents</option>
          {agents.data?.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </Select>
        <Select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status" className="sm:w-40">
          <option value="">All statuses</option>
          {CALL_STATUSES.map((s) => (
            <option key={s} value={s}>
              {s.replace(/_/g, " ")}
            </option>
          ))}
        </Select>
        <Select value={direction} onChange={(e) => setDirection(e.target.value)} aria-label="Direction" className="sm:w-40">
          <option value="">All directions</option>
          <option value="inbound">Incoming</option>
          <option value="outbound">Outgoing</option>
        </Select>
      </Toolbar>

      {calls.loading && !calls.data ? (
        <PageLoader />
      ) : calls.error ? (
        <ErrorState message={calls.error} onRetry={calls.reload} />
      ) : !calls.data?.length ? (
        <EmptyState
          icon={PhoneOff}
          title="No calls recorded"
          description={telephony === false ? "Connect Exotel in Voice Settings to make and answer calls." : "Calls appear here as soon as they start."}
        />
      ) : (
        <Table minWidth={900}>
          <thead>
            <tr>
              <th className={th}>Started</th>
              <th className={th}>Agent</th>
              <th className={th}>Direction</th>
              <th className={th}>Customer</th>
              <th className={th}>Status</th>
              <th className={th}>Duration</th>
              <th className={th}>Follow-up</th>
              <th className={`${th} w-20`} />
            </tr>
          </thead>
          <tbody>
            {calls.data.map((c) => {
              const customer = c.direction === "inbound" ? c.from_number : c.to_number;
              return (
                <tr key={c.id} className="hover:bg-surface/50">
                  <td className={`${td} whitespace-nowrap`}>{formatDateTime(c.started_at)}</td>
                  <td className={td}>{c.agent_name ?? <span className="text-muted">—</span>}</td>
                  <td className={td}>
                    <span className="inline-flex items-center gap-1.5">
                      {c.direction === "inbound" ? <PhoneIncoming className="h-3.5 w-3.5 text-muted" /> : <PhoneOutgoing className="h-3.5 w-3.5 text-muted" />}
                      {c.direction === "inbound" ? "Incoming" : "Outgoing"}
                    </span>
                  </td>
                  <td className={td}>
                    {c.contact_name && <div className="text-sm">{c.contact_name}</div>}
                    <div className="font-mono text-xs text-muted">{customer}</div>
                  </td>
                  <td className={td}>
                    <span title={c.error ?? undefined}>
                      <CallStatusBadge status={c.status} />
                    </span>
                  </td>
                  <td className={td}>{c.duration_seconds ? formatDuration(c.duration_seconds) : <span className="text-muted">—</span>}</td>
                  <td className={td}>
                    <FollowupBadge call={c} />
                  </td>
                  <td className={td}>
                    <div className="flex justify-end gap-1">
                      {c.conversation_id && canWhatsApp && (
                        <IconAction icon={MessageCircle} label="Open WhatsApp chat" onClick={() => navigate(`/whatsapp/inbox/${c.conversation_id}`)} />
                      )}
                      {c.has_transcript && <IconAction icon={FileText} label="View transcript" onClick={() => navigate(`/voice/transcripts/${c.id}`)} />}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      )}

      <PlaceCallModal open={calling} onClose={() => setCalling(false)} onPlaced={() => void calls.reload()} />
    </Page>
  );
}
