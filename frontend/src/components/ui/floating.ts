import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";

/** Shared look for every floating dropdown panel (selects, date pickers and overflow menus). */
export const dropdownPanelClass =
  "fixed z-[70] flex flex-col overflow-hidden rounded-lg border border-line bg-white p-1 shadow-lg shadow-gray-900/10 animate-pop";

export interface Placement {
  left: number;
  width: number;
  maxHeight: number;
  top?: number;
  bottom?: number;
}

interface AnchoredPanelOptions {
  open: boolean;
  anchorRef: RefObject<HTMLElement | null>;
  panelRef: RefObject<HTMLElement | null>;
  /** Called on a press outside the anchor and panel, or when the anchor scrolls out of view. */
  onDismiss: () => void;
  /** The panel is at least this wide, and no wider when `fixedWidth` is set; otherwise it matches the anchor. */
  minWidth: number;
  fixedWidth?: boolean;
  /** Height the panel wants; it opens upward when there is more room above. */
  height: number;
  maxHeight?: number;
}

const GAP = 4;
const MARGIN = 8;

/**
 * Places a portal panel under its anchor (or above it near the viewport bottom), keeps it attached
 * while anything scrolls or resizes, and dismisses it on an outside press. Returns null until placed.
 */
export function useAnchoredPanel({
  open,
  anchorRef,
  panelRef,
  onDismiss,
  minWidth,
  fixedWidth,
  height,
  maxHeight = height,
}: AnchoredPanelOptions): Placement | null {
  const [place, setPlace] = useState<Placement | null>(null);
  const dismiss = useRef(onDismiss);
  dismiss.current = onDismiss;

  const position = useCallback(() => {
    const el = anchorRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.visualViewport?.height ?? window.innerHeight;
    if (r.bottom < 0 || r.top > vh) {
      dismiss.current();
      return;
    }
    const width = Math.min(fixedWidth ? minWidth : Math.max(r.width, minWidth), vw - MARGIN * 2);
    const left = Math.min(Math.max(MARGIN, r.left), vw - width - MARGIN);
    const want = Math.min(maxHeight, height);
    const below = vh - r.bottom - GAP - MARGIN;
    const above = r.top - GAP - MARGIN;
    const down = below >= want || below >= above;
    const room = Math.max(120, Math.min(maxHeight, down ? below : above));
    // `bottom` is measured from the layout viewport, which a mobile keyboard does not shrink.
    setPlace(
      down
        ? { left, width, maxHeight: room, top: r.bottom + GAP }
        : { left, width, maxHeight: room, bottom: window.innerHeight - r.top + GAP },
    );
  }, [anchorRef, minWidth, fixedWidth, height, maxHeight]);

  useLayoutEffect(() => {
    if (open) position();
    else setPlace(null);
  }, [open, position]);

  useEffect(() => {
    if (!open) return;
    let frame = 0;
    const follow = (e: Event) => {
      if (e.target instanceof Node && panelRef.current?.contains(e.target)) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(position);
    };
    const onPointer = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!panelRef.current?.contains(t) && !anchorRef.current?.contains(t)) dismiss.current();
    };
    document.addEventListener("pointerdown", onPointer);
    window.addEventListener("resize", follow);
    window.addEventListener("scroll", follow, true);
    window.visualViewport?.addEventListener("resize", follow);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("pointerdown", onPointer);
      window.removeEventListener("resize", follow);
      window.removeEventListener("scroll", follow, true);
      window.visualViewport?.removeEventListener("resize", follow);
    };
  }, [open, position, anchorRef, panelRef]);

  return open ? place : null;
}
