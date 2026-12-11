import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { AtSign, LogIn, Mail } from "lucide-react";
import { GoogleSignIn } from "@/components/auth/GoogleSignIn";
import { EmailProviderIcon, GoogleMark } from "@/components/auth/ProviderMarks";
import { Badge, ConfiguredBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { PageLoader } from "@/components/ui/Feedback";
import { Page } from "@/components/ui/Page";
import { useResource } from "@/hooks/useResource";
import { errorMessage } from "@/services/api";
import { authApi } from "@/services/auth";
import { useAuthStore } from "@/stores/authStore";
import { toast } from "@/stores/toastStore";

const iconClass = "h-4 w-4 shrink-0 text-muted";

function MethodRow({
  icon,
  title,
  detail,
  status,
  action,
}: {
  icon: ReactNode;
  title: string;
  detail: ReactNode;
  status: ReactNode;
  action?: ReactNode;
}) {
  return (
    <li className="flex flex-wrap items-center gap-3 px-4 py-3">
      <span className="flex w-4 shrink-0 justify-center">{icon}</span>
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium text-ink">{title}</div>
        <div className="mt-0.5 truncate text-xs text-muted">{detail}</div>
      </div>
      {status}
      {action}
    </li>
  );
}

const linkClass = "text-[13px] font-medium text-accent hover:text-accent-hover";

function MethodsCard() {
  const user = useAuthStore((s) => s.user);
  if (!user) return null;
  const pw = user.has_password;
  return (
    <Card>
      <CardHeader title="How you sign in" />
      <ul className="divide-y divide-line">
        <MethodRow
          icon={
            user.email_verified_at ? (
              <EmailProviderIcon email={user.email} googleEmail={user.google_email} />
            ) : (
              <Mail className={iconClass} strokeWidth={1.8} />
            )
          }
          title="Email and password"
          detail={
            <>
              {user.email}
              {user.email_verified_at ? " · verified" : " · not verified"}
            </>
          }
          status={<ConfiguredBadge ok={pw} okLabel="On" noLabel="Needs password" />}
          action={
            !pw ? (
              <Link to="/account/password" className={linkClass}>
                Set password
              </Link>
            ) : (
              !user.email_verified_at && (
                <Link to="/account/profile" className={linkClass}>
                  Verify
                </Link>
              )
            )
          }
        />
        <MethodRow
          icon={<AtSign className={iconClass} strokeWidth={1.8} />}
          title="User ID and password"
          detail={user.username ? <span className="font-mono">{user.username}</span> : "No User ID yet"}
          status={<ConfiguredBadge ok={!!user.username && pw} okLabel="On" noLabel="Off" />}
          action={
            <Link to="/account/user-id" className={linkClass}>
              {user.username ? "Change" : "Set up"}
            </Link>
          }
        />
        <MethodRow
          icon={user.google_linked ? <GoogleMark className="h-4 w-4" /> : <LogIn className={iconClass} strokeWidth={1.8} />}
          title="Google"
          detail={user.google_linked ? user.google_email : "Not linked"}
          status={<ConfiguredBadge ok={user.google_linked} okLabel="On" noLabel="Off" />}
        />
      </ul>
    </Card>
  );
}

function GoogleCard() {
  const { user, setUser } = useAuthStore();
  const providers = useResource(authApi.providers);
  const [busy, setBusy] = useState(false);
  const [unlinking, setUnlinking] = useState(false);
  if (!user) return null;

  const link = async (credential: string) => {
    setBusy(true);
    try {
      setUser(await authApi.linkGoogle(credential));
      toast.success("Google account linked");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader title="Google Sign-In" actions={<ConfiguredBadge ok={user.google_linked} okLabel="Linked" noLabel="Not linked" />} />
      <CardBody className="flex flex-col gap-3">
        {user.google_linked ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-sm text-ink">{user.google_email}</span>
            <Button variant="danger-ghost" onClick={() => setUnlinking(true)} disabled={!user.has_password} title={user.has_password ? undefined : "Set a password first"}>
              Unlink
            </Button>
          </div>
        ) : providers.loading && !providers.data ? (
          <PageLoader className="min-h-12" />
        ) : (
          <div className="max-w-sm">
            {busy ? <PageLoader className="min-h-10" /> : <GoogleSignIn config={providers.data?.google} onCredential={(c) => void link(c)} text="signin_with" />}
            {providers.data?.google.enabled && <p className="mt-2 text-xs text-muted">Use the Google account for {user.email}.</p>}
          </div>
        )}
        {user.google_linked && !user.has_password && (
          <p className="text-xs text-muted">
            <Badge tone="warning" className="mr-1.5">Tip</Badge>
            Set a password before unlinking Google, or you will be locked out.
          </p>
        )}
      </CardBody>
      <ConfirmDialog
        open={unlinking}
        onClose={() => setUnlinking(false)}
        title="Unlink Google account"
        message="You will only be able to sign in with your password."
        confirmLabel="Unlink"
        onConfirm={async () => {
          setUser(await authApi.unlinkGoogle());
          toast.success("Google account unlinked");
        }}
      />
    </Card>
  );
}

export default function SignInMethodsPage() {
  return (
    <Page className="flex max-w-3xl flex-col gap-4">
      <MethodsCard />
      <GoogleCard />
    </Page>
  );
}
