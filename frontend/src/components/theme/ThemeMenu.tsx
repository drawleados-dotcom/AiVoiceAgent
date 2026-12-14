import { useCallback, useRef, useState } from "react";
import { Check, Palette } from "lucide-react";
import { useAppTheme } from "@/components/theme/AppThemeController";
import { ThemeSwatch } from "@/components/theme/ThemeSwatch";
import { useClickOutside } from "@/hooks/useClickOutside";
import { THEME_MODES, effectiveMode, setUserMode, themeSwatch } from "@/lib/theme";
import { useAuthStore } from "@/stores/authStore";
import { cn } from "@/utils/cn";

/** Header palette: lets a signed-in user pick their own theme, when the admin allows it. Saved in this browser only. */
export function ThemeMenu({ panelClassName }: { panelClassName: string }) {
  const user = useAuthStore((s) => s.user);
  const setting = useAppTheme();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useClickOutside(ref, close, open);

  if (!user || !setting.allow_user_choice) return null;
  const currentMode = effectiveMode(setting, user.id);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-label="Theme"
        title="Theme"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="relative flex h-10 w-10 items-center justify-center rounded-md text-muted hover:bg-hover hover:text-ink"
      >
        <Palette className="h-[18px] w-[18px]" strokeWidth={1.8} />
      </button>
      {open && (
        <div className={cn(panelClassName, "p-1 sm:w-64")} role="menu" aria-label="Theme">
          {THEME_MODES.map((m) => {
            const selected = m.id === currentMode;
            return (
              <button
                key={m.id}
                type="button"
                role="menuitemradio"
                aria-checked={selected}
                onClick={() => {
                  setUserMode(user.id, m.id);
                  setOpen(false);
                }}
                className={cn(
                  "flex h-10 w-full items-center gap-3 rounded-md px-2.5 text-left text-sm text-ink hover:bg-hover",
                  selected && "font-medium",
                )}
              >
                <ThemeSwatch colors={themeSwatch(m.id, setting.custom)} className="h-5 w-10" />
                <span className="min-w-0 flex-1 truncate">{m.label}</span>
                {selected && <Check className="h-4 w-4 shrink-0 text-accent" strokeWidth={2.2} />}
              </button>
            );
          })}
          <div className="mt-1 border-t border-line px-2.5 pb-1.5 pt-2 text-xs text-muted">Changes your screen only.</div>
        </div>
      )}
    </div>
  );
}
