import { useState } from "react";
import { Activity, Pencil, Server } from "lucide-react";
import { ConfiguredBadge } from "@/components/ui/Badge";
import { EmptyState, ErrorState, PageLoader } from "@/components/ui/Feedback";
import { IconAction } from "@/components/ui/IconAction";
import { Page } from "@/components/ui/Page";
import { Table, td, th } from "@/components/ui/Table";
import { useResource } from "@/hooks/useResource";
import { ConnectionModal, HealthBadge, PermissionBadges } from "@/modules/os/shared";
import { errorMessage } from "@/services/api";
import { osApi } from "@/services/os";
import { toast } from "@/stores/toastStore";
import type { OsConnection } from "@/types/os";
import { OS_AUTH_TYPES } from "@/utils/constants";

export default function ApiConnections() {
  const { data, loading, error, reload, setData } = useResource(osApi.connections);
  const [editing, setEditing] = useState<OsConnection | null>(null);
  const [checking, setChecking] = useState<number | null>(null);

  const upsert = (c: OsConnection) => setData((l) => l?.map((x) => (x.id === c.id ? c : x)));

  const check = async (c: OsConnection) => {
    setChecking(c.id);
    try {
      const updated = await osApi.check(c.id);
      upsert(updated);
      if (updated.status === "down") toast.error(`${c.name}: ${updated.last_error ?? "unreachable"}`);
      else toast.success(`${c.name}: HTTP OK in ${updated.last_latency_ms} ms`);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setChecking(null);
    }
  };

  if (loading && !data) return <PageLoader />;
  if (error && !data) return <ErrorState message={error} onRetry={reload} />;
  if (!data?.length) return <EmptyState icon={Server} title="No API connections" description="Add a system under Connected Systems." />;

  return (
    <Page>
      <Table minWidth={960}>
        <thead>
          <tr>
            <th className={th}>System</th>
            <th className={th}>Base URL</th>
            <th className={th}>Authentication</th>
            <th className={th}>Health path</th>
            <th className={th}>Sync path</th>
            <th className={th}>Allowed</th>
            <th className={th}>Health</th>
            <th className={`${th} w-24`} />
          </tr>
        </thead>
        <tbody>
          {data.map((c) => (
            <tr key={c.id} className="hover:bg-surface/50">
              <td className={`${td} font-medium`}>{c.name}</td>
              <td className={`${td} max-w-56 truncate font-mono text-xs`} title={c.base_url}>
                {c.base_url}
              </td>
              <td className={td}>
                <div className="flex flex-col gap-1">
                  <span className="text-xs">{OS_AUTH_TYPES.find((a) => a.value === c.auth_type)?.label}</span>
                  {c.auth_type !== "none" && <ConfiguredBadge ok={c.has_credentials} okLabel="Credentials stored" noLabel="No credentials" />}
                </div>
              </td>
              <td className={`${td} font-mono text-xs`}>{c.health_path || "/"}</td>
              <td className={`${td} font-mono text-xs`}>{c.sync_path || "—"}</td>
              <td className={td}>
                <PermissionBadges permissions={c.permissions} />
              </td>
              <td className={td}>
                <HealthBadge status={c.status} />
              </td>
              <td className={td}>
                <div className="flex justify-end gap-1">
                  <IconAction icon={Activity} label="Test connection" disabled={checking === c.id || !c.is_active} onClick={() => void check(c)} />
                  <IconAction icon={Pencil} label="Edit API configuration" onClick={() => setEditing(c)} />
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </Table>
      <ConnectionModal open={!!editing} connection={editing} onClose={() => setEditing(null)} onSaved={upsert} />
    </Page>
  );
}
