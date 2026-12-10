import { useEffect, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/utils/cn";

/** Overlay side panel used on tablet and mobile for secondary panes. */
export function Drawer({
  open,
  onClose,
  side = "left",
  children,
  label,
  className,
}: {
  open: boolean;
  onClose: () => void;
  side?: "left" | "right";
  children: ReactNode;
  label: string;
  className?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  return createPortal(
    <div className={cn("fixed inset-0 z-40", open ? "visible" : "pointer-events-none invisible")} aria-hidden={!open}>
      <div
        className={cn("absolute inset-0 bg-gray-900/25 transition-opacity duration-200", open ? "opacity-100" : "opacity-0")}
        onClick={onClose}
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={label}
        className={cn(
          "app-height absolute top-0 flex w-80 max-w-[88vw] flex-col bg-white shadow-xl transition-transform duration-200",
          side === "left" ? "left-0" : "right-0",
          open ? "translate-x-0" : side === "left" ? "-translate-x-full" : "translate-x-full",
          className,
        )}
      >
        {children}
      </aside>
    </div>,
    document.body,
  );
}
