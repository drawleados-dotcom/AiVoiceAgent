import type { ComponentProps } from "react";
import { LoaderCircle, type LucideIcon } from "lucide-react";
import { cn } from "@/utils/cn";

type Variant = "primary" | "secondary" | "ghost" | "danger" | "danger-ghost";
type Size = "md" | "sm" | "icon" | "icon-sm";

const VARIANTS: Record<Variant, string> = {
  primary: "bg-accent text-white shadow-sm hover:bg-accent-hover",
  secondary: "border border-line bg-white text-ink shadow-xs hover:bg-hover",
  ghost: "text-muted hover:bg-hover hover:text-ink",
  danger: "bg-danger text-white shadow-sm hover:bg-red-700",
  "danger-ghost": "text-danger hover:bg-danger-soft",
};

const SIZES: Record<Size, string> = {
  md: "h-10 px-4 sm:h-9 sm:px-3.5",
  sm: "h-9 px-3 text-[13px] sm:h-8 sm:px-2.5",
  icon: "h-10 w-10 sm:h-9 sm:w-9",
  "icon-sm": "h-9 w-9 sm:h-8 sm:w-8",
};

export interface ButtonProps extends ComponentProps<"button"> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  icon?: LucideIcon;
}

export function Button({
  variant = "secondary",
  size = "md",
  loading = false,
  icon: Icon,
  className,
  children,
  disabled,
  type = "button",
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={cn(
        "inline-flex shrink-0 select-none items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-colors",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:pointer-events-none disabled:opacity-50",
        VARIANTS[variant],
        SIZES[size],
        className,
      )}
      {...props}
    >
      {loading ? (
        <LoaderCircle className="h-4 w-4 animate-spin" />
      ) : (
        Icon && <Icon className="h-4 w-4" strokeWidth={1.9} />
      )}
      {children}
    </button>
  );
}
