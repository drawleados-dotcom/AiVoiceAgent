import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { useAppSettings } from "@/stores/appSettingsStore";
import { addDays, formatDateOnly, todayKey } from "@/utils/format";
import { cn } from "@/utils/cn";
import { dropdownPanelClass, useAnchoredPanel } from "./floating";

/** Mirrors the `{ target: { value } }` shape of a native change event; value is `YYYY-MM-DD`, or "" when cleared. */
export interface DateChangeEvent {
  target: { value: string };
  currentTarget: { value: string };
}

export interface DatePickerProps {
  /** `YYYY-MM-DD`; empty or null for no date. */
  value?: string | null;
  onChange?: (e: DateChangeEvent) => void;
  id?: string;
  className?: string;
  disabled?: boolean;
  iconOnly?: boolean;
  placeholder?: string;
  "aria-label"?: string;
  "aria-invalid"?: boolean;
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const WIDTH = 296;
const HEIGHT = 376;

const isKey = (v: string | null | undefined): v is string => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v);
const pad = (n: number) => String(n).padStart(2, "0");
const keyOf = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
const partsOf = (key: string) => key.split("-").map(Number) as [number, number, number];
const weekdayOf = (key: string) => {
  const [y, m, d] = partsOf(key);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
};
const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** Same day in another month, clamped to that month's length (31 Jan + 1 month = 28/29 Feb). */
function addMonths(key: string, n: number): string {
  const [y, m, d] = partsOf(key);
  const total = y * 12 + (m - 1) + n;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  return keyOf(ny, nm, Math.min(d, daysIn(ny, nm)));
}

