import { useEffect } from "react";
import { NavLink } from "react-router-dom";
import { PanelLeftClose, PanelLeftOpen, X } from "lucide-react";
import { visibleNavItems } from "@/layouts/navigation";
import { useAuthStore } from "@/stores/authStore";
import { useUiStore } from "@/stores/uiStore";
import { cn } from "@/utils/cn";

function Brand({ collapsed = false }: { collapsed?: boolean }) {
  return (
    <div className="flex min-w-0 items-center">
      <span
        title={collapsed ? "Ai Voice Vision" : undefined}
        className={cn("truncate font-semibold tracking-tight text-ink", collapsed ? "text-[13px]" : "text-[15px]")}
      >
        {collapsed ? "AIV" : "Ai Voice Vision"}
      </span>
    </div>
  );
}

function SidebarNav({ collapsed, onNavigate }: { collapsed: boolean; onNavigate?: () => void }) {
  const user = useAuthStore((s) => s.user);
  return (
    <nav aria-label="Main" className="flex flex-col gap-1 px-3">
      {visibleNavItems(user).map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          onClick={onNavigate}
          title={collapsed ? item.label : undefined}
          aria-label={collapsed ? item.label : undefined}
          className={({ isActive }) =>
            cn(
              "flex h-10 items-center gap-3 rounded-[4px] text-sm transition-colors",
              collapsed ? "w-10 justify-center self-center" : "px-3",
              isActive ? "bg-active font-medium text-ink" : "text-muted hover:bg-hover hover:text-ink",
            )
          }
        >
          <item.icon className="h-[18px] w-[18px] shrink-0" strokeWidth={1.8} />
          {!collapsed && <span className="truncate">{item.label}</span>}
        </NavLink>
      ))}
    </nav>
  );
}

/** Desktop (≥1024px): full sidebar, collapsible to an icon rail. */
export function DesktopSidebar() {
  const { sidebarCollapsed: collapsed, toggleSidebar } = useUiStore();
  const ToggleIcon = collapsed ? PanelLeftOpen : PanelLeftClose;
  return (
    <aside
      className={cn(
        "flex h-full shrink-0 flex-col border-r border-line bg-white transition-[width] duration-200",
        collapsed ? "w-[68px]" : "w-60",
      )}
    >
      <div className={cn("flex h-14 shrink-0 items-center", collapsed ? "justify-center" : "px-5")}>
        <Brand collapsed={collapsed} />
      </div>
      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto py-2">
        <SidebarNav collapsed={collapsed} />
      </div>
      <div className="shrink-0 border-t border-line p-3">
        <button
          type="button"
          onClick={toggleSidebar}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          className={cn(
            "flex h-10 items-center gap-3 rounded-[4px] text-sm text-muted transition-colors hover:bg-hover hover:text-ink",
            collapsed ? "mx-auto w-10 justify-center" : "w-full px-3",
          )}
        >
          <ToggleIcon className="h-[18px] w-[18px] shrink-0" strokeWidth={1.8} />
          {!collapsed && <span>Collapse</span>}
        </button>
      </div>
    </aside>
  );
}

/** Tablet (768–1023px): icon rail that expands into an overlay drawer. */
export function TabletRail() {
  const setOpen = useUiStore((s) => s.setNavDrawerOpen);
  return (
    <aside className="flex h-full w-[68px] shrink-0 flex-col border-r border-line bg-white">
      <div className="flex h-14 shrink-0 items-center justify-center">
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Expand navigation"
          title="Expand navigation"
          className="flex h-10 w-10 items-center justify-center rounded-[4px] text-muted hover:bg-hover hover:text-ink"
        >
          <PanelLeftOpen className="h-[18px] w-[18px]" strokeWidth={1.8} />
        </button>
      </div>
      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto py-2">
        <SidebarNav collapsed />
      </div>
    </aside>
  );
}

/** Slide-out navigation drawer for mobile and expanded tablet navigation. */
export function NavDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  return (
    <div className={cn("fixed inset-0 z-50", open ? "visible" : "invisible pointer-events-none")} aria-hidden={!open}>
      <div
        className={cn("absolute inset-0 bg-scrim/30 transition-opacity duration-200", open ? "opacity-100" : "opacity-0")}
        onClick={onClose}
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Navigation"
        className={cn(
          "absolute inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col bg-white shadow-xl transition-transform duration-200",
          open ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-line pl-5 pr-2">
          <Brand />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close navigation"
            className="flex h-10 w-10 items-center justify-center rounded-md text-muted hover:bg-hover hover:text-ink"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="scroll-thin min-h-0 flex-1 overflow-y-auto py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <SidebarNav collapsed={false} onNavigate={onClose} />
        </div>
      </aside>
    </div>
  );
}
