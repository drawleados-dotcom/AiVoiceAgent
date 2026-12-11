import { MailCheck } from "lucide-react";
import { cn } from "@/utils/cn";

/** Brand marks for the email provider behind an address (shown once the address is verified). */

export function GoogleMark({ className = "h-[18px] w-[18px]" }: { className?: string }) {
  return (
    <svg viewBox="0 0 18 18" className={className} aria-hidden>
      <path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.57 2.68-3.88 2.68-6.62Z" />
      <path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.84.86-3.04.86-2.34 0-4.33-1.58-5.04-3.7H.96v2.33A9 9 0 0 0 9 18Z" />
      <path fill="#FBBC05" d="M3.96 10.72A5.4 5.4 0 0 1 3.68 9c0-.6.1-1.18.28-1.72V4.95H.96A9 9 0 0 0 0 9c0 1.45.35 2.83.96 4.05l3-2.33Z" />
      <path fill="#EA4335" d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.58A9 9 0 0 0 .96 4.95l3 2.33C4.67 5.16 6.66 3.58 9 3.58Z" />
    </svg>
  );
}

function AppleMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <path
        fill="#111827"
        d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701"
      />
    </svg>
  );
}

function MicrosoftMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <rect x="1" y="1" width="10.5" height="10.5" fill="#F25022" />
      <rect x="12.5" y="1" width="10.5" height="10.5" fill="#7FBA00" />
      <rect x="1" y="12.5" width="10.5" height="10.5" fill="#00A4EF" />
      <rect x="12.5" y="12.5" width="10.5" height="10.5" fill="#FFB900" />
    </svg>
  );
}

function YahooMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <rect width="24" height="24" rx="5" fill="#6001D2" />
      <text x="12" y="16.6" textAnchor="middle" fontSize="12" fontWeight="800" fontFamily="Arial, sans-serif" fill="#fff">
        Y!
      </text>
    </svg>
  );
}

export type EmailProvider = "google" | "apple" | "microsoft" | "yahoo" | "other";

export const PROVIDER_LABELS: Record<EmailProvider, string> = {
  google: "Google",
  apple: "Apple iCloud",
  microsoft: "Microsoft",
  yahoo: "Yahoo",
  other: "Email",
};

/**
 * Provider behind an address, from its domain. A custom domain linked to the same
 * Google account (Google Workspace) also counts as Google.
 */
export function emailProvider(email: string, googleEmail?: string | null): EmailProvider {
  const domain = email.split("@")[1]?.toLowerCase() ?? "";
  if (domain === "gmail.com" || domain === "googlemail.com") return "google";
  if (["icloud.com", "me.com", "mac.com"].includes(domain)) return "apple";
  if (/^(outlook|hotmail|live|msn)\.[a-z.]+$/.test(domain)) return "microsoft";
  if (/^(yahoo|ymail|rocketmail)\.[a-z.]+$/.test(domain)) return "yahoo";
  if (googleEmail && googleEmail.toLowerCase() === email.toLowerCase()) return "google";
  return "other";
}

export function EmailProviderIcon({
  email,
  googleEmail,
  className = "h-4 w-4",
}: {
  email: string;
  googleEmail?: string | null;
  className?: string;
}) {
  const provider = emailProvider(email, googleEmail);
  const label = `Verified ${PROVIDER_LABELS[provider]} address`;
  const mark =
    provider === "google" ? (
      <GoogleMark className={className} />
    ) : provider === "apple" ? (
      <AppleMark className={className} />
    ) : provider === "microsoft" ? (
      <MicrosoftMark className={className} />
    ) : provider === "yahoo" ? (
      <YahooMark className={className} />
    ) : (
      <MailCheck className={cn(className, "text-success")} strokeWidth={1.9} />
    );
  return (
    <span className="inline-flex shrink-0 items-center" title={label} role="img" aria-label={label}>
      {mark}
    </span>
  );
}
