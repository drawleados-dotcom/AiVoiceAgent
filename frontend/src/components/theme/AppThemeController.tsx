import { useEffect, useSyncExternalStore } from "react";
import { announceTheme, applyTheme, getAppTheme, subscribeTheme } from "@/lib/theme";
import { appThemeApi } from "@/services/appTheme";
import { useAuthStore } from "@/stores/authStore";

/** Every user sees the app theme the super admin set in Settings → Appearance. */
function applyCurrent() {
  const setting = getAppTheme();
  applyTheme(setting.mode, setting.custom);
}

/** Mounted once at the top of the app: fetches the app theme on load and after sign-in or sign-out, then applies it. */
export function AppThemeController() {
  const status = useAuthStore((s) => s.status);

  useEffect(() => subscribeTheme(applyCurrent), []);

  useEffect(() => {
    if (status === "loading") return;
    applyCurrent();
    let cancelled = false;
    appThemeApi
      .get()
      .then((setting) => {
        if (!cancelled) announceTheme(setting);
      })
      .catch(() => {
        /* keep the cached theme */
      });
    return () => {
      cancelled = true;
    };
  }, [status]);

  return null;
}

/** The app theme setting, kept current as it changes. */
export function useAppTheme() {
  return useSyncExternalStore(subscribeTheme, getAppTheme);
}
