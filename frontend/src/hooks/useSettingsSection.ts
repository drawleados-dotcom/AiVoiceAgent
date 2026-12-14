import { useEffect, useState } from "react";
import { useEditMode } from "@/hooks/useEditMode";
import { useResource } from "@/hooks/useResource";
import { errorMessage } from "@/services/api";
import { settingsApi } from "@/services/settings";
import { toast } from "@/stores/toastStore";
import type { AllSettings } from "@/types/settings";

/**
 * Load, edit and save one server-side settings section. The form is read-only
 * until `startEdit`; a successful save locks it again and `cancelEdit` restores the saved values.
 */
export function useSettingsSection<K extends keyof AllSettings>(key: K) {
  const res = useResource(() => settingsApi.all(), []);
  const [value, setValue] = useState<AllSettings[K] | null>(null);
  const [saving, setSaving] = useState(false);
  const { editing, startEdit, cancelEdit, finishEdit } = useEditMode(value, setValue);

  useEffect(() => {
    if (res.data) setValue(res.data[key]);
  }, [res.data, key]);

  const save = async (next?: AllSettings[K]): Promise<AllSettings[K] | null> => {
    const v = next ?? value;
    if (!v) return null;
    setSaving(true);
    try {
      const saved = await settingsApi.update(key, v);
      setValue(saved);
      finishEdit();
      toast.success("Settings saved");
      return saved;
    } catch (e) {
      toast.error(errorMessage(e));
      return null;
    } finally {
      setSaving(false);
    }
  };

  const patch = (p: Partial<AllSettings[K]>) => setValue((v) => (v ? { ...v, ...p } : v));

  return {
    value,
    patch,
    save,
    saving,
    editing,
    startEdit,
    cancelEdit,
    loading: res.loading && !value,
    error: res.error,
    reload: res.reload,
  };
}
