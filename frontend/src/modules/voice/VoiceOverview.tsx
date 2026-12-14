import { useNavigate } from "react-router-dom";
import { ArrowRight, AudioLines } from "lucide-react";
import { ConfiguredBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardBody, CardHeader, StatCard } from "@/components/ui/Card";
import { EmptyState, ErrorState, PageLoader } from "@/components/ui/Feedback";
import { Page } from "@/components/ui/Page";
import { Table, td, th } from "@/components/ui/Table";
import { useResource } from "@/hooks/useResource";
import { voiceApi } from "@/services/voice";
import { formatDuration } from "@/utils/format";

export default function VoiceOverview() {
  const navigate = useNavigate();
  const { data, loading, error, reload } = useResource(voiceApi.overview);

  if (loading && !data) return <PageLoader />;
  if (error || !data) return <ErrorState message={error ?? "Could not load overview."} onRetry={reload} />;

  const steps = [
    { label: "Phone line (Exotel)", ok: data.pipeline.telephony },
    { label: "Realtime AI voice (Gemini Live)", ok: data.pipeline.voice_ai },
    { label: "AI model (call summaries)", ok: data.pipeline.ai },
    { label: "WhatsApp (follow-ups)", ok: data.pipeline.whatsapp },
  ];

  return (
    <Page>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <StatCard label="Agents" value={data.total_agents} />
        <StatCard label="Active agents" value={data.active_agents} />
        <StatCard label="Total calls" value={data.total_calls} />
        <StatCard label="Completed calls" value={data.completed_calls} />
        <StatCard label="Avg. duration" value={data.total_calls ? formatDuration(data.avg_duration_seconds) : "—"} />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader title="Voice pipeline" />
          <CardBody className="flex flex-col gap-1">
            {steps.map((s, i) => (
              <div key={s.label} className="flex items-center justify-between gap-3 py-1.5">
                <div className="flex items-center gap-2.5 text-sm text-ink">
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-surface text-xs text-muted">{i + 1}</span>
                  {s.label}
                </div>
                <ConfiguredBadge ok={s.ok} />
              </div>
            ))}
            {!data.pipeline.telephony && (
              <p className="mt-2 text-xs text-muted">
                Calling stays off until Exotel is connected in{" "}
                <button type="button" className="font-medium text-accent hover:underline" onClick={() => navigate("/voice/settings")}>
                  Voice Settings
                </button>
                .
              </p>
            )}
          </CardBody>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader
            title="Agent performance"
            actions={
              <Button size="sm" variant="ghost" onClick={() => navigate("/voice/agents")}>
                Manage agents <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            }
          />
          {data.performance.length === 0 ? (
            <EmptyState
              icon={AudioLines}
              title="No voice agents"
              action={
                <Button variant="primary" onClick={() => navigate("/voice/agents?new=1")}>
                  Create agent
                </Button>
              }
            />
          ) : (
            <div className="p-3">
              <Table minWidth={520} className="border-0">
                <thead>
                  <tr>
                    <th className={th}>Agent</th>
                    <th className={th}>Calls</th>
                    <th className={th}>Completed</th>
                    <th className={th}>Completion</th>
                    <th className={th}>Avg. duration</th>
                  </tr>
                </thead>
                <tbody>
                  {data.performance.map((p) => (
                    <tr key={p.agent_id}>
                      <td className={`${td} font-medium`}>{p.agent_name}</td>
                      <td className={td}>{p.total_calls}</td>
                      <td className={td}>{p.completed_calls}</td>
                      <td className={td}>{p.total_calls ? `${Math.round(p.completion_rate * 100)}%` : "—"}</td>
                      <td className={td}>{p.total_calls ? formatDuration(p.avg_duration_seconds) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </div>
          )}
        </Card>
      </div>
    </Page>
  );
}
