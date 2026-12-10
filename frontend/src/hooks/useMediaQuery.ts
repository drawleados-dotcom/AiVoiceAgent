import { useSyncExternalStore } from "react";

export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (cb) => {
      const mql = window.matchMedia(query);
      mql.addEventListener("change", cb);
      return () => mql.removeEventListener("change", cb);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

export type Breakpoint = "mobile" | "tablet" | "desktop";

/** mobile: < 768px · tablet: 768–1023px · desktop: ≥ 1024px */
export function useBreakpoint(): Breakpoint {
  const isDesktop = useMediaQuery("(min-width: 1024px)");
  const isTablet = useMediaQuery("(min-width: 768px)");
  return isDesktop ? "desktop" : isTablet ? "tablet" : "mobile";
}
