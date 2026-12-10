import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Activity, Pencil, Plus, RefreshCw, Server, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmptyState, ErrorState, PageLoader } from "@/components/ui/Feedback";
import { Menu } from "@/components/ui/Menu";
import { Page, Toolbar } from "@/components/ui/Page";
import { useResource } from "@/hooks/useResource";
import { ConnectionModal, HealthBadge, categoryLabel } from "@/modules/os/shared";
import { errorMessage } from "@/services/api";
import { osApi } from "@/services/os";
import { toast } from "@/stores/toastStore";
import type { OsConnection } from "@/types/os";
import { formatDateTime, relativeTime } from "@/utils/format";

export default function ConnectedSystems() {
  const [params, setParams] = useSearchParams();
  const { data, loading, error, reload, setData } = useResource(osApi.connections);
  const [modal, setModal] = useState<{ open: boolean; connection: OsConnection | null }>({ open: params.get("new") === "1", connection: null });
  const [removing, setRemoving] = useState<OsConnection | null>(null);
  const [busy, setBusy] = useState<Record<number, "check" | "sync" | undefined>>({});

  const upsert = (c: OsConnection) => setData((l) => (l?.some((x) => x.id === c.id) ? l.map((x) => (x.id === c.id ? c : x)) : [...(l ?? []), c]));

  const run = async (c: OsConnection, kind: "check" | "sync") => {
    setBusy((b) => ({ ...b, [c.id]: kind }));
    try {
      const updated = kind === "check" ? await osApi.check(c.id) : await osApi.sync(c.id);
      upsert(updated);
      if (kind === "check") {
        if (updated.status === "down") toast.error(`${c.name}: ${updated.last_error ?? "unreachable"}`);
        else toast.success(`${c.name} is reachable`);
      } else if (updated.sync_status === "ok") toast.success(`${c.name} synced`);
      else toast.error(`${c.name}: sync failed`);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy((b) => ({ ...b, [c.id]: undefined }));
    }
  };

  const closeModal = () => {
    setModal({ open: false, connection: null });
    if (params.get("new")) setParams({}, { replace: true });
  };

  if (loading && !data) return <PageLoader />;
  if (error && !data) return <ErrorState message={error} onRetry={reload} />;

  return (
    <Page>
      <Toolbar
        actions={
          <Button variant="primary" icon={Plus} onClick={() => setModal({ open: true, connection: null })}>
            Add connection
          </Button>
        }
      />
      {!data?.length ? (
        <EmptyState icon={Server} title="No systems connected" description="Connect an ERP or business system through its HTTP API." />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {data.map((c) => (
            <div key={c.id} className="flex flex-col rounded-lg border border-line bg-white">
              <div className="flex items-start gap-2 p-4 pb-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate text-sm font-semibold">{c.name}</span>
                    <Badge>{categoryLabel(c.category)}</Badge>
                    {!c.is_active && <Badge tone="warning">Disabled</Badge>}
                  </div>
                  <div className="mt-1 truncate font-mono text-xs text-muted" title={c.base_url}>
                    {c.base_url}
                  </div>
                </div>
                <Menu
                  items={[
                    { label: "Edit", icon: Pencil, onClick: () => setModal({ open: true, connection: c }) },
                    { label: "Remove", icon: Trash2, danger: true, onClick: () => setRemoving(c) },
                  ]}
                />
              </div>
              <dl className="grid grid-cols-2 gap-3 border-t border-line px-4 py-3 text-xs">
                <div>
                  <dt className="text-muted">Health</dt>
                  <dd className="mt-1">
                    <HealthBadge status={c.status} />
                  </dd>
                </div>
                <div>
                  <dt className="text-muted">Last check</dt>
                  <dd className="mt-1 text-ink" title={formatDateTime(c.last_checked_at)}>
                    {c.last_checked_at ? relativeTime(c.last_checked_at) : "Never"}
                    {c.last_latency_ms != null && <span className="text-muted"> · {c.last_latency_ms} ms</span>}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted">Data sync</dt>
                  <dd className="mt-1">
                    <Badge tone={c.sync_status === "ok" ? "success" : c.sync_status === "failed" ? "danger" : "neutral"}>
                      {c.sync_status === "ok" ? "Synced" : c.sync_status === "failed" ? "Failed" : c.sync_path ? "Not synced" : "Not set up"}
                    </Badge>
                  </dd>
                </div>
                <div>
                  <dt className="text-muted">Last sync</dt>
                  <dd className="mt-1 text-ink" title={formatDateTime(c.last_synced_at)}>
                    {c.last_synced_at ? relativeTime(c.last_synced_at) : "—"}
                  </dd>
                </div>
              </dl>
              {c.last_error && <p className="mx-4 mb-3 truncate rounded bg-danger-soft px-2 py-1 text-xs text-danger" title={c.last_error}>{c.last_error}</p>}
              <div className="mt-auto flex gap-2 border-t border-line p-3">
                <Button size="sm" icon={Activity} className="flex-1" loading={busy[c.id] === "check"} disabled={!c.is_active} onClick={() => run(c, "check")}>
                  Check health
                </Button>
                <Button
                  size="sm"
                  icon={RefreshCw}
                  className="flex-1"
                  loading={busy[c.id] === "sync"}
                  disabled={!c.sync_path || !c.is_active}
                  onClick={() => run(c, "sync")}
                >
                  Sync
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      <ConnectionModal open={modal.open} connection={modal.connection} onClose={closeModal} onSaved={upsert} />
      <ConfirmDialog
        open={!!removing}
        onClose={() => setRemoving(null)}
        title="Remove connection"
        message={<>“{removing?.name}”, its stored credentials and action requests will be removed. The audit log is kept.</>}
        confirmLabel="Remove"
        onConfirm={async () => {
          if (!removing) return;
          await osApi.deleteConnection(removing.id);
          setData((l) => l?.filter((x) => x.id !== removing.id));
          toast.success("Connection removed");
        }}
      />
    </Page>
  );
}
