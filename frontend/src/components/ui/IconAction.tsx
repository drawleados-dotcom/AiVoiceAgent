import type { LucideIcon } from "lucide-react";
import { cn } from "@/utils/cn";

export function IconAction({
  icon: Icon,
  label,
  onClick,
  danger,
  disabled,
}: {
  icon: LucideIcon;
  label: string;
  onClick: () => void;
  danger?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className={cn(
        "flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-muted transition-colors disabled:pointer-events-none disabled:opacity-40 sm:h-8 sm:w-8",
        danger ? "hover:bg-danger-soft hover:text-danger" : "hover:bg-hover hover:text-ink",
      )}
    >
      <Icon className="h-4 w-4" strokeWidth={1.8} />
    </button>
  );
}
