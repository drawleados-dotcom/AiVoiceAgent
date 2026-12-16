import { useState, type ReactNode } from "react";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Notice } from "@/components/ui/Feedback";
import { DatePicker, Input } from "@/components/ui/Form";
import { Modal } from "@/components/ui/Modal";
import { useResource } from "@/hooks/useResource";
import { errorMessage } from "@/services/api";
import { voiceApi } from "@/services/voice";
import { toast } from "@/stores/toastStore";
import { cn } from "@/utils/cn";
import { formatDateOnly, todayKey } from "@/utils/format";

type Scope = "selected" | "day" | "all";

const CONFIRM_WORD = "DELETE";
const plural = (n: number) => `${n} call${n === 1 ? "" : "s"}`;

function Option({ checked, onSelect, disabled, label, hint, children }: {
  checked: boolean;
  onSelect: () => void;
  disabled?: boolean;
  label: string;
  hint: string;
  children?: ReactNode;
}) {
  return (
    <div className={cn("rounded-md border", checked ? "border-accent bg-accent-soft/40" : "border-line", disabled && "opacity-50")}>
      <label className={cn("flex items-start gap-3 px-3 py-2.5", disabled ? "cursor-not-allowed" : "cursor-pointer")}>
        <input type="radio" name="delete-scope" checked={checked} onChange={onSelect} disabled={disabled} className="mt-0.5 h-4 w-4 shrink-0 accent-accent" />
        <span className="min-w-0">
          <span className="block text-sm font-medium text-ink">{label}</span>
          <span className="mt-0.5 block text-xs text-muted">{hint}</span>
        </span>
      </label>
      {checked && children && <div className="px-3 pb-3 pl-10">{children}</div>}
    </div>
  );
}

/** Delete the ticked calls, one day's calls, or the whole history. Mount it only while open, so it starts fresh. */
export function DeleteCallsModal({ selected, onClose, onDeleted }: { selected: number[]; onClose: () => void; onDeleted: () => void }) {
  const [scope, setScope] = useState<Scope>(selected.length ? "selected" : "day");
  const [day, setDay] = useState(todayKey);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);

  const counted = scope === "all" || (scope === "day" && !!day);
  const counts = useResource(
    () => (counted ? voiceApi.countCalls(scope === "day" ? day : undefined) : Promise.resolve(null)),
    [scope, day],
  );
  // While a new count loads, `data` still belongs to the previous choice.
  const count = counts.loading || counts.error ? null : counts.data;
  const total = scope === "selected" ? selected.length : (count?.deletable ?? 0);
  const ready = total > 0 && (scope !== "all" || typed.trim().toUpperCase() === CONFIRM_WORD);

  const remove = async () => {
    setBusy(true);
    try {
      const { deleted, skipped } = await voiceApi.deleteCalls(
        scope === "selected" ? { ids: selected } : scope === "day" ? { day } : { all: true },
      );
      const kept = skipped ? ` ${plural(skipped)} still in progress kept.` : "";
      if (deleted) toast.success(`${plural(deleted)} deleted.${kept}`);
      else toast.info(`No calls deleted.${kept}`);
      onDeleted();
      onClose();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const where = scope === "day" ? ` on ${formatDateOnly(day)}` : "";
  const summary = count && (
    <p className="text-xs text-muted" role="status">
      {count.deletable ? `${plural(count.deletable)}${where} will be deleted.` : `No calls to delete${where}.`}
      {count.in_progress > 0 && ` ${plural(count.in_progress)} still in progress will be kept.`}
    </p>
  );
  const countLine = counts.error ? <p className="text-xs text-danger">{counts.error}</p> : summary;

  return (
    <Modal
      open
      onClose={onClose}
      title="Delete call history"
      size="sm"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="danger" icon={Trash2} loading={busy} disabled={!ready} onClick={() => void remove()}>
            {total ? `Delete ${plural(total)}` : "Delete"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-2.5">
        <Option
          checked={scope === "selected"}
          onSelect={() => setScope("selected")}
          disabled={!selected.length}
          label={selected.length ? `Selected calls (${selected.length})` : "Selected calls"}
          hint={selected.length ? "Only the calls you ticked in the list." : "Tick calls in the list first."}
        />
        <Option checked={scope === "day"} onSelect={() => setScope("day")} label="Specific date" hint="Every call that started on one day.">
          <DatePicker value={day} onChange={(e) => setDay(e.target.value)} aria-label="Date to delete" />
          <div className="mt-2">{countLine}</div>
        </Option>
        <Option checked={scope === "all"} onSelect={() => setScope("all")} label="Whole history" hint="Every call, including any hidden by the filters.">
          {countLine}
          {!!count?.deletable && (
            <label className="mt-3 block text-[13px] text-ink">
              <span className="mb-1.5 block">
                Type <span className="font-mono font-semibold">{CONFIRM_WORD}</span> to confirm
              </span>
              <Input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
            </label>
          )}
        </Option>
        <Notice tone="warning">Transcripts and summaries of these calls are deleted too. This cannot be undone.</Notice>
      </div>
    </Modal>
  );
}
