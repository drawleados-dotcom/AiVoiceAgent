import { AtSign, History, KeyRound, LogIn, LogOut, MailCheck, ShieldCheck, UserCog, type LucideIcon } from "lucide-react";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { EmptyState, ErrorState, PageLoader } from "@/components/ui/Feedback";
import { Page } from "@/components/ui/Page";
import { useResource } from "@/hooks/useResource";
import { authApi } from "@/services/auth";
import type { SignInEntry } from "@/types/auth";
import { formatDateTime, relativeTime } from "@/utils/format";
import { deviceIcon, deviceLabel, methodLabel } from "@/modules/account/shared";

const EVENT_ICONS: Record<string, LucideIcon> = {
  password_changed: KeyRound,
  password_set: KeyRound,
  password_reset: KeyRound,
  username_changed: AtSign,
  email_verified: MailCheck,
  email_changed: MailCheck,
  google_linked: LogIn,
  google_unlinked: LogIn,
  sessions_revoked: LogOut,
  user_created: ShieldCheck,
  user_updated: UserCog,
  user_deleted: UserCog,
};

const STATUS: Record<SignInEntry["status"], { label: string; tone: BadgeTone }> = {
  active: { label: "Active", tone: "success" },
  signed_out: { label: "Signed out", tone: "neutral" },
  expired: { label: "Expired", tone: "neutral" },
};

export default function SecurityActivityPage() {
  const { data, loading, error, reload } = useResource(authApi.securityActivity);

  if (loading && !data) return <PageLoader />;
  if (error && !data) return <ErrorState message={error} onRetry={reload} />;
  if (!data) return null;

  return (
    <Page className="flex max-w-3xl flex-col gap-4">
      <Card>
        <CardHeader title="Account changes" />
        {!data.events.length ? (
          <EmptyState icon={History} title="No changes yet" description="Password, email, User ID and sign-in method changes will appear here." className="py-8" />
        ) : (
          <ul className="divide-y divide-line">
            {data.events.map((e) => {
              const Icon = EVENT_ICONS[e.action] ?? History;
              return (
                <li key={e.id} className="flex items-start gap-3 px-4 py-3">
                  <Icon className="mt-0.5 h-4 w-4 shrink-0 text-muted" strokeWidth={1.8} />
                  <div className="min-w-0 flex-1 text-sm text-ink">{e.summary}</div>
                  <span className="shrink-0 text-xs text-muted" title={formatDateTime(e.created_at)}>
                    {relativeTime(e.created_at)}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <Card>
        <CardHeader title="Recent sign-ins" />
        <ul className="divide-y divide-line">
          {data.sign_ins.map((s) => {
            const Icon = deviceIcon(s.user_agent);
            const status = STATUS[s.status];
            return (
              <li key={s.id} className="flex items-center gap-3 px-4 py-3">
                <Icon className="h-4 w-4 shrink-0 text-muted" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-medium">{deviceLabel(s.user_agent)}</span>
                    {s.current && <Badge tone="success">This device</Badge>}
                    <Badge>{methodLabel(s.auth_method)}</Badge>
                  </div>
                  <div className="mt-0.5 truncate text-xs text-muted">
                    {formatDateTime(s.created_at)} · {s.ip_address ?? "Unknown IP"}
                  </div>
                </div>
                {!s.current && (
                  <Badge tone={status.tone} dot>
                    {status.label}
                  </Badge>
                )}
              </li>
            );
          })}
        </ul>
      </Card>
      <p className="px-1 text-xs text-muted">Don't recognise a sign-in? Change your password: that signs out every other device.</p>
    </Page>
  );
}
