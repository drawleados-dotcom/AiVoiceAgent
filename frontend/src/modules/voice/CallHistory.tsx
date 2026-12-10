import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { FileText, PhoneIncoming, PhoneOff, PhoneOutgoing } from "lucide-react";
import { EmptyState, ErrorState, PageLoader } from "@/components/ui/Feedback";
import { Select } from "@/components/ui/Form";
import { IconAction } from "@/components/ui/IconAction";
import { Page, Toolbar } from "@/components/ui/Page";
import { Table, td, th } from "@/components/ui/Table";
import { useResource } from "@/hooks/useResource";
import { CallStatusBadge } from "@/modules/voice/shared";
import { voiceApi } from "@/services/voice";
import { CALL_STATUSES } from "@/utils/constants";
import { formatDateTime, formatDuration } from "@/utils/format";

export default function CallHistory() {
  const navigate = useNavigate();
  const [agentId, setAgentId] = useState("");
  const [status, setStatus] = useState("");
  const [direction, setDirection] = useState("");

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

  const telephony = overview.data?.pipeline.telephony;

  return (
    <Page>
      <Toolbar>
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
          description={telephony === false ? "Calls appear here once telephony is configured on the server." : undefined}
        />
      ) : (
        <Table minWidth={820}>
          <thead>
            <tr>
              <th className={th}>Started</th>
              <th className={th}>Agent</th>
              <th className={th}>Direction</th>
              <th className={th}>From</th>
              <th className={th}>To</th>
              <th className={th}>Status</th>
              <th className={th}>Duration</th>
              <th className={`${th} w-14`} />
            </tr>
          </thead>
          <tbody>
            {calls.data.map((c) => (
              <tr key={c.id} className="hover:bg-surface/50">
                <td className={`${td} whitespace-nowrap`}>{formatDateTime(c.started_at)}</td>
                <td className={td}>{c.agent_name ?? <span className="text-muted">—</span>}</td>
                <td className={td}>
                  <span className="inline-flex items-center gap-1.5">
                    {c.direction === "inbound" ? <PhoneIncoming className="h-3.5 w-3.5 text-muted" /> : <PhoneOutgoing className="h-3.5 w-3.5 text-muted" />}
                    {c.direction === "inbound" ? "Incoming" : "Outgoing"}
                  </span>
                </td>
                <td className={`${td} font-mono text-xs`}>{c.from_number}</td>
                <td className={`${td} font-mono text-xs`}>{c.to_number}</td>
                <td className={td}>
                  <CallStatusBadge status={c.status} />
                </td>
                <td className={td}>{formatDuration(c.duration_seconds)}</td>
                <td className={td}>
                  {c.has_transcript && <IconAction icon={FileText} label="View transcript" onClick={() => navigate(`/voice/transcripts/${c.id}`)} />}
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </Page>
  );
}
