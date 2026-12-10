import { CircleAlert, CircleCheck, Info, X } from "lucide-react";
import { useToastStore } from "@/stores/toastStore";
import { cn } from "@/utils/cn";

const ICONS = { success: CircleCheck, error: CircleAlert, info: Info };
const COLORS = { success: "text-success", error: "text-danger", info: "text-accent" };

export function Toaster() {
  const { toasts, dismiss } = useToastStore();
  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-[60] flex flex-col items-stretch gap-2 sm:inset-x-auto sm:right-4 sm:w-96"
    >
      {toasts.map((t) => {
        const Icon = ICONS[t.tone];
        return (
          <div
            key={t.id}
            role={t.tone === "error" ? "alert" : "status"}
            className="pointer-events-auto flex items-start gap-2.5 rounded-lg border border-line bg-white px-3.5 py-3 text-sm text-ink shadow-lg"
          >
            <Icon className={cn("mt-0.5 h-4 w-4 shrink-0", COLORS[t.tone])} />
            <div className="min-w-0 flex-1 break-words">{t.message}</div>
            <button type="button" aria-label="Dismiss" onClick={() => dismiss(t.id)} className="text-subtle hover:text-ink">
              <X className="h-4 w-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
