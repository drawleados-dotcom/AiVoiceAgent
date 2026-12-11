import { useState } from "react";
import { LogOut } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { ErrorState, PageLoader } from "@/components/ui/Feedback";
import { Page } from "@/components/ui/Page";
import { useResource } from "@/hooks/useResource";
import { authApi } from "@/services/auth";
import { toast } from "@/stores/toastStore";
import type { SessionInfo } from "@/types/auth";
import { formatDateTime, relativeTime } from "@/utils/format";
import { deviceIcon, deviceLabel, methodLabel } from "@/modules/account/shared";

export default function SessionsPage() {
  const { data, loading, error, reload, setData } = useResource(authApi.sessions);
  const [revoking, setRevoking] = useState<SessionInfo | null>(null);
  const [revokingOthers, setRevokingOthers] = useState(false);
  const others = data?.filter((s) => !s.current).length ?? 0;

  return (
    <Page className="flex max-w-3xl flex-col gap-4">
      <Card>
        <CardHeader
          title="Active sessions"
          actions={
            others > 0 && (
              <Button size="sm" variant="danger-ghost" icon={LogOut} onClick={() => setRevokingOthers(true)}>
                Sign out other sessions
              </Button>
            )
          }
        />
        {loading && !data ? (
          <PageLoader className="min-h-24" />
        ) : error && !data ? (
          <ErrorState message={error} onRetry={reload} />
        ) : (
          <ul className="divide-y divide-line">
            {data?.map((s) => {
              const Icon = deviceIcon(s.user_agent);
              return (
                <li key={s.id} className="flex items-center gap-3 px-4 py-3">
                  <Icon className="h-4 w-4 shrink-0 text-muted" />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="font-medium">{deviceLabel(s.user_agent)}</span>
                      {s.current && <Badge tone="success">This device</Badge>}
                      <Badge>{methodLabel(s.auth_method)}</Badge>
                    </div>
                    <div className="mt-0.5 truncate text-xs text-muted" title={`Signed in ${formatDateTime(s.created_at)}`}>
                      {s.ip_address ?? "Unknown IP"} · active {relativeTime(s.last_seen_at)}
                    </div>
                  </div>
                  {!s.current && (
                    <Button size="sm" variant="ghost" icon={LogOut} onClick={() => setRevoking(s)}>
                      Sign out
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
      <p className="px-1 text-xs text-muted">Sessions end after 8 hours without activity, and after 7 days at most.</p>

      <ConfirmDialog
        open={!!revoking}
        onClose={() => setRevoking(null)}
        title="Sign out session"
        message={`${deviceLabel(revoking?.user_agent ?? null)} will be signed out.`}
        confirmLabel="Sign out"
        onConfirm={async () => {
          if (!revoking) return;
          await authApi.revokeSession(revoking.id);
          setData((l) => l?.filter((x) => x.id !== revoking.id));
        }}
      />
      <ConfirmDialog
        open={revokingOthers}
        onClose={() => setRevokingOthers(false)}
        title="Sign out other sessions"
        message={`${others} other session${others === 1 ? "" : "s"} will be signed out. This device stays signed in.`}
        confirmLabel="Sign out all"
        onConfirm={async () => {
          await authApi.revokeOtherSessions();
          setData((l) => l?.filter((x) => x.current));
          toast.success("Other sessions signed out");
        }}
      />
    </Page>
  );
}
