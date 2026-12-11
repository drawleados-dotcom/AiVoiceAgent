import { APP_VERSION } from "@/version";

/** Small, non-interactive version label pinned to the bottom-right corner of every screen. */
export function VersionBadge() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed bottom-[max(0.25rem,env(safe-area-inset-bottom))] right-[max(0.5rem,env(safe-area-inset-right))] z-30 select-none font-sans text-[8.4px] leading-none text-subtle"
    >
      Version {APP_VERSION}
    </div>
  );
}
