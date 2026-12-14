import type { ReactNode } from "react";
import { Pencil } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { cn } from "@/utils/cn";

/** Disables every field inside it (inputs, selects, toggles) while `locked`. */
export function EditLock({ locked, className, children }: { locked: boolean; className?: string; children: ReactNode }) {
  return (
    <fieldset disabled={locked} className={cn("min-w-0", className)}>
      {children}
    </fieldset>
  );
}

interface EditActionsProps {
  editing: boolean;
  saving?: boolean;
  onEdit: () => void;
  onCancel: () => void;
  onSave: () => void;
  saveDisabled?: boolean;
  saveLabel?: string;
}

/** An Edit button while the form is locked; Cancel and Save while it is being edited. */
export function EditActions({ editing, saving, onEdit, onCancel, onSave, saveDisabled, saveLabel = "Save" }: EditActionsProps) {
  if (!editing) {
    return (
      <Button variant="primary" icon={Pencil} onClick={onEdit}>
        Edit
      </Button>
    );
  }
  return (
    <>
      <Button variant="ghost" disabled={saving} onClick={onCancel}>
        Cancel
      </Button>
      <Button variant="primary" loading={saving} disabled={saveDisabled} onClick={onSave}>
        {saveLabel}
      </Button>
    </>
  );
}
