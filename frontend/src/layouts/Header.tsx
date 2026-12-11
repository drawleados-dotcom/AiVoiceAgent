import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Bell, CheckCheck, CircleUserRound, LogOut, Menu as MenuIcon, Settings } from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import { useClickOutside } from "@/hooks/useClickOutside";
import { useInterval } from "@/hooks/useInterval";
import { pageTitle } from "@/layouts/navigation";
import { notificationsApi } from "@/services/settings";
import { useAuthStore } from "@/stores/authStore";
import { useUiStore } from "@/stores/uiStore";
import type { NotificationList } from "@/types/settings";
import { cn } from "@/utils/cn";
import { relativeTime } from "@/utils/format";

const panel =
  "fixed inset-x-3 top-[3.75rem] z-40 overflow-hidden rounded-lg border border-line bg-white shadow-lg sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2";

function NotificationMenu() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<NotificationList | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useClickOutside(ref, close, open);

  const load = useCallback(async () => {
    try {
      setData(await notificationsApi.list());
    } catch {
      /* non-critical */
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);
  useInterval(load, 60_000);

  const unread = data?.unread ?? 0;

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
        aria-expanded={open}
        onClick={() => {
          setOpen((o) => !o);
          if (!open) void load();
        }}
        className="relative flex h-10 w-10 items-center justify-center rounded-md text-muted hover:bg-hover hover:text-ink"
      >
        <Bell className="h-[18px] w-[18px]" strokeWidth={1.8} />
        {unread > 0 && (
          <span className="absolute right-1.5 top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 text-[10px] font-semibold leading-none text-white">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>
      {open && (
        <div className={cn(panel, "sm:w-96")}>
          <div className="flex h-11 items-center justify-between border-b border-line px-4">
            <span className="text-sm font-semibold">Notifications</span>
            {unread > 0 && (
              <button
                type="button"
                onClick={async () => {
                  await notificationsApi.markAllRead();
                  void load();
                }}
                className="flex items-center gap-1 text-xs font-medium text-accent hover:text-accent-hover"
              >
                <CheckCheck className="h-3.5 w-3.5" /> Mark all read
              </button>
            )}
          </div>
          <div className="scroll-thin max-h-[min(24rem,60dvh)] overflow-y-auto">
            {!data?.items.length ? (
              <div className="px-4 py-10 text-center text-sm text-muted">No notifications</div>
            ) : (
              data.items.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={async () => {
                    setOpen(false);
                    if (!n.is_read) await notificationsApi.markRead(n.id).catch(() => undefined);
                    void load();
                    if (n.link) navigate(n.link);
                  }}
                  className="flex w-full gap-3 border-b border-line px-4 py-3 text-left last:border-0 hover:bg-hover"
                >
                  <span className={cn("mt-1.5 h-2 w-2 shrink-0 rounded-full", n.is_read ? "bg-transparent" : "bg-accent")} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-ink">{n.title}</span>
                    {n.body && <span className="mt-0.5 line-clamp-2 block text-xs text-muted">{n.body}</span>}
                    <span className="mt-1 block text-[11px] text-subtle">{relativeTime(n.created_at)}</span>
                  </span>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function ProfileMenu() {
  const navigate = useNavigate();
  const { user, logout } = useAuthStore();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useClickOutside(ref, close, open);
  if (!user) return null;

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-label="Account menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex h-10 items-center rounded-md px-1.5 hover:bg-hover"
      >
        <Avatar name={user.name} src={user.avatar_url} size={30} />
      </button>
      {open && (
        <div className={cn(panel, "sm:w-64")}>
          <div className="border-b border-line px-4 py-3">
            <div className="truncate text-sm font-semibold text-ink">{user.name}</div>
            <div className="truncate text-xs text-muted">{user.email}</div>
            {user.username && <div className="truncate text-xs text-muted">User ID: {user.username}</div>}
            <div className="mt-1 text-xs text-muted">{user.role.label}</div>
          </div>
          <div className="py-1">
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                navigate("/account");
              }}
              className="flex h-10 w-full items-center gap-2.5 px-4 text-sm text-ink hover:bg-hover"
            >
              <CircleUserRound className="h-4 w-4 text-muted" /> Account
            </button>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                navigate("/settings");
              }}
              className="flex h-10 w-full items-center gap-2.5 px-4 text-sm text-ink hover:bg-hover"
            >
              <Settings className="h-4 w-4 text-muted" /> Settings
            </button>
            <button
              type="button"
              onClick={async () => {
                setOpen(false);
                await logout();
                navigate("/login", { replace: true });
              }}
              className="flex h-10 w-full items-center gap-2.5 px-4 text-sm text-danger hover:bg-danger-soft"
            >
              <LogOut className="h-4 w-4" /> Sign out
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function Header({ showMenuButton }: { showMenuButton: boolean }) {
  const { pathname } = useLocation();
  const openNav = useUiStore((s) => s.setNavDrawerOpen);
  return (
    <header className="flex h-14 shrink-0 items-center gap-1.5 border-b border-line bg-white px-2 sm:px-4">
      {showMenuButton && (
        <button
          type="button"
          onClick={() => openNav(true)}
          aria-label="Open navigation"
          className="flex h-10 w-10 items-center justify-center rounded-md text-muted hover:bg-hover hover:text-ink"
        >
          <MenuIcon className="h-5 w-5" />
        </button>
      )}
      <h1 className={cn("min-w-0 flex-1 truncate text-[15px] font-semibold text-ink", !showMenuButton && "pl-1")}>{pageTitle(pathname)}</h1>
      <NotificationMenu />
      <ProfileMenu />
    </header>
  );
}
