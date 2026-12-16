import {
  Children,
  Fragment,
  isValidElement,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactElement,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Search } from "lucide-react";
import { cn } from "@/utils/cn";
import { dropdownPanelClass, useAnchoredPanel } from "./floating";

/** Mirrors the `{ target: { value } }` shape of a native change event, so call sites stay `e.target.value`. */
export interface SelectChangeEvent {
  target: { value: string };
  currentTarget: { value: string };
}

export interface SelectProps {
  value?: string | number;
  onChange?: (e: SelectChangeEvent) => void;
  /** `<option>` elements, as with a native select. */
  children: ReactNode;
  id?: string;
  className?: string;
  disabled?: boolean;
  /** Shown when the value matches no option. */
  placeholder?: string;
  size?: "sm" | "md";
  /** Show a filter box. Defaults to on for lists longer than SEARCH_THRESHOLD. */
  searchable?: boolean;
  "aria-label"?: string;
  "aria-invalid"?: boolean;
}

interface Option {
  value: string;
  label: string;
  disabled: boolean;
}

const SEARCH_THRESHOLD = 10;
const MAX_HEIGHT = 300;
const MIN_WIDTH = 176;
const ROW = 36;

function textOf(node: ReactNode): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (isValidElement<{ children?: ReactNode }>(node)) return textOf(node.props.children);
  return "";
}

function collectOptions(children: ReactNode, out: Option[] = []): Option[] {
  Children.forEach(children, (child) => {
    if (!isValidElement(child)) return;
    if (child.type === Fragment) {
      collectOptions((child as ReactElement<{ children?: ReactNode }>).props.children, out);
      return;
    }
    if (child.type !== "option") return;
    const props = (child as ReactElement<{ value?: string | number; disabled?: boolean; children?: ReactNode }>).props;
    const label = textOf(props.children);
    out.push({ value: props.value === undefined ? label : String(props.value), label, disabled: !!props.disabled });
  });
  return out;
}

