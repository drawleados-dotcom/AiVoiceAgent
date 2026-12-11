import { useEffect, useState, type FormEvent } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { Eye, EyeOff } from "lucide-react";
import { GoogleSignIn } from "@/components/auth/GoogleSignIn";
import { Button } from "@/components/ui/Button";
import { Notice } from "@/components/ui/Feedback";
import { Field, Input } from "@/components/ui/Form";
import { errorMessage } from "@/services/api";
import { authApi } from "@/services/auth";
import { useAuthStore } from "@/stores/authStore";
import type { AuthProviders } from "@/types/auth";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USER_ID_RE = /^[a-z][a-z0-9._-]{2,31}$/i;

const REDIRECT_ERRORS: Record<string, string> = {
  google_csrf: "Google sign-in could not be verified. Try again.",
  google_not_authorized: "This Google account is not authorized for AIOS.",
  google_token_invalid: "Google sign-in could not be verified.",
  google_email_unverified: "Your Google email address is not verified.",
  account_disabled: "This account is disabled.",
};

export function AuthCard({ children }: { children: React.ReactNode }) {
  return (
    <div className="app-height scroll-thin overflow-y-auto bg-surface">
      <div className="flex min-h-full items-center justify-center px-4 py-8 sm:py-12">
        <div className="w-full max-w-[400px]">
          <div className="rounded-xl border border-line bg-white p-5 shadow-sm sm:p-8">{children}</div>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [params] = useSearchParams();
  const { login, loginWithGoogle, sessionExpired } = useAuthStore();
  const from = (location.state as { from?: { pathname?: string } } | null)?.from?.pathname || "/";

  const [providers, setProviders] = useState<AuthProviders | null>(null);
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState<{ identifier?: string; password?: string }>({});
  const [formError, setFormError] = useState<string | null>(REDIRECT_ERRORS[params.get("error") ?? ""] ?? null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    authApi
      .providers()
      .then(setProviders)
      .catch((e) => setFormError(errorMessage(e)));
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const next: typeof errors = {};
    const id = identifier.trim();
    if (!id) next.identifier = "Enter your email or User ID.";
    else if (id.includes("@") ? !EMAIL_RE.test(id) : !USER_ID_RE.test(id)) next.identifier = "Enter a valid email address or User ID.";
    if (!password) next.password = "Enter your password.";
    setErrors(next);
    if (Object.keys(next).length) return;

    setBusy(true);
    setFormError(null);
    try {
      await login(id, password);
      navigate(from, { replace: true });
    } catch (err) {
      setFormError(errorMessage(err));
      setPassword("");
    } finally {
      setBusy(false);
    }
  };

  const onGoogle = async (credential: string) => {
    setFormError(null);
    try {
      await loginWithGoogle(credential);
      navigate(from, { replace: true });
    } catch (err) {
      setFormError(errorMessage(err));
    }
  };

  return (
    <AuthCard>
      <h1 className="text-lg font-semibold text-ink">Sign in</h1>
      <p className="mt-1 text-sm text-muted">Use your AIOS account.</p>

      {sessionExpired && !formError && (
        <Notice tone="warning" className="mt-4">
          Your session expired. Sign in again.
        </Notice>
      )}
      {formError && (
        <Notice tone="danger" className="mt-4">
          <span role="alert">{formError}</span>
        </Notice>
      )}

      <form className="mt-5 flex flex-col gap-4" onSubmit={submit} noValidate>
        <Field label="Email or User ID" error={errors.identifier}>
          {(id) => (
            <Input
              id={id}
              type="text"
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              aria-invalid={!!errors.identifier}
              autoFocus
            />
          )}
        </Field>
        <Field label="Password" error={errors.password}>
          {(id) => (
            <div className="relative">
              <Input
                id={id}
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                aria-invalid={!!errors.password}
                className="pr-11"
              />
              <button
                type="button"
                onClick={() => setShowPassword((s) => !s)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-md text-muted hover:text-ink"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          )}
        </Field>
        <Button type="submit" variant="primary" loading={busy} className="mt-1 w-full">
          Sign in
        </Button>
      </form>

      <div className="my-5 flex items-center gap-3 text-xs text-subtle">
        <span className="h-px flex-1 bg-line" />
        or
        <span className="h-px flex-1 bg-line" />
      </div>

      <GoogleSignIn config={providers?.google} onCredential={onGoogle} />
    </AuthCard>
  );
}
