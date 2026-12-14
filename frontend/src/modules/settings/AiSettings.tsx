import { useState } from "react";
import { Pencil, Zap } from "lucide-react";
import { Badge, ConfiguredBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { ErrorState, Notice, PageLoader } from "@/components/ui/Feedback";
import { Field, Input, Select, Textarea } from "@/components/ui/Form";
import { Page } from "@/components/ui/Page";
import { useResource } from "@/hooks/useResource";
import { useSettingsSection } from "@/hooks/useSettingsSection";
import { errorMessage } from "@/services/api";
import { settingsApi } from "@/services/settings";
import type { AiProviderId } from "@/types/settings";

const ENV_HINT: Record<AiProviderId, string> = {
  openai: "OPENAI_API_KEY",
  gemini: "GEMINI_API_KEY",
  local: "LOCAL_LLM_BASE_URL",
};

export default function AiSettings() {
  const { value, patch, save, saving, loading, error, reload } = useSettingsSection("ai");
  const providers = useResource(settingsApi.aiProviders);
  const [testing, setTesting] = useState(false);
  const [test, setTest] = useState<{ ok: boolean; text: string } | null>(null);
  // Saved values stay locked until Edit is clicked; this holds them so Cancel can restore them.
  const [snapshot, setSnapshot] = useState<typeof value>(null);
  const editing = snapshot !== null;

  if (loading) return <PageLoader />;
  if (error || !value) return <ErrorState message={error ?? "Could not load settings."} onRetry={reload} />;

  const list = providers.data ?? [];
  const selected = list.find((p) => p.id === value.provider);

  const startEdit = () => setSnapshot(value);
  const cancelEdit = () => {
    if (snapshot) patch(snapshot);
    setSnapshot(null);
  };

  const onSave = async () => {
    const saved = await save();
    if (saved) {
      setSnapshot(null);
      setTest(null);
      void providers.reload();
    }
  };

  const runTest = async () => {
    setTesting(true);
    setTest(null);
    try {
      const r = await settingsApi.testAi();
      setTest({ ok: true, text: `${r.provider} · ${r.model} responded: “${r.reply.slice(0, 160)}”` });
    } catch (e) {
      setTest({ ok: false, text: errorMessage(e) });
    } finally {
      setTesting(false);
    }
  };

  return (
    <Page className="flex max-w-3xl flex-col gap-4">
      <Card>
        <CardHeader title="Providers" />
        {providers.loading && !providers.data ? (
          <PageLoader className="min-h-24" />
        ) : (
          <ul className="divide-y divide-line">
            {list.map((p) => (
              <li key={p.id} className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium">{p.label}</span>
                    {p.active && <Badge tone="accent">Active</Badge>}
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-muted">{ENV_HINT[p.id]}</div>
                </div>
                <div className="flex items-center gap-2 sm:w-72">
                  <Input
                    value={value.models[p.id]}
                    onChange={(e) => patch({ models: { ...value.models, [p.id]: e.target.value } })}
                    placeholder="Model name"
                    aria-label={`${p.label} model`}
                    disabled={!editing}
                    className="h-9 font-mono text-xs sm:text-xs"
                    maxLength={120}
                  />
                  <ConfiguredBadge ok={p.credentials_configured} okLabel="Key set" noLabel="No key" />
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <CardHeader title="Chat model" />
        <CardBody className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Active provider">
              {(id) => (
                <Select id={id} value={value.provider} disabled={!editing} onChange={(e) => patch({ provider: e.target.value as typeof value.provider })}>
                  <option value="">None</option>
                  {list.map((p) => (
                    <option key={p.id} value={p.id} disabled={!p.credentials_configured}>
                      {p.label}
                      {p.credentials_configured ? "" : " (not configured)"}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Temperature" hint="Blank uses the model default.">
              {(id) => (
                <Input
                  id={id}
                  type="number"
                  min={0}
                  max={2}
                  step={0.1}
                  value={value.temperature ?? ""}
                  disabled={!editing}
                  onChange={(e) => patch({ temperature: e.target.value === "" ? null : Number(e.target.value) })}
                />
              )}
            </Field>
            <Field label="History sent per request (messages)">
              {(id) => (
                <Input
                  id={id}
                  type="number"
                  min={2}
                  max={100}
                  value={value.max_history_messages}
                  disabled={!editing}
                  onChange={(e) => patch({ max_history_messages: Number(e.target.value) })}
                />
              )}
            </Field>
          </div>
          <Field label="System prompt">
            {(id) => <Textarea id={id} rows={5} value={value.system_prompt} disabled={!editing} onChange={(e) => patch({ system_prompt: e.target.value })} maxLength={10000} />}
          </Field>
          {selected && !value.models[selected.id].trim() && <Notice tone="warning">Enter a model name for {selected.label}.</Notice>}
          {test && <Notice tone={test.ok ? "success" : "danger"}>{test.text}</Notice>}
          <div className="flex flex-wrap justify-end gap-2">
            <Button icon={Zap} loading={testing} disabled={!selected?.configured || editing} onClick={runTest} title={editing ? "Save your changes first" : undefined}>
              Test connection
            </Button>
            {editing ? (
              <>
                <Button variant="ghost" disabled={saving} onClick={cancelEdit}>
                  Cancel
                </Button>
                <Button variant="primary" loading={saving} onClick={() => void onSave()}>
                  Save
                </Button>
              </>
            ) : (
              <Button variant="primary" icon={Pencil} onClick={startEdit}>
                Edit
              </Button>
            )}
          </div>
        </CardBody>
      </Card>
    </Page>
  );
}
