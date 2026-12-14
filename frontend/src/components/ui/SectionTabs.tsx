import { NavLink } from "react-router-dom";
import { cn } from "@/utils/cn";

export interface SectionTab {
  to: string;
  label: string;
  /** Hide the tab from users without this permission. */
  permission?: string;
}

/** Module sub-navigation. Same 4px tab shape as the sidebar; scrolls horizontally on small screens. */
export function SectionTabs({ tabs }: { tabs: SectionTab[] }) {
  return (
    <nav aria-label="Sections" className="shrink-0 border-b border-line bg-white">
      <div className="no-scrollbar flex gap-1 overflow-x-auto px-3 py-2 sm:px-5">
        {tabs.map((t) => (
          <NavLink
            key={t.to}
            to={t.to}
            className={({ isActive }) =>
              cn(
                "flex h-9 shrink-0 items-center whitespace-nowrap rounded-[4px] px-3 text-sm transition-colors",
                isActive ? "bg-active font-medium text-ink" : "text-muted hover:bg-hover hover:text-ink",
              )
            }
          >
            {t.label}
          </NavLink>
        ))}
      </div>
    </nav>
  );
}
