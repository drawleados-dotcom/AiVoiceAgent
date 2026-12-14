import { Suspense, useCallback, useEffect } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { PageLoader } from "@/components/ui/Feedback";
import { SectionTabs, type SectionTab } from "@/components/ui/SectionTabs";
import { useBreakpoint } from "@/hooks/useMediaQuery";
import { Header } from "@/layouts/Header";
import { DesktopSidebar, NavDrawer, TabletRail } from "@/layouts/Sidebar";
import { useAppSettings } from "@/stores/appSettingsStore";
import { useAuthStore } from "@/stores/authStore";
import { useUiStore } from "@/stores/uiStore";
import { hasPermission } from "@/utils/permissions";

const REFRESH_AFTER_MS = 5 * 60_000;

export function AppLayout() {
  const bp = useBreakpoint();
  const { pathname } = useLocation();
  const drawerOpen = useUiStore((s) => s.navDrawerOpen);
  const setDrawerOpen = useUiStore((s) => s.setNavDrawerOpen);
  const closeDrawer = useCallback(() => setDrawerOpen(false), [setDrawerOpen]);

  // Auto-close the drawer after navigating or when the layout changes.
  useEffect(() => {
    setDrawerOpen(false);
  }, [pathname, bp, setDrawerOpen]);

  useEffect(() => {
    void useAppSettings.getState().load();
  }, []);

  // Keep the session alive while the user is active; detect expiry when returning to the tab.
  useEffect(() => {
    const check = () => {
      if (document.visibilityState !== "visible") return;
      const { lastRefresh, refresh } = useAuthStore.getState();
      if (Date.now() - lastRefresh > REFRESH_AFTER_MS) void refresh();
    };
    const id = window.setInterval(check, 60_000);
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, []);

  return (
    <div className="app-height flex overflow-hidden bg-white">
      {bp === "desktop" && <DesktopSidebar />}
      {bp === "tablet" && <TabletRail />}
      {bp !== "desktop" && <NavDrawer open={drawerOpen} onClose={closeDrawer} />}
      <div className="flex min-w-0 flex-1 flex-col">
        <Header showMenuButton={bp === "mobile"} />
        <main className="relative min-h-0 flex-1 overflow-hidden bg-page">
          <Suspense fallback={<PageLoader />}>
            <Outlet />
          </Suspense>
        </main>
      </div>
    </div>
  );
}

/** Module shell: section tabs + scrollable content. */
export function ModuleLayout({ tabs }: { tabs: SectionTab[] }) {
  const user = useAuthStore((s) => s.user);
  const visible = tabs.filter((t) => !t.permission || hasPermission(user, t.permission));
  return (
    <div className="flex h-full flex-col">
      <SectionTabs tabs={visible} />
      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
        <Suspense fallback={<PageLoader />}>
          <Outlet />
        </Suspense>
      </div>
    </div>
  );
}
