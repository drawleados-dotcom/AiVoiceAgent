import { useEffect, useSyncExternalStore } from "react";
import { announceTheme, applyTheme, effectiveMode, getAppTheme, subscribeTheme } from "@/lib/theme";
import { appThemeApi } from "@/services/appTheme";
import { useAuthStore } from "@/stores/authStore";

function applyCurrent() {
  const { status, user } = useAuthStore.getState();
  // While sign-in is still being checked, keep the theme theme-boot.js restored: applying the app theme
  // now would flash it before the user's own pick comes back.
  if (status === "loading") return;
  const setting = getAppTheme();
  applyTheme(effectiveMode(setting, user?.id), setting.custom);
}

/** Mounted once at the top of the app: fetches the app theme on load and when the user changes, then applies it. */
export function AppThemeController() {
  const status = useAuthStore((s) => s.status);
  const userId = useAuthStore((s) => s.user?.id ?? null);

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
  }, [status, userId]);

  return null;
}

/** The app theme setting, kept current as it changes. */
export function useAppTheme() {
  return useSyncExternalStore(subscribeTheme, getAppTheme);
}
