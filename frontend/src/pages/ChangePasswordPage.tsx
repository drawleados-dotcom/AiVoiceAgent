import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/Button";
import { Notice } from "@/components/ui/Feedback";
import { Field, Input } from "@/components/ui/Form";
import { AuthCard } from "@/pages/LoginPage";
import { errorMessage } from "@/services/api";
import { authApi } from "@/services/auth";
import { useAuthStore } from "@/stores/authStore";

export function passwordProblem(pw: string): string | null {
  if (pw.length < 12) return "Use at least 12 characters.";
  if (pw.toLowerCase() === pw || pw.toUpperCase() === pw) return "Use both upper and lower case letters.";
  if (!/\d/.test(pw)) return "Include at least one number.";
  return null;
}

export const PASSWORD_HINT = "At least 12 characters, upper and lower case, and a number.";

export default function ChangePasswordPage() {
  const navigate = useNavigate();
  const { setAuth, logout, user } = useAuthStore();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (user?.has_password && !current) errs.current = "Enter your temporary password.";
    const p = passwordProblem(next);
    if (p) errs.next = p;
    else if (next === current) errs.next = "Choose a different password.";
    if (confirm !== next) errs.confirm = "Passwords do not match.";
    setErrors(errs);
    if (Object.keys(errs).length) return;

    setBusy(true);
    setFormError(null);
    try {
      setAuth(await authApi.changePassword(current || null, next));
      navigate("/", { replace: true });
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthCard>
      <h1 className="text-lg font-semibold text-ink">Set a new password</h1>
      <p className="mt-1 text-sm text-muted">Your temporary password must be changed before continuing.</p>
      {formError && (
        <Notice tone="danger" className="mt-4">
          {formError}
        </Notice>
      )}
      <form className="mt-5 flex flex-col gap-4" onSubmit={submit} noValidate>
        <input type="email" autoComplete="username" value={user?.email ?? ""} readOnly hidden />
        {user?.has_password && (
          <Field label="Temporary password" error={errors.current}>
            {(id) => (
              <Input id={id} type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} autoFocus />
            )}
          </Field>
        )}
        <Field label="New password" error={errors.next} hint={PASSWORD_HINT}>
          {(id) => <Input id={id} type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />}
        </Field>
        <Field label="Confirm new password" error={errors.confirm}>
          {(id) => <Input id={id} type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />}
        </Field>
        <Button type="submit" variant="primary" loading={busy} className="mt-1 w-full">
          Update password
        </Button>
        <Button
          variant="ghost"
          className="w-full"
          onClick={async () => {
            await logout();
            navigate("/login", { replace: true });
          }}
        >
          Sign out
        </Button>
      </form>
    </AuthCard>
  );
}
