import type { ReactNode } from "react";
import { cn } from "@/utils/cn";

export type BadgeTone = "neutral" | "accent" | "success" | "danger" | "warning";

const TONES: Record<BadgeTone, string> = {
  neutral: "bg-surface text-muted border-line",
  accent: "bg-accent-soft text-accent-hover border-indigo-100",
  success: "bg-success-soft text-success border-green-100",
  danger: "bg-danger-soft text-danger border-red-100",
  warning: "bg-warning-soft text-warning border-amber-100",
};

const DOTS: Record<BadgeTone, string> = {
  neutral: "bg-gray-400",
  accent: "bg-accent",
  success: "bg-success",
  danger: "bg-danger",
  warning: "bg-amber-500",
};

export function Badge({
  tone = "neutral",
  dot = false,
  children,
  className,
}: {
  tone?: BadgeTone;
  dot?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex h-6 shrink-0 items-center gap-1.5 whitespace-nowrap rounded border px-2 text-xs font-medium",
        TONES[tone],
        className,
      )}
    >
      {dot && <span className={cn("h-1.5 w-1.5 rounded-full", DOTS[tone])} />}
      {children}
    </span>
  );
}

export function ConfiguredBadge({ ok, okLabel = "Configured", noLabel = "Not configured" }: { ok: boolean; okLabel?: string; noLabel?: string }) {
  return (
    <Badge tone={ok ? "success" : "neutral"} dot>
      {ok ? okLabel : noLabel}
    </Badge>
  );
}
