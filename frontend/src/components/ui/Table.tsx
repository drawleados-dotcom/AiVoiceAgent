import type { ReactNode } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import { cn } from "@/utils/cn";

/** Horizontally scrollable table container (mobile-safe). */
export function Table({ children, minWidth = 680, className }: { children: ReactNode; minWidth?: number; className?: string }) {
  return (
    <div className={cn("scroll-thin overflow-x-auto rounded-lg border border-line bg-white", className)}>
      <table className="w-full border-collapse text-sm" style={{ minWidth }}>
        {children}
      </table>
    </div>
  );
}

export const th = "h-10 whitespace-nowrap border-b border-line bg-surface/70 px-4 text-left text-xs font-medium text-muted";
export const td = "border-b border-line px-4 py-3 align-middle text-ink";

export function SortHeader<K extends string>({
  label,
  sortKey,
  sort,
  onSort,
  className,
}: {
  label: string;
  sortKey: K;
  sort: { key: K; dir: "asc" | "desc" };
  onSort: (key: K) => void;
  className?: string;
}) {
  const active = sort.key === sortKey;
  const Icon = sort.dir === "asc" ? ArrowUp : ArrowDown;
  return (
    <th className={cn(th, className)} aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}>
      <button type="button" onClick={() => onSort(sortKey)} className={cn("inline-flex items-center gap-1 hover:text-ink", active && "text-ink")}>
        {label}
        {active && <Icon className="h-3 w-3" />}
      </button>
    </th>
  );
}
