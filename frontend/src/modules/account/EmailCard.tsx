import { useEffect, useState } from "react";
import { Mail } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { EmailProviderIcon, PROVIDER_LABELS, emailProvider } from "@/components/auth/ProviderMarks";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { Notice } from "@/components/ui/Feedback";
import { Field, Input } from "@/components/ui/Form";
import { Modal } from "@/components/ui/Modal";
import { ApiError, errorMessage } from "@/services/api";
import { authApi } from "@/services/auth";
import { useAuthStore } from "@/stores/authStore";
import { toast } from "@/stores/toastStore";
import type { EmailCodeInfo } from "@/types/auth";
import { formatDate } from "@/utils/format";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Sending failed because of the server's email setup, which an admin fixes in Settings → Email. */
const SETUP_ERRORS = new Set(["email_not_configured", "email_failed"]);

type Mode = "verify" | "change";

/** Send a one-time code, then confirm it. "verify" checks the current email; "change" switches to a new one. */
function EmailCodeModal({ mode, onClose }: { mode: Mode | null; onClose: () => void }) {
  const { user, setUser } = useAuthStore();
  const navigate = useNavigate();
  const [newEmail, setNewEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState<EmailCodeInfo | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [needsSetup, setNeedsSetup] = useState(false);

  useEffect(() => {
    if (!mode) return;
    setNeedsSetup(false);
    setNewEmail("");
    setPassword("");
    setCode("");
    setSent(null);
    setCooldown(0);
    setErrors({});
  }, [mode]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = window.setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => window.clearTimeout(t);
  }, [cooldown]);

  if (!user) return null;
  const needsPassword = mode === "change" && user.has_password;
  const canSetUpEmail = user.role.permissions.some((p) => p === "*" || p === "settings.*" || p === "settings.manage");

  const sendCode = async () => {
    const errs: Record<string, string> = {};
    const target = newEmail.trim().toLowerCase();
    if (mode === "change") {
      if (!EMAIL_RE.test(target)) errs.email = "Enter a valid email address.";
      else if (target === user.email) errs.email = "This is already your email.";
      if (needsPassword && !password) errs.password = "Enter your current password to confirm.";
    }
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    setNeedsSetup(false);
    try {
      const info = await authApi.sendEmailCode(mode === "change" ? target : null, needsPassword ? password : null);
      setSent(info);
      setCode("");
      setCooldown(info.resend_after_seconds);
      toast.success(info.delivery === "email" ? `Code sent to ${info.email}` : "Code created");
    } catch (e) {
      const c = e instanceof ApiError ? e.code : "";
      const msg = errorMessage(e);
      if (c === "email_taken") setErrors({ email: msg });
      else if (c === "invalid_current_password") setErrors({ password: msg });
      else if (c === "code_cooldown") {
        const wait = Number(/(\d+) seconds/.exec(msg)?.[1] ?? 0);
        if (wait) setCooldown(wait);
        setErrors({ form: msg });
      } else {
        setErrors({ form: msg });
        setNeedsSetup(SETUP_ERRORS.has(c));
      }
    } finally {
      setBusy(false);
    }
  };

  const verify = async () => {
    if (!/^\d{6}$/.test(code)) {
      setErrors({ code: "Enter the 6-digit code." });
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      const updated = await authApi.verifyEmailCode(code);
      setUser(updated);
      toast.success(mode === "change" ? "Email changed and verified" : "Email verified");
      onClose();
    } catch (e) {
      const c = e instanceof ApiError ? e.code : "";
      if (c === "invalid_code" || c === "code_expired" || c === "code_locked") setErrors({ code: errorMessage(e) });
      else if (c === "email_taken") setErrors({ form: errorMessage(e) });
      else toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const title = mode === "change" ? "Change email" : "Verify email";

  return (
    <Modal
      open={!!mode}
      onClose={onClose}
      title={title}
      size="sm"
      footer={
        sent ? (
          <>
            <Button onClick={onClose}>Cancel</Button>
            <Button variant="primary" loading={busy} onClick={verify} disabled={code.length !== 6}>
              Verify
            </Button>
          </>
        ) : (
          <>
            <Button onClick={onClose}>Cancel</Button>
            <Button variant="primary" loading={busy} onClick={sendCode}>
              Send code
            </Button>
          </>
        )
      }
    >
      <div className="flex flex-col gap-4">
        {errors.form && (
          <Notice
            tone="danger"
            action={
              needsSetup && canSetUpEmail ? (
                <Button
                  size="sm"
                  onClick={() => {
                    onClose();
                    navigate("/settings/email");
                  }}
                >
                  Set up email
                </Button>
              ) : undefined
            }
          >
            {errors.form}
          </Notice>
        )}
        {!sent ? (
          mode === "change" ? (
            <>
              <p className="text-sm text-muted">
                We'll email a 6-digit code to the new address. Your sign-in email changes only after you enter the code.
              </p>
              <Field label="New email" error={errors.email}>
                {(id) => (
                  <Input
                    id={id}
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    value={newEmail}
                    onChange={(e) => setNewEmail(e.target.value)}
                    aria-invalid={!!errors.email}
                    autoFocus
                  />
                )}
              </Field>
              {needsPassword && (
                <Field label="Current password" error={errors.password}>
                  {(id) => (
                    <Input
                      id={id}
                      type="password"
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      aria-invalid={!!errors.password}
                    />
                  )}
                </Field>
              )}
            </>
          ) : (
            <p className="text-sm text-muted">
              We'll email a 6-digit code to <span className="font-medium text-ink">{user.email}</span>. Enter it here to confirm the address is yours.
            </p>
          )
        ) : (
          <>
            <p className="text-sm text-muted">
              Enter the 6-digit code sent to <span className="font-medium text-ink">{sent.email}</span>. It expires in 10 minutes.
            </p>
            {sent.delivery === "log" && (
              <Notice tone="warning">Email (SMTP) isn't configured on this development server, so the code was printed in the backend log.</Notice>
            )}
            <Field label="Verification code" error={errors.code}>
              {(id) => (
                <Input
                  id={id}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9]*"
                  maxLength={6}
                  placeholder="000000"
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && code.length === 6) void verify();
                  }}
                  aria-invalid={!!errors.code}
                  className="text-center font-mono text-lg tracking-[0.5em]"
                  autoFocus
                />
              )}
            </Field>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
              <span className="text-muted">Didn't get it? Check spam, or</span>
              <button
                type="button"
                onClick={() => void sendCode()}
                disabled={cooldown > 0 || busy}
                className="font-medium text-accent hover:text-accent-hover disabled:text-subtle"
              >
                {cooldown > 0 ? `Resend in ${cooldown}s` : "Resend code"}
              </button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}

export function EmailCard() {
  const user = useAuthStore((s) => s.user);
  const [mode, setMode] = useState<Mode | null>(null);
  if (!user) return null;
  const verified = !!user.email_verified_at;
  const provider = emailProvider(user.email, user.google_email);

  return (
    <Card>
      <CardHeader
        title="Email"
        actions={
          verified ? (
            <Badge tone="success" dot>
              Verified
            </Badge>
          ) : (
            <Badge tone="warning" dot>
              Not verified
            </Badge>
          )
        }
      />
      <CardBody className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-line bg-white">
            {verified ? <EmailProviderIcon email={user.email} googleEmail={user.google_email} className="h-5 w-5" /> : <Mail className="h-5 w-5 text-muted" strokeWidth={1.8} />}
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-medium text-ink">{user.email}</div>
            <div className="mt-0.5 text-xs text-muted">
              {verified
                ? `${provider === "other" ? "Email" : PROVIDER_LABELS[provider]} address · verified ${formatDate(user.email_verified_at)}`
                : "Confirm this address with a one-time code."}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {!verified && (
              <Button variant="primary" onClick={() => setMode("verify")}>
                Verify email
              </Button>
            )}
            <Button onClick={() => setMode("change")}>Change email</Button>
          </div>
        </div>
      </CardBody>
      <EmailCodeModal mode={mode} onClose={() => setMode(null)} />
    </Card>
  );
}
