import { useState } from "react";
import { ScrollText } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { EmptyState, ErrorState, PageLoader } from "@/components/ui/Feedback";
import { Select } from "@/components/ui/Form";
import { Page, Toolbar } from "@/components/ui/Page";
import { Table, td, th } from "@/components/ui/Table";
import { useResource } from "@/hooks/useResource";
import { osApi } from "@/services/os";
import { formatDateTime } from "@/utils/format";

export default function SystemActivity() {
  const [connectionId, setConnectionId] = useState("");
  const connections = useResource(osApi.connections);
  const logs = useResource(() => osApi.activity(connectionId ? Number(connectionId) : undefined), [connectionId]);

  return (
    <Page>
      <Toolbar>
        <Select value={connectionId} onChange={(e) => setConnectionId(e.target.value)} className="sm:w-64" aria-label="System">
          <option value="">All systems</option>
          {connections.data?.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
      </Toolbar>
      {logs.loading && !logs.data ? (
        <PageLoader />
      ) : logs.error && !logs.data ? (
        <ErrorState message={logs.error} onRetry={logs.reload} />
      ) : !logs.data?.length ? (
        <EmptyState icon={ScrollText} title="No activity" />
      ) : (
        <Table minWidth={760}>
          <thead>
            <tr>
              <th className={th}>Time</th>
              <th className={th}>System</th>
              <th className={th}>Event</th>
              <th className={th}>Detail</th>
              <th className={th}>Result</th>
            </tr>
          </thead>
          <tbody>
            {logs.data.map((l) => (
              <tr key={l.id}>
                <td className={`${td} whitespace-nowrap text-muted`}>{formatDateTime(l.created_at)}</td>
                <td className={td}>{l.connection_name || "—"}</td>
                <td className={`${td} whitespace-nowrap capitalize`}>{l.event.replace(/_/g, " ")}</td>
                <td className={`${td} max-w-md`}>
                  <span className="line-clamp-2 break-all">{l.detail}</span>
                </td>
                <td className={td}>
                  <Badge tone={l.success ? "success" : "danger"}>{l.success ? "OK" : "Failed"}</Badge>
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </Page>
  );
}
