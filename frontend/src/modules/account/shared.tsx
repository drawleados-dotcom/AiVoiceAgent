import { useState } from "react";
import { Copy, Eye, EyeOff, Monitor, RefreshCw, Smartphone } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Form";
import { passwordProblem } from "@/pages/ChangePasswordPage";
import { toast } from "@/stores/toastStore";
import { copyText } from "@/utils/clipboard";

/* ---------- User IDs ---------- */

export const USER_ID_HINT = "3–32 characters: lowercase letters, numbers, dots, dashes or underscores. Starts with a letter.";

const USER_ID_RE = /^[a-z][a-z0-9._-]{2,31}$/;

export function normalizeUserId(raw: string): string {
  return raw.trim().toLowerCase();
}

/** Mirrors the server rule. Empty is allowed (no User ID). */
export function userIdProblem(raw: string): string | null {
  const v = normalizeUserId(raw);
  if (!v) return null;
  if (!USER_ID_RE.test(v)) return USER_ID_HINT;
  return null;
}

/* ---------- Devices ---------- */

export function deviceLabel(ua: string | null) {
  if (!ua) return "Unknown device";
  const browser = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /Windows/.test(ua) ? "Windows" : /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Mac OS/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "";
  return os ? `${browser} on ${os}` : browser;
}

export function deviceIcon(ua: string | null) {
  return /Android|iPhone|iPad|Mobile/.test(ua ?? "") ? Smartphone : Monitor;
}

export function methodLabel(method: string) {
  return method === "google" ? "Google" : "Password";
}

/* ---------- Temporary passwords ---------- */

const UPPER = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const LOWER = "abcdefghijkmnopqrstuvwxyz";
const DIGITS = "23456789";
const ALL = UPPER + LOWER + DIGITS;

function pick(chars: string, n: number): string[] {
  const buf = new Uint32Array(n);
  crypto.getRandomValues(buf);
  return Array.from(buf, (x) => chars[x % chars.length]);
}

/** 16 characters without look-alikes (0/O, 1/l/I); always passes the password rules. */
export function generateTemporaryPassword(): string {
  const chars = [...pick(UPPER, 2), ...pick(LOWER, 2), ...pick(DIGITS, 2), ...pick(ALL, 10)];
  const order = new Uint32Array(chars.length);
  crypto.getRandomValues(order);
  return chars
    .map((c, i) => [order[i], c] as const)
    .sort((a, b) => a[0] - b[0])
    .map(([, c]) => c)
    .join("");
}

export async function copyWithToast(text: string, label = "Copied") {
  if (await copyText(text)) toast.success(label);
  else toast.error("Copy failed. Select the text and copy it manually.");
}

/** Temporary password input with Generate, Show and Copy. */
export function TemporaryPasswordField({
  value,
  onChange,
  error,
}: {
  value: string;
  onChange: (v: string) => void;
  error?: string | null;
}) {
  const [show, setShow] = useState(true);
  return (
    <Field label="Temporary password" required error={error} hint="They must change it the first time they sign in.">
      {(id) => (
        <div className="flex gap-2">
          <div className="relative min-w-0 flex-1">
            <Input
              id={id}
              type={show ? "text" : "password"}
              autoComplete="new-password"
              spellCheck={false}
              value={value}
              onChange={(e) => onChange(e.target.value)}
              aria-invalid={!!error}
              className="pr-11 font-mono"
            />
            <button
              type="button"
              onClick={() => setShow((s) => !s)}
              aria-label={show ? "Hide password" : "Show password"}
              className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-md text-muted hover:text-ink"
            >
              {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
          <Button icon={RefreshCw} onClick={() => onChange(generateTemporaryPassword())} aria-label="Generate password" title="Generate password" size="icon" />
          <Button icon={Copy} onClick={() => void copyWithToast(value, "Password copied")} disabled={!value} aria-label="Copy password" title="Copy password" size="icon" />
        </div>
      )}
    </Field>
  );
}

export function temporaryPasswordProblem(pw: string): string | null {
  if (!pw) return "Enter or generate a temporary password.";
  return passwordProblem(pw);
}
