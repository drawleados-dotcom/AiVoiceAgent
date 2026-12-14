import { useEffect, useState, type ReactNode } from "react";
import { AudioLines, Plus, Save, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Field, Input, Select, Textarea, Toggle } from "@/components/ui/Form";
import { Page, Toolbar } from "@/components/ui/Page";
import { api, errorMessage } from "@/services/api";
import { JsonEditor } from "./JsonEditor";
import { TestPanel } from "./TestPanel";
import type { Agent, AgentConfig, Capabilities } from "./types";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <details className="rounded-lg border border-line bg-white"><summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-ink">{title}</summary><div className="space-y-4 border-t border-line p-4">{children}</div></details>;
}
function TextField({ label, value, onChange, multiline = false, hint }: { label: string; value: string; onChange: (s: string) => void; multiline?: boolean; hint?: string }) {
  return <Field label={label} hint={hint}>{id => multiline ? <Textarea id={id} value={value} onChange={e => onChange(e.target.value)} /> : <Input id={id} value={value} onChange={e => onChange(e.target.value)} />}</Field>;
}

export default function AgentBuilder() {
  const [caps, setCaps] = useState<Capabilities | null>(null);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [selected, setSelected] = useState<Agent | null>(null);
  const [draft, setDraft] = useState<AgentConfig | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [switchTo, setSwitchTo] = useState<Agent | "new" | null>(null);
  const [validFunctions, setValidFunctions] = useState(true);
  const [documents, setDocuments] = useState<{ id: number; name: string; characters: number }[]>([]);
  const dirty = !!draft && (!selected || JSON.stringify(draft) !== JSON.stringify(selected.config));

  async function load() {
    setError("");
    try {
      const [capResponse, agentResponse] = await Promise.all([api.get<Capabilities>("/new-voice/capabilities"), api.get<Agent[]>("/new-voice/agents")]);
      setCaps(capResponse.data); setAgents(agentResponse.data);
      setSelected(agentResponse.data[0] ?? null); setDraft(agentResponse.data[0]?.config ?? capResponse.data.defaults);
    } catch (e) { setError(errorMessage(e)); }
  }
  useEffect(() => { void load(); }, []);
  useEffect(() => {
    if (!dirty) return;
    const prevent = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", prevent);
    return () => window.removeEventListener("beforeunload", prevent);
  }, [dirty]);
  useEffect(() => {
    setDocuments([]);
    if (!selected) return;
    let current = true;
    api.get(`/new-voice/agents/${selected.id}/documents`).then(r => { if (current) setDocuments(r.data); }).catch(e => { if (current) setError(errorMessage(e)); });
    return () => { current = false; };
  }, [selected?.id]);

  function choose(agent: Agent | "new") {
    setSelected(agent === "new" ? null : agent); setDraft(agent === "new" ? structuredClone(caps!.defaults) : agent.config);
    setValidFunctions(true); setError(""); setNotice("");
  }
  function requestChoose(agent: Agent | "new") { if (dirty) setSwitchTo(agent); else choose(agent); }
  function patch<K extends keyof AgentConfig>(key: K, value: AgentConfig[K]) { setDraft(d => d ? { ...d, [key]: value } : d); setNotice(""); }
  async function save() {
    if (!draft || !validFunctions) return;
    setBusy(true); setError("");
    try {
      const response = selected ? await api.put<Agent>(`/new-voice/agents/${selected.id}`, draft) : await api.post<Agent>("/new-voice/agents", draft);
      setSelected(response.data); setDraft(response.data.config);
      setAgents(list => [response.data, ...list.filter(a => a.id !== response.data.id)]); setNotice("Agent saved.");
    } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  }
  async function upload(file: File) {
    if (!selected) return;
    setBusy(true); setError("");
    try { const form = new FormData(); form.append("file", file); const r = await api.post(`/new-voice/agents/${selected.id}/documents`, form, { headers: { "Content-Type": "multipart/form-data" } }); setDocuments(d => [...d, r.data]); }
    catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  }

  if (!caps || !draft) return <Page><p role="status">{error || "Loading agent builder…"}</p>{error && <Button onClick={() => void load()}>Retry</Button>}</Page>;
  const c = draft;
  return <Page wide>
    <Toolbar actions={<><Button icon={Plus} disabled={busy} onClick={() => requestChoose("new")}>New agent</Button><Button icon={Save} variant="primary" loading={busy} disabled={!dirty || !validFunctions} onClick={() => void save()}>Save agent</Button>{selected && <Button icon={Trash2} variant="danger-ghost" disabled={busy} onClick={() => setDeleting(true)}>Delete</Button>}</>}>
      <div className="flex items-center gap-2"><AudioLines className="h-5 w-5 text-accent" /><h1 className="font-semibold text-ink">New Voice Agent</h1></div>
      <Select aria-label="Choose agent" value={selected?.id ?? "new"} disabled={busy} onChange={e => { const a = agents.find(a => a.id === Number(e.target.value)); requestChoose(a ?? "new"); }}><option value="new">Unsaved agent</option>{agents.map(a => <option key={a.id} value={a.id}>{a.config.name}</option>)}</Select>
    </Toolbar>
    {error && <p role="alert" className="mb-4 rounded-md bg-danger-soft p-3 text-sm text-danger">{error}</p>}
    {notice && <p role="status" className="mb-3 text-sm text-success">{notice}</p>}
    <p className="mb-4 text-sm text-muted">Independent agent builder. Tests use saved configuration and cannot place customer calls, send messages or modify production records.</p>
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.15fr)_minmax(360px,0.85fr)]">
      <div className="min-w-0 space-y-3">
        <Card><CardHeader title="Agent configuration" actions={dirty ? <span className="text-xs text-muted">Unsaved changes</span> : undefined} /><CardBody className="space-y-4">
          <TextField label="Agent name" value={c.name} onChange={v => patch("name", v)} />
          <TextField label="Description" value={c.description} onChange={v => patch("description", v)} multiline />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="AI provider">{id => <Select id={id} value={c.provider} onChange={e => patch("provider", e.target.value)}>{caps.providers.map(p => <option key={p.id} value={p.id}>{p.label}{p.configured ? "" : " — unconfigured"}</option>)}</Select>}</Field>
            <TextField label="Chat model" value={c.model} onChange={v => patch("model", v)} hint={`Leave blank for server default: ${caps.providers.find(p => p.id === c.provider)?.model || "not configured"}`} />
          </div>
          <TextField label="System instructions" value={c.instructions} onChange={v => patch("instructions", v)} multiline />
          <TextField label="Agent greeting" value={c.greeting} onChange={v => patch("greeting", v)} multiline />
          <div className="grid gap-4 sm:grid-cols-2"><Field label="Language">{id => <Select id={id} value={c.language} onChange={e => patch("language", e.target.value)}><option value="en">English</option><option value="ta">Tamil</option><option value="auto">Automatic (provider supported)</option></Select>}</Field>
            <TextField label="Gemini voice" value={c.voice} onChange={v => patch("voice", v)} hint="Provider voice name, for example Kore, Charon or Puck." /></div>
          <Toggle label="Active" description="Readiness flag only. Phone call dispatch is unavailable; draft agents can be tested." checked={c.active} onChange={v => patch("active", v)} />
        </CardBody></Card>
        <Section title="1. Functions">
          <p className="text-xs text-muted">Enabled functions can be selected by the chat model. system_status reads cached OS status with os.manage permission. Customer and appointment operations require mocks. Production writes are blocked.</p>
          <Button onClick={() => patch("functions", [...c.functions, { name: `function_${c.functions.length + 1}`, description: "Describe when to use this function", operation: "system_status", parameters: {}, enabled: true, require_approval: true }])}>Add function</Button>
          <JsonEditor label="Function definitions" value={c.functions} onValidity={setValidFunctions} onChange={v => { if (Array.isArray(v) && v.every(f => f && typeof f === "object")) patch("functions", v as AgentConfig["functions"]); else setValidFunctions(false); }} />
          <p className="text-xs text-muted">Operations: system_status, customer_lookup, appointment_lookup, customer_update, appointment_create. Parameters map names to descriptions. Execution results appear in the testing panel and audit history.</p>
        </Section>
        <Section title="2. Knowledge base & memory">
          <TextField label="Business information" value={c.knowledge.business_information} onChange={v => patch("knowledge", { ...c.knowledge, business_information: v })} multiline />
          <TextField label="Knowledge instructions" value={c.knowledge.instructions} onChange={v => patch("knowledge", { ...c.knowledge, instructions: v })} multiline />
          <Toggle label="Enable customer memory" checked={c.knowledge.memory_enabled} onChange={v => patch("knowledge", { ...c.knowledge, memory_enabled: v })} />
          <Field label="Upload knowledge document" hint="UTF-8 TXT, Markdown or JSON; 200 KB each, up to 50 documents. Save the agent first.">{id => <Input id={id} type="file" accept=".txt,.md,.json" disabled={!selected || busy} onChange={e => { const file = e.target.files?.[0]; if (file) void upload(file); e.target.value = ""; }} />}</Field>
          {documents.map(d => <div key={d.id} className="flex items-center justify-between gap-2 text-sm"><span className="break-all">{d.name} <span className="text-muted">({d.characters} characters)</span></span><Button size="sm" disabled={busy} onClick={async () => { try { await api.delete(`/new-voice/agents/${selected!.id}/documents/${d.id}`); setDocuments(ds => ds.filter(x => x.id !== d.id)); } catch (e) { setError(errorMessage(e)); } }}>Remove</Button></div>)}
        </Section>
        <Section title="3. Speech settings">
          <p className="text-xs text-muted">Browser audio uses Gemini Live. Server model fallback order: {caps.live_models.join(", ") || "unconfigured"}. Exact speaking speed is unsupported. Interruption detection is handled automatically by Gemini.</p>
          <TextField label="Voice tone" value={c.speech.tone} onChange={v => patch("speech", { ...c.speech, tone: v })} />
          <TextField label="Response behaviour" value={c.speech.response_behaviour} onChange={v => patch("speech", { ...c.speech, response_behaviour: v })} multiline />
        </Section>
        <Section title="4. Realtime transcription">
          <Toggle label="Input transcription" checked={c.transcription.input} onChange={v => patch("transcription", { ...c.transcription, input: v })} />
          <Toggle label="Output transcription" checked={c.transcription.output} onChange={v => patch("transcription", { ...c.transcription, output: v })} />
          <p className="text-xs text-muted">Uses the agent language. Live transcripts appear in the audio panel and are saved in test history.</p>
        </Section>
        <Section title="5. Call settings">
          <div className="grid gap-4 sm:grid-cols-2">{([['max_duration_seconds', 'Maximum duration (seconds)', 30, 3600], ['silence_timeout_seconds', 'Silence timeout (seconds)', 10, 300]] as const).map(([key, label, min, max]) => <Field key={key} label={label}>{id => <Input id={id} type="number" min={min} max={max} value={c.calls[key]} onChange={e => patch("calls", { ...c.calls, [key]: Number(e.target.value) })} />}</Field>)}</div>
          <Field label="Estimated cost per minute" hint="Optional provider rate; an estimate, not metered billing.">{id => <Input id={id} type="number" min="0" step="0.001" value={c.calls.estimated_cost_per_minute ?? ""} onChange={e => patch("calls", { ...c.calls, estimated_cost_per_minute: e.target.value === "" ? null : Number(e.target.value) })} />}</Field>
          <TextField label="Currency code" value={c.calls.currency} onChange={v => patch("calls", { ...c.calls, currency: v })} />
          <p className="text-xs text-muted">Incoming/outgoing Exotel calls, caller ID, call recording and consent workflows are not implemented in this module. Browser tests do not record audio.</p>
        </Section>
        <Section title="6. Security & fallback">
          <Toggle label="Redact email addresses and phone numbers in stored test logs" description="Basic pattern redaction; not a complete sensitive-data classifier." checked={c.security.redact_sensitive_data} onChange={v => patch("security", { ...c.security, redact_sensitive_data: v })} />
          <Field label="Chat fallback provider">{id => <Select id={id} value={c.security.fallback_provider} onChange={e => patch("security", { ...c.security, fallback_provider: e.target.value })}><option value="">No fallback</option>{caps.providers.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}</Select>}</Field>
          <p className="text-xs text-muted">Owner-only agents; voice.manage permission required. Server-held credentials, authenticated audio, fixed tool allowlist and production-write blocking. Prompt instructions reduce injection risk; tool permissions enforce the security boundary. Human handover is unavailable.</p>
        </Section>
        <Section title="7. Post call extraction">
          <Toggle label="Enable structured extraction" checked={c.extraction.enabled} onChange={v => patch("extraction", { ...c.extraction, enabled: v })} />
          <TextField label="Extraction fields (comma separated)" value={c.extraction.fields.join(", ")} onChange={v => patch("extraction", { ...c.extraction, fields: v.split(",").map(s => s.trim()) })} multiline />
          <p className="text-xs text-muted">Run extraction on the current chat or completed audio transcript. Unknown facts are returned as null. Results are stored in history.</p>
        </Section>
        <Section title="8. Post call memory">
          <Field label="Retention period (days)">{id => <Input id={id} type="number" min="1" max="365" value={c.memory.retention_days} onChange={e => patch("memory", { ...c.memory, retention_days: Number(e.target.value) })} />}</Field>
          <p className="text-xs text-muted">Use the testing panel to review and explicitly approve a summary or preferences. Saving for an existing customer key replaces its memory. Expired memory is purged when accessed. Automatic memory saving is disabled.</p>
        </Section>
        <Section title="9. Webhooks"><p className="text-sm text-muted">Not implemented. Call started/ended, transcript and extraction delivery, signed authentication, retries and delivery logs require a dedicated dispatcher. No webhook URLs are accepted or invoked.</p></Section>
        <Section title="10. MCP servers"><p className="text-sm text-muted">Not implemented. Server authentication, approved tool discovery, connection tests and execution permissions must be added before MCP tools can be enabled. No arbitrary external endpoints are executed.</p></Section>
      </div>
      <TestPanel key={selected?.id ?? "new"} agent={selected} capabilities={caps} dirty={dirty} />
    </div>
    <ConfirmDialog open={deleting} onClose={() => setDeleting(false)} title="Delete this new voice agent?" message="This deletes its documents, test history and approved memories. Existing Voice Agent records are unaffected." onConfirm={async () => { await api.delete(`/new-voice/agents/${selected!.id}`); setAgents(a => a.filter(x => x.id !== selected!.id)); choose("new"); }} confirmLabel="Delete agent" />
    <ConfirmDialog open={!!switchTo} onClose={() => setSwitchTo(null)} title="Discard unsaved changes?" message="Save the current configuration before switching if you want to keep it." onConfirm={() => { if (switchTo) choose(switchTo); }} confirmLabel="Discard changes" />
  </Page>;
}
