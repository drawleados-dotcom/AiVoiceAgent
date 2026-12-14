import { cn } from "@/utils/cn";

/** A row of colour chips that sums a theme up. The chips show fixed colours on purpose. */
export function ThemeSwatch({ colors, className }: { colors: string[]; className?: string }) {
  return (
    <span className={cn("inline-flex shrink-0 overflow-hidden rounded border border-line", className)} aria-hidden>
      {colors.map((c, i) => (
        <span key={i} className="h-full min-w-0 flex-1" style={{ backgroundColor: c }} />
      ))}
    </span>
  );
}