/** Themed replacement for the native `<select>`: same `value`/`onChange`/`<option>` API, Ai Voice Vision-styled popup. */
export function Select({
  value,
  onChange,
  children,
  id,
  className,
  disabled,
  placeholder,
  size = "md",
  searchable,
  "aria-label": ariaLabel,
  "aria-invalid": ariaInvalid,
}: SelectProps) {
  const options = useMemo(() => collectOptions(children), [children]);
  const current = value == null ? "" : String(value);
  const selectedIndex = options.findIndex((o) => o.value === current);
  const selected = selectedIndex >= 0 ? options[selectedIndex] : null;
  const showSearch = searchable ?? options.length > SEARCH_THRESHOLD;

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(-1);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const typeahead = useRef({ text: "", at: 0 });
  const listId = useId();

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return options.map((o, index) => ({ ...o, index })).filter((o) => !q || o.label.toLowerCase().includes(q));
  }, [options, query]);

  const firstEnabled = useCallback(
    (from: number, step: 1 | -1) => {
      for (let i = from; i >= 0 && i < visible.length; i += step) if (!visible[i].disabled) return i;
      return -1;
    },
    [visible],
  );

  const openList = useCallback(
    (highlight?: number) => {
      if (disabled || !options.length) return;
      setQuery("");
      setActive(highlight ?? (selectedIndex >= 0 ? selectedIndex : options.findIndex((o) => !o.disabled)));
      setOpen(true);
    },
    [disabled, options, selectedIndex],
  );

  const close = useCallback((refocus = true) => {
    setOpen(false);
    if (refocus) triggerRef.current?.focus();
  }, []);

  const choose = (opt: Option | undefined) => {
    if (!opt || opt.disabled) return;
    if (opt.value !== current) onChange?.({ target: { value: opt.value }, currentTarget: { value: opt.value } });
    close();
  };

  const dismiss = useCallback(() => close(false), [close]);
  const place = useAnchoredPanel({
    open,
    anchorRef: triggerRef,
    panelRef,
    onDismiss: dismiss,
    minWidth: MIN_WIDTH,
    height: options.length * ROW + 10 + (showSearch ? 48 : 0),
    maxHeight: MAX_HEIGHT,
  });
  const placed = place !== null;

  // Focus the filter box on devices with a mouse; touch users get the list without a keyboard popping up.
  useEffect(() => {
    if (placed && showSearch && window.matchMedia("(pointer: fine)").matches) searchRef.current?.focus();
  }, [placed, showSearch]);

  // While filtering, highlight the first match.
  useEffect(() => {
    if (open && query) setActive(visible.find((o) => !o.disabled)?.index ?? -1);
  }, [open, query, visible]);

  // Scroll the highlighted option into view inside the list only.
  useEffect(() => {
    const list = listRef.current;
    const el = list?.querySelector<HTMLElement>(`[data-index="${active}"]`);
    if (!list || !el) return;
    if (el.offsetTop < list.scrollTop) list.scrollTop = el.offsetTop - 4;
    else if (el.offsetTop + el.offsetHeight > list.scrollTop + list.clientHeight)
      list.scrollTop = el.offsetTop + el.offsetHeight - list.clientHeight + 4;
  }, [active, placed]);

  const findByPrefix = (prefix: string, after: number) => {
    const n = options.length;
    for (let k = 1; k <= n; k++) {
      const i = (after + k + n) % n;
      if (!options[i].disabled && options[i].label.toLowerCase().startsWith(prefix)) return i;
    }
    return -1;
  };

  const onKeyDown = (e: ReactKeyboardEvent<HTMLElement>, fromSearch: boolean) => {
    if (disabled) return;
    const pos = visible.findIndex((o) => o.index === active);
    const move = (to: number) => {
      if (to >= 0) setActive(visible[to].index);
    };

    if (!open) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) {
        e.preventDefault();
        openList();
      } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const hit = findByPrefix(e.key.toLowerCase(), selectedIndex);
        if (hit >= 0) openList(hit);
      }
      return;
    }

    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        move(pos < 0 ? firstEnabled(0, 1) : firstEnabled(pos + 1, 1));
        return;
      case "ArrowUp":
        e.preventDefault();
        move(pos < 0 ? firstEnabled(visible.length - 1, -1) : firstEnabled(pos - 1, -1));
        return;
      case "PageDown":
        e.preventDefault();
        move(firstEnabled(Math.min(visible.length - 1, Math.max(pos, 0) + 8), -1));
        return;
      case "PageUp":
        e.preventDefault();
        move(firstEnabled(Math.max(0, pos - 8), 1));
        return;
      case "Home":
        if (fromSearch) return;
        e.preventDefault();
        move(firstEnabled(0, 1));
        return;
      case "End":
        if (fromSearch) return;
        e.preventDefault();
        move(firstEnabled(visible.length - 1, -1));
        return;
      case "Enter":
        e.preventDefault();
        choose(options[active]);
        return;
      case "Escape":
        // Stop here so an enclosing Modal or Drawer stays open.
        e.preventDefault();
        e.stopPropagation();
        close();
        return;
      case "Tab":
        close();
        return;
    }

    if (fromSearch) return;
    if (e.key === " ") {
      e.preventDefault();
      choose(options[active]);
    } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const now = Date.now();
      const t = typeahead.current;
      t.text = now - t.at < 600 ? t.text + e.key.toLowerCase() : e.key.toLowerCase();
      t.at = now;
      const hit = findByPrefix(t.text, t.text.length > 1 ? active - 1 : active);
      if (hit >= 0) setActive(hit);
    }
  };

  const sm = size === "sm";
  const label = selected?.label ?? placeholder ?? options[0]?.label ?? "";

  return (
    <div className={cn("relative", className)}>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open && active >= 0 ? `${listId}-${active}` : undefined}
        aria-label={ariaLabel}
        aria-invalid={ariaInvalid || undefined}
        disabled={disabled}
        onClick={() => (open ? close() : openList())}
        onKeyDown={(e) => onKeyDown(e, false)}
        className={cn(
          "flex w-full items-center gap-2 rounded-md border bg-white text-left text-ink transition-colors",
          "hover:border-gray-300 focus:outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent/15",
          "disabled:cursor-not-allowed disabled:border-line disabled:bg-surface disabled:text-muted aria-[invalid=true]:border-danger",
          sm ? "h-8 pl-2.5 pr-2 text-[13px]" : "h-10 pl-3 pr-2.5 text-base sm:text-sm",
          open ? "border-accent ring-2 ring-accent/15" : "border-line",
        )}
      >
        <span className={cn("min-w-0 flex-1 truncate", !selected && placeholder && "text-subtle")}>{label}</span>
        <ChevronDown
          className={cn("shrink-0 text-muted transition-transform duration-150", sm ? "h-3.5 w-3.5" : "h-4 w-4", open && "rotate-180 text-accent")}
        />
      </button>

      {open &&
        place &&
        createPortal(
          <div
            ref={panelRef}
            style={{ left: place.left, width: place.width, maxHeight: place.maxHeight, top: place.top, bottom: place.bottom }}
            className={cn(dropdownPanelClass, place.bottom !== undefined ? "origin-bottom" : "origin-top")}
          >
            {showSearch && (
              <div className="relative mb-1 shrink-0">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-subtle" />
                <input
                  ref={searchRef}
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => onKeyDown(e, true)}
                  placeholder="Search…"
                  aria-label="Filter options"
                  aria-controls={listId}
                  aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
                  autoComplete="off"
                  spellCheck={false}
                  className="h-9 w-full rounded-md border border-line bg-surface pl-8 pr-2.5 text-base text-ink placeholder:text-subtle focus:border-accent focus:bg-white focus:outline-none sm:text-sm"
                />
              </div>
            )}
            <ul
              ref={listRef}
              id={listId}
              role="listbox"
              aria-label={ariaLabel}
              onMouseDown={(e) => e.preventDefault()}
              className="scroll-thin relative min-h-0 flex-1 overflow-y-auto overscroll-contain"
            >
              {visible.map((o) => {
                const isSelected = o.index === selectedIndex;
                const isActive = o.index === active;
                return (
                  <li
                    key={`${o.index}:${o.value}`}
                    id={`${listId}-${o.index}`}
                    data-index={o.index}
                    role="option"
                    aria-selected={isSelected}
                    aria-disabled={o.disabled || undefined}
                    onPointerMove={() => !o.disabled && o.index !== active && setActive(o.index)}
                    onClick={() => choose(o)}
                    className={cn(
                      "flex min-h-9 select-none items-center gap-2 rounded-md px-2.5 py-1.5 text-sm",
                      o.disabled
                        ? "cursor-not-allowed text-subtle"
                        : isSelected
                          ? cn("cursor-pointer font-medium text-accent", isActive ? "bg-indigo-100" : "bg-accent-soft")
                          : cn("cursor-pointer text-ink", isActive && "bg-hover"),
                    )}
                  >
                    <span className="min-w-0 flex-1 truncate">{o.label}</span>
                    {isSelected && <Check className="h-4 w-4 shrink-0" strokeWidth={2.2} />}
                  </li>
                );
              })}
              {!visible.length && <li className="px-2.5 py-6 text-center text-sm text-muted">No matches</li>}
            </ul>
          </div>,
          document.body,
        )}
    </div>
  );
}
