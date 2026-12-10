import { useNavigate } from "react-router-dom";
import { ArrowRight, Server } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader, StatCard } from "@/components/ui/Card";
import { EmptyState, ErrorState, PageLoader } from "@/components/ui/Feedback";
import { Page } from "@/components/ui/Page";
import { useResource } from "@/hooks/useResource";
import { HealthBadge, categoryLabel } from "@/modules/os/shared";
import { osApi } from "@/services/os";
import { cn } from "@/utils/cn";
import { formatDateTime, relativeTime } from "@/utils/format";

export default function OsOverview() {
  const navigate = useNavigate();
  const overview = useResource(osApi.overview);
  const connections = useResource(osApi.connections);
  const activity = useResource(() => osApi.activity());

  if (overview.loading && !overview.data) return <PageLoader />;
  if (overview.error || !overview.data) return <ErrorState message={overview.error ?? "Could not load overview."} onRetry={overview.reload} />;
  const o = overview.data;

  return (
    <Page>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <StatCard label="Connected systems" value={o.total} />
        <StatCard label="Healthy" value={o.healthy} />
        <StatCard label="Down" value={o.down} />
        <StatCard label="Pending approvals" value={o.pending_approvals} />
        <StatCard label="Executed (24h)" value={o.executed_24h} />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader
            title="System health"
            actions={
              <Button size="sm" variant="ghost" onClick={() => navigate("/os/systems")}>
                Manage <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            }
          />
          {!connections.data?.length ? (
            <EmptyState
              icon={Server}
              title="No systems connected"
              action={
                <Button variant="primary" onClick={() => navigate("/os/systems?new=1")}>
                  Add connection
                </Button>
              }
            />
          ) : (
            <ul className="divide-y divide-line">
              {connections.data.map((c) => (
                <li key={c.id} className="flex items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium">{c.name}</div>
                    <div className="truncate text-xs text-muted">
                      {categoryLabel(c.category)} · {c.last_checked_at ? `checked ${relativeTime(c.last_checked_at)}` : "never checked"}
                      {c.last_latency_ms != null ? ` · ${c.last_latency_ms} ms` : ""}
                    </div>
                  </div>
                  <HealthBadge status={c.status} />
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardHeader
            title="Recent activity"
            actions={
              <Button size="sm" variant="ghost" onClick={() => navigate("/os/activity")}>
                View all <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            }
          />
          {!activity.data?.length ? (
            <p className="px-4 py-10 text-center text-sm text-muted">No activity yet.</p>
          ) : (
            <ul className="divide-y divide-line">
              {activity.data.slice(0, 8).map((a) => (
                <li key={a.id} className="flex gap-3 px-4 py-3">
                  <span className={cn("mt-1.5 h-2 w-2 shrink-0 rounded-full", a.success ? "bg-success" : "bg-danger")} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm">{a.detail || a.event.replace(/_/g, " ")}</div>
                    <div className="text-xs text-muted" title={formatDateTime(a.created_at)}>
                      {a.connection_name || "—"} · {relativeTime(a.created_at)}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </Page>
  );
}
