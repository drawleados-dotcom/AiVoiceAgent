import { useEffect, useState } from "react";
import { Textarea } from "@/components/ui/Form";

export function JsonEditor({ label, value, onChange, onValidity }: { label: string; value: unknown; onChange: (v: unknown) => void; onValidity?: (valid: boolean) => void }) {
  const [text, setText] = useState(JSON.stringify(value, null, 2));
  const [error, setError] = useState("");
  useEffect(() => { setText(JSON.stringify(value, null, 2)); setError(""); }, [value]);
  return <label className="block space-y-2 text-sm text-ink"><span>{label}</span>
    <Textarea className="min-h-32 font-mono text-xs" value={text} aria-invalid={!!error} onChange={e => {
      setText(e.target.value);
      try { const v: unknown = JSON.parse(e.target.value); setError(""); onValidity?.(true); onChange(v); }
      catch { setError("Enter valid JSON before saving or testing."); onValidity?.(false); }
    }} />{error && <span role="alert" className="text-xs text-danger">{error}</span>}
  </label>;
}
