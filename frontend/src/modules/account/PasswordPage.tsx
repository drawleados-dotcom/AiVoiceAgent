import { useState, type FormEvent } from "react";
import { Eye, EyeOff, KeyRound } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { Field, Input } from "@/components/ui/Form";
import { Page } from "@/components/ui/Page";
import { PASSWORD_HINT, passwordProblem } from "@/pages/ChangePasswordPage";
import { ApiError, errorMessage } from "@/services/api";
import { authApi } from "@/services/auth";
import { useAuthStore } from "@/stores/authStore";
import { toast } from "@/stores/toastStore";
import { formatDateTime, relativeTime } from "@/utils/format";

function PasswordStatus() {
  const user = useAuthStore((s) => s.user);
  if (!user) return null;
  return (
    <Card>
      <CardBody className="flex flex-wrap items-center gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-surface text-muted">
          <KeyRound className="h-4 w-4" strokeWidth={1.8} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium text-ink">{user.has_password ? "Password is set" : "No password yet"}</div>
          <div className="mt-0.5 text-xs text-muted">
            {user.has_password
              ? user.password_changed_at
                ? <span title={formatDateTime(user.password_changed_at)}>Last changed {relativeTime(user.password_changed_at)}</span>
                : "Last change not recorded"
              : "You sign in with Google only. Set a password to also sign in with your email or User ID."}
          </div>
        </div>
        <Badge tone={user.has_password ? "success" : "warning"} dot>
          {user.has_password ? "Active" : "Not set"}
        </Badge>
      </CardBody>
    </Card>
  );
}

function PasswordForm() {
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
      toast.success(user?.has_password ? "Password updated. Other sessions were signed out." : "Password set");
    } catch (err) {
      if (err instanceof ApiError && err.code === "invalid_current_password") setErrors({ current: err.message });
      else if (err instanceof ApiError && (err.code === "weak_password" || err.code === "password_reused")) setErrors({ next: err.message });
      else toast.error(errorMessage(err));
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
          <input type="text" autoComplete="username" value={user?.username ?? user?.email ?? ""} readOnly hidden />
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
              {user?.has_password ? "Update password" : "Set password"}
            </Button>
          </div>
        </form>
      </CardBody>
    </Card>
  );
}

export default function PasswordPage() {
  return (
    <Page className="flex max-w-3xl flex-col gap-4">
      <PasswordStatus />
      <PasswordForm />
      <p className="px-1 text-xs text-muted">
        Changing your password signs out every other device. Forgot it? Ask a Super Admin to issue a temporary password from Account → User ID.
      </p>
    </Page>
  );
}
