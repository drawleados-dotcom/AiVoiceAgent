import { useAppSettings } from "@/stores/appSettingsStore";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function tz(): string {
  return useAppSettings.getState().app.timezone || "UTC";
}

function pad(n: number) {
  return String(n).padStart(2, "0");
}

/** Calendar parts of a timestamp in the application timezone. */
function zonedParts(d: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz(),
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(d);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return { y: get("year"), m: get("month"), d: get("day"), h: get("hour"), min: get("minute") };
}

function formatYmd(y: number, m: number, d: number): string {
  switch (useAppSettings.getState().app.date_format) {
    case "DD/MM/YYYY":
      return `${pad(d)}/${pad(m)}/${y}`;
    case "MM/DD/YYYY":
      return `${pad(m)}/${pad(d)}/${y}`;
    case "YYYY-MM-DD":
      return `${y}-${pad(m)}-${pad(d)}`;
    default:
      return `${pad(d)} ${MONTHS[m - 1]} ${y}`;
  }
}

/** Date-only values ("2026-12-10") are shown as-is, with no timezone shift. */
export function formatDateOnly(value: string | null | undefined): string {
  if (!value) return "—";
  const [y, m, d] = value.split("-").map(Number);
  return formatYmd(y, m, d);
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const p = zonedParts(new Date(iso));
  return formatYmd(p.y, p.m, p.d);
}

export function formatTime(iso: string | null | undefined): string {
  if (!iso) return "";
  return new Intl.DateTimeFormat(undefined, { timeZone: tz(), hour: "numeric", minute: "2-digit" }).format(new Date(iso));
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  return `${formatDate(iso)}, ${formatTime(iso)}`;
}

/** Today's date (YYYY-MM-DD) in the application timezone. */
export function todayKey(): string {
  const p = zonedParts(new Date());
  return `${p.y}-${pad(p.m)}-${pad(p.d)}`;
}

export function dateKeyOf(iso: string): string {
  const p = zonedParts(new Date(iso));
  return `${p.y}-${pad(p.m)}-${pad(p.d)}`;
}

export function addDays(key: string, days: number): string {
  const [y, m, d] = key.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

export function relativeTime(iso: string | null | undefined): string {
  if (!iso) return "";
  const diff = (Date.now() - new Date(iso).getTime()) / 1000;
  if (diff < 45) return "just now";
  if (diff < 3600) return `${Math.round(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.round(diff / 3600)}h ago`;
  if (diff < 7 * 86400) return `${Math.round(diff / 86400)}d ago`;
  return formatDate(iso);
}

/** Compact time for lists: time today, weekday this week, date otherwise. */
export function shortStamp(iso: string | null | undefined): string {
  if (!iso) return "";
  const key = dateKeyOf(iso);
  const today = todayKey();
  if (key === today) return formatTime(iso);
  if (key === addDays(today, -1)) return "Yesterday";
  return formatDate(iso);
}

export function formatDuration(seconds: number | null | undefined): string {
  const s = Math.max(0, Math.round(seconds ?? 0));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${pad(s % 60)}s`;
  return `${Math.floor(m / 60)}h ${pad(m % 60)}m`;
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export function initials(name: string | null | undefined): string {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

export function formatPhone(waId: string): string {
  return waId ? `+${waId}` : "";
}
