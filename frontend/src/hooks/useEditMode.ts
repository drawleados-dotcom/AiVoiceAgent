import { useState } from "react";

/**
 * Read-only until Edit: `startEdit` remembers the current values, `cancelEdit`
 * puts them back, and `finishEdit` (call it after a successful save) locks the form again.
 */
export function useEditMode<T>(current: T, restore: (saved: T) => void) {
  const [snapshot, setSnapshot] = useState<{ value: T } | null>(null);
  return {
    editing: snapshot !== null,
    startEdit: () => setSnapshot({ value: current }),
    cancelEdit: () => {
      if (snapshot) restore(snapshot.value);
      setSnapshot(null);
    },
    finishEdit: () => setSnapshot(null),
  };
}
