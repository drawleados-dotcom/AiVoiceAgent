import type { ReactNode } from "react";
import { CircleAlert, LoaderCircle, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { cn } from "@/utils/cn";

export function Spinner({ className }: { className?: string }) {
  return <LoaderCircle className={cn("h-5 w-5 animate-spin text-muted", className)} />;
}

export function PageLoader({ className }: { className?: string }) {
  return (
    <div className={cn("flex h-full min-h-40 w-full items-center justify-center", className)}>
      <Spinner />
    </div>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
}: {
  icon?: LucideIcon;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center justify-center px-6 py-12 text-center", className)}>
      {Icon && (
        <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-surface text-muted">
          <Icon className="h-5 w-5" strokeWidth={1.75} />
        </div>
      )}
      <div className="text-sm font-semibold text-ink">{title}</div>
      {description && <div className="mt-1 max-w-sm text-sm text-muted">{description}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
      <CircleAlert className="mb-2 h-5 w-5 text-danger" />
      <div className="text-sm text-ink">{message}</div>
      {onRetry && (
        <Button size="sm" className="mt-3" onClick={onRetry}>
          Retry
        </Button>
      )}
    </div>
  );
}

export function Notice({
  tone = "neutral",
  children,
  action,
  className,
}: {
  tone?: "neutral" | "warning" | "danger" | "success";
  children: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  const tones = {
    neutral: "border-line bg-surface text-ink",
    warning: "border-amber-200 bg-warning-soft text-warning",
    danger: "border-red-200 bg-danger-soft text-danger",
    success: "border-green-200 bg-success-soft text-success",
  };
  return (
    <div className={cn("flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm", tones[tone], className)}>
      <div className="min-w-0">{children}</div>
      {action}
    </div>
  );
}