/** Themed calendar popup replacing the native date input. Value format matches `<input type="date">`. */
export function DatePicker({
  value,
  onChange,
  id,
  className,
  disabled,
  iconOnly = false,
  placeholder = "Select date",
  "aria-label": ariaLabel,
  "aria-invalid": ariaInvalid,
}: DatePickerProps) {
  const weekStart = useAppSettings((s) => (s.app.week_starts_on === "sunday" ? 0 : 1));
  useAppSettings((s) => s.app.date_format); // re-render when the display format changes

  const selected = isKey(value) ? value : null;
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<"days" | "months">("days");
  /** The focused day; its month is the month on show. */
  const [cursor, setCursor] = useState(() => selected ?? todayKey());
  const [yearShown, setYearShown] = useState(() => partsOf(cursor)[0]);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const focusDay = useRef(false);
  const focusMonth = useRef(false);

  const close = useCallback((refocus = true) => {
    setOpen(false);
    if (refocus) triggerRef.current?.focus();
  }, []);
  const dismiss = useCallback(() => close(false), [close]);
  const place = useAnchoredPanel({ open, anchorRef: triggerRef, panelRef, onDismiss: dismiss, minWidth: WIDTH, fixedWidth: true, height: HEIGHT });

  const show = () => {
    if (disabled) return;
    const start = selected ?? todayKey();
    setCursor(start);
    setYearShown(partsOf(start)[0]);
    setView("days");
    focusDay.current = true;
    setOpen(true);
  };

  const emit = (next: string) => {
    if (next !== (selected ?? "")) onChange?.({ target: { value: next }, currentTarget: { value: next } });
    close();
  };

  const [cy, cm] = partsOf(cursor);
  const today = todayKey();
  const days = useMemo(() => {
    const first = keyOf(cy, cm, 1);
    const start = addDays(first, -((weekdayOf(first) - weekStart + 7) % 7));
    return Array.from({ length: 42 }, (_, i) => addDays(start, i));
  }, [cy, cm, weekStart]);
  const weekdays = useMemo(() => Array.from({ length: 7 }, (_, i) => WEEKDAYS[(i + weekStart) % 7]), [weekStart]);

  // Move keyboard focus onto the cursor day when it was set from the keyboard or on open.
  useEffect(() => {
    if (!place || view !== "days" || !focusDay.current) return;
    focusDay.current = false;
    panelRef.current?.querySelector<HTMLButtonElement>(`[data-day="${cursor}"]`)?.focus();
  }, [cursor, place, view]);

  const moveCursor = (next: string) => {
    focusDay.current = true;
    setCursor(next);
  };

  const showDays = () => {
    focusDay.current = true;
    setView("days");
  };

  // Opening the month grid hands focus to the month on show, so the keyboard keeps its place.
  const showMonths = () => {
    setYearShown(partsOf(cursor)[0]);
    focusMonth.current = true;
    setView("months");
  };

  useEffect(() => {
    if (!place || view !== "months" || !focusMonth.current) return;
    focusMonth.current = false;
    panelRef.current?.querySelector<HTMLButtonElement>("[data-month-current]")?.focus();
  }, [place, view]);

  const onDayKey = (e: ReactKeyboardEvent) => {
    const dow = (weekdayOf(cursor) - weekStart + 7) % 7;
    const step: Record<string, () => string> = {
      ArrowLeft: () => addDays(cursor, -1),
      ArrowRight: () => addDays(cursor, 1),
      ArrowUp: () => addDays(cursor, -7),
      ArrowDown: () => addDays(cursor, 7),
      Home: () => addDays(cursor, -dow),
      End: () => addDays(cursor, 6 - dow),
      PageUp: () => addMonths(cursor, e.shiftKey ? -12 : -1),
      PageDown: () => addMonths(cursor, e.shiftKey ? 12 : 1),
    };
    if (step[e.key]) {
      e.preventDefault();
      moveCursor(step[e.key]());
    }
  };

  // Escape closes only the picker (not an enclosing Modal); Tab off either end returns to the trigger.
  const onPanelKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      if (view === "months") showDays();
      else close();
      return;
    }
    if (e.key !== "Tab") return;
    const focusables = [...e.currentTarget.querySelectorAll<HTMLElement>("button:not(:disabled)")].filter((b) => b.tabIndex >= 0);
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      close();
    } else if (!e.shiftKey && document.activeElement === last) {
      close(); // focus is back on the trigger, so Tab carries on to the next field
    }
  };

  const navBtn = "flex h-8 w-8 items-center justify-center rounded-md text-muted hover:bg-hover hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40";

  return (
    <div className={cn("relative", className)}>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={ariaLabel}
        title={iconOnly ? ariaLabel : undefined}
        aria-invalid={ariaInvalid || undefined}
        disabled={disabled}
        onClick={() => (open ? close() : show())}
        onKeyDown={(e) => {
          if (!open && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
            e.preventDefault();
            show();
          }
        }}
        className={cn(
          iconOnly ? "flex h-10 w-full items-center justify-center rounded-md hover:bg-hover focus-visible:ring-2 focus-visible:ring-accent" :
          "flex h-10 w-full items-center gap-2 rounded-md border bg-white pl-3 pr-2.5 text-left text-base text-ink transition-colors sm:text-sm",
          "hover:border-gray-300 focus:outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent/15",
          "disabled:cursor-not-allowed disabled:border-line disabled:bg-surface disabled:text-muted aria-[invalid=true]:border-danger",
          open ? "border-accent ring-2 ring-accent/15" : "border-line",
        )}
      >
        {!iconOnly && (
          <span className={cn("min-w-0 flex-1 truncate", !selected && "text-subtle")}>{selected ? formatDateOnly(selected) : placeholder}</span>
        )}
        <CalendarDays className={cn("h-4 w-4 shrink-0", open ? "text-accent" : "text-muted")} strokeWidth={1.8} />
      </button>

      {place &&
        createPortal(
          <div
            ref={panelRef}
            role="dialog"
            aria-label="Choose date"
            onKeyDown={onPanelKey}
            style={{ left: place.left, width: place.width, maxHeight: place.maxHeight, top: place.top, bottom: place.bottom }}
            className={cn(dropdownPanelClass, place.bottom !== undefined ? "origin-bottom" : "origin-top")}
          >
            <div className="scroll-thin min-h-0 flex-1 overflow-y-auto overscroll-contain p-2">
              {view === "days" ? (
                <>
                  <div className="mb-2 flex items-center justify-between">
                    <button
                      type="button"
                      onClick={showMonths}
                      aria-label={`${MONTHS[cm - 1]} ${cy}, choose month`}
                      className="flex h-8 items-center gap-1 rounded-md px-2 text-sm font-semibold text-ink hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                    >
                      {MONTHS[cm - 1]} {cy}
                      <ChevronDown className="h-3.5 w-3.5 text-muted" />
                    </button>
                    <div className="flex items-center gap-0.5">
                      <button type="button" aria-label="Previous month" onClick={() => setCursor(addMonths(cursor, -1))} className={navBtn}>
                        <ChevronLeft className="h-4 w-4" />
                      </button>
                      <button type="button" aria-label="Next month" onClick={() => setCursor(addMonths(cursor, 1))} className={navBtn}>
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-7 pb-1" aria-hidden>
                    {weekdays.map((w) => (
                      <span key={w} className="flex h-7 items-center justify-center text-[11px] font-medium uppercase tracking-wide text-subtle">
                        {w.slice(0, 2)}
                      </span>
                    ))}
                  </div>
                  <div className="grid grid-cols-7 gap-y-0.5" onKeyDown={onDayKey}>
                    {days.map((d) => {
                      const [y, m, day] = partsOf(d);
                      const inMonth = m === cm;
                      const isSel = d === selected;
                      const isToday = d === today;
                      return (
                        <button
                          key={d}
                          type="button"
                          data-day={d}
                          tabIndex={d === cursor ? 0 : -1}
                          aria-label={`${WEEKDAYS[weekdayOf(d)]}, ${day} ${MONTHS[m - 1]} ${y}`}
                          aria-pressed={isSel}
                          aria-current={isToday ? "date" : undefined}
                          onClick={() => emit(d)}
                          className={cn(
                            "relative mx-auto flex h-9 w-9 items-center justify-center rounded-md text-sm tabular-nums transition-colors",
                            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50",
                            isSel
                              ? "bg-accent font-semibold text-white hover:bg-accent-hover"
                              : isToday
                                ? "font-semibold text-accent hover:bg-accent-soft"
                                : inMonth
                                  ? "text-ink hover:bg-hover"
                                  : "text-subtle hover:bg-hover",
                          )}
                        >
                          {day}
                          {isToday && !isSel && <span className="absolute bottom-1 h-1 w-1 rounded-full bg-accent" />}
                        </button>
                      );
                    })}
                  </div>
                </>
              ) : (
                <>
                  <div className="mb-2 flex items-center justify-between">
                    <button
                      type="button"
                      onClick={showDays}
                      aria-label={`${yearShown}, back to days`}
                      className="flex h-8 items-center rounded-md px-2 text-sm font-semibold text-ink hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                    >
                      {yearShown}
                    </button>
                    <div className="flex items-center gap-0.5">
                      <button type="button" aria-label="Previous year" onClick={() => setYearShown((y) => y - 1)} className={navBtn}>
                        <ChevronLeft className="h-4 w-4" />
                      </button>
                      <button type="button" aria-label="Next year" onClick={() => setYearShown((y) => y + 1)} className={navBtn}>
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5 py-1">
                    {MONTHS.map((name, i) => {
                      const isCur = yearShown === cy && i + 1 === cm;
                      return (
                        <button
                          key={name}
                          type="button"
                          data-month-current={i + 1 === cm || undefined}
                          onClick={() => {
                            setCursor(keyOf(yearShown, i + 1, Math.min(partsOf(cursor)[2], daysIn(yearShown, i + 1))));
                            showDays();
                          }}
                          className={cn(
                            "h-12 rounded-md text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50",
                            isCur ? "bg-accent-soft font-semibold text-accent" : "text-ink hover:bg-hover",
                          )}
                        >
                          {name.slice(0, 3)}
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
              <div className="mt-2 flex items-center justify-between border-t border-line pt-2">
                <button
                  type="button"
                  onClick={() => emit("")}
                  disabled={!selected}
                  className="h-8 rounded-md px-2.5 text-sm text-muted hover:bg-hover hover:text-ink disabled:opacity-40 disabled:hover:bg-transparent"
                >
                  Clear
                </button>
                <button type="button" onClick={() => emit(today)} className="h-8 rounded-md px-2.5 text-sm font-medium text-accent hover:bg-accent-soft">
                  Today
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
