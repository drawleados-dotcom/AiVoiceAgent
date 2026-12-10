import { useState, type FormEvent } from "react";
import { Eye, EyeOff, LogOut, Monitor, Smartphone } from "lucide-react";
import { GoogleSignIn } from "@/components/auth/GoogleSignIn";
import { Badge, ConfiguredBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { ErrorState, PageLoader } from "@/components/ui/Feedback";
import { Field, Input } from "@/components/ui/Form";
import { Page } from "@/components/ui/Page";
import { useResource } from "@/hooks/useResource";
import { PASSWORD_HINT, passwordProblem } from "@/pages/ChangePasswordPage";
import { errorMessage } from "@/services/api";
import { authApi } from "@/services/auth";
import { useAuthStore } from "@/stores/authStore";
import { toast } from "@/stores/toastStore";
import type { SessionInfo } from "@/types/auth";
import { formatDateTime, relativeTime } from "@/utils/format";

function PasswordCard() {
  const { user, setAuth } = useAuthStore();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (user?.has_password && !current) errs.current = "Enter your current password.";
    const p = passwordProblem(next);
    if (p) errs.next = p;
    else if (next === current) errs.next = "Choose a different password.";
    if (confirm !== next) errs.confirm = "Passwords do not match.";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    try {
      setAuth(await authApi.changePassword(current || null, next));
      setCurrent("");
      setNext("");
      setConfirm("");
      toast.success("Password updated. Other sessions were signed out.");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const type = show ? "text" : "password";

  return (
    <Card>
      <CardHeader title={user?.has_password ? "Change password" : "Set a password"} />
      <CardBody>
        <form onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
          <input type="email" autoComplete="username" value={user?.email ?? ""} readOnly hidden />
          {user?.has_password && (
            <Field label="Current password" error={errors.current} className="sm:col-span-2 sm:max-w-[calc(50%-0.5rem)]">
              {(id) => <Input id={id} type={type} autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />}
            </Field>
          )}
          <Field label="New password" error={errors.next} hint={PASSWORD_HINT}>
            {(id) => <Input id={id} type={type} autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />}
          </Field>
          <Field label="Confirm new password" error={errors.confirm}>
            {(id) => <Input id={id} type={type} autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />}
          </Field>
          <div className="flex flex-wrap items-center justify-between gap-2 sm:col-span-2">
            <Button variant="ghost" size="sm" icon={show ? EyeOff : Eye} onClick={() => setShow((s) => !s)}>
              {show ? "Hide passwords" : "Show passwords"}
            </Button>
            <Button type="submit" variant="primary" loading={busy}>
              Update password
            </Button>
          </div>
        </form>
      </CardBody>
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

function deviceLabel(ua: string | null) {
  if (!ua) return "Unknown device";
  const browser = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /Windows/.test(ua) ? "Windows" : /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Mac OS/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "";
  return os ? `${browser} on ${os}` : browser;
}

function SessionsCard() {
  const { data, loading, error, reload, setData } = useResource(authApi.sessions);
  const [revoking, setRevoking] = useState<SessionInfo | null>(null);

  return (
    <Card>
      <CardHeader title="Active sessions" />
      {loading && !data ? (
        <PageLoader className="min-h-24" />
      ) : error && !data ? (
        <ErrorState message={error} onRetry={reload} />
      ) : (
        <ul className="divide-y divide-line">
          {data?.map((s) => {
            const Icon = /Android|iPhone|iPad|Mobile/.test(s.user_agent ?? "") ? Smartphone : Monitor;
            return (
              <li key={s.id} className="flex items-center gap-3 px-4 py-3">
                <Icon className="h-4 w-4 shrink-0 text-muted" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-medium">{deviceLabel(s.user_agent)}</span>
                    {s.current && <Badge tone="success">This device</Badge>}
                    <Badge>{s.auth_method === "google" ? "Google" : "Password"}</Badge>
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
    </Card>
  );
}

export default function AuthSettings() {
  return (
    <Page className="flex max-w-3xl flex-col gap-4">
      <PasswordCard />
      <GoogleCard />
      <SessionsCard />
    </Page>
  );
}
