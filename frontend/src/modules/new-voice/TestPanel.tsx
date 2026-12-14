import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { Field, Input, Textarea } from "@/components/ui/Form";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { api, errorMessage } from "@/services/api";
import { JsonEditor } from "./JsonEditor";
import { useBrowserAudio } from "./useBrowserAudio";
import type { Agent, Capabilities, Message, Run } from "./types";

type Scenario = { name: string; prompt: string; expected_contains: string };
type Memory = { id: number; customer_key: string; content: string };
export function TestPanel({ agent, capabilities, dirty }: { agent: Agent | null; capabilities: Capabilities; dirty: boolean }) {
  const [tab, setTab] = useState("Chat");
  const [messages, setMessages] = useState<Message[]>([]);
  const [audioMessages, setAudioMessages] = useState<Message[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<unknown>(null);
  const [variables, setVariables] = useState<Record<string, string>>({});
  const [mocks, setMocks] = useState<Record<string, object>>({});
  const [valid, setValid] = useState({ variables: true, mocks: true, scenarios: true });
  const [scenarios, setScenarios] = useState<Scenario[]>([{ name: "Greeting", prompt: "Hello, how can you help me?", expected_contains: "help" }]);
  const [runs, setRuns] = useState<Run[]>([]);
  const [memories, setMemories] = useState<Memory[]>([]);
  const [customer, setCustomer] = useState("");
  const [memory, setMemory] = useState("");
  const [approve, setApprove] = useState(false);
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const base = `/new-voice/agents/${agent?.id}`;
  const audio = useBrowserAudio(m => setAudioMessages(list => [...list, m]), setError, () => { setHistoryLoaded(false); });
  const disabled = !agent || dirty || busy || !Object.values(valid).every(Boolean) || audio.status !== "idle";
  const transcript = tab === "Audio" ? audioMessages : messages;

  useEffect(() => {
    if (!agent || (tab !== "History" && tab !== "Memory")) return;
    let active = true;
    Promise.all([api.get<Run[]>(`${base}/history`), api.get<Memory[]>(`${base}/memories`)]).then(([h, m]) => {
      if (active) { setRuns(h.data); setMemories(m.data); setHistoryLoaded(true); }
    }).catch(e => { if (active) setError(errorMessage(e)); });
    return () => { active = false; };
  }, [agent?.id, tab, historyLoaded]);

  async function action(fn: () => Promise<void>) {
    setError(""); setBusy(true);
    try { await fn(); setHistoryLoaded(false); } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  }
  async function send() {
    if (!text.trim() || disabled) return;
    const next: Message[] = [...messages, { role: "user", content: text }];
    await action(async () => {
      const r = await api.post(`${base}/chat`, { messages: next, variables, mocks, customer_key: customer });
      setMessages([...next, { role: "assistant", content: r.data.reply }]); setText("");
      setResult({ provider: r.data.provider, sources: r.data.sources, tools: r.data.tools, sandbox: r.data.sandbox });
    });
  }
  function updateValid(key: keyof typeof valid, value: boolean) { setValid(v => ({ ...v, [key]: value })); }
  return <div className="min-w-0 space-y-3 xl:sticky xl:top-4">
    <Card><CardHeader title="Agent testing" actions={<span className="rounded-md bg-surface px-2 py-1 text-xs text-muted">Sandbox</span>} />
      <CardBody className="space-y-4">
        <div className="flex flex-wrap gap-1" role="tablist" aria-label="Agent testing modes">{["Chat", "Audio", "Simulation", "Variables & mocks", "History", "Memory"].map(t => <Button key={t} size="sm" role="tab" aria-selected={tab === t} variant={tab === t ? "primary" : "ghost"} onClick={() => { setTab(t); setResult(null); }}>{t}</Button>)}</div>
        {(!agent || dirty) && <p className="text-xs text-muted">Save this agent and its changes before testing.</p>}
        <p className="text-xs text-muted">Tests may incur AI provider charges. Customer records, phone calls and WhatsApp messages are never changed.</p>
        {error && <p role="alert" className="rounded-md bg-danger-soft p-3 text-sm text-danger">{error}</p>}
        {tab === "Chat" && <>
          <Field label="Customer test key" hint="Optional key for approved memory retrieval.">{id => <Input id={id} value={customer} onChange={e => setCustomer(e.target.value)} />}</Field>
          <div role="log" aria-label="Chat transcript" aria-live="polite" className="max-h-80 min-h-32 space-y-3 overflow-auto rounded-md border border-line bg-surface p-3">
            {!messages.length && <p className="text-sm text-muted">Send a message to test instructions, knowledge and functions.</p>}
            {messages.map((m, i) => <div key={i}><p className="text-xs font-semibold text-muted">{m.role === "user" ? "You" : "Agent"}</p><p className="whitespace-pre-wrap break-words text-sm text-ink">{m.content}</p></div>)}
          </div>
          <form onSubmit={e => { e.preventDefault(); void send(); }} className="space-y-2"><Textarea aria-label="Test message" value={text} maxLength={12000} disabled={busy} onChange={e => setText(e.target.value)} /><div className="flex flex-wrap gap-2"><Button type="submit" variant="primary" disabled={disabled || !text.trim() || messages.length >= 48} loading={busy}>Send message</Button><Button disabled={busy} onClick={() => { setMessages([]); setResult(null); }}>Reset conversation</Button></div></form>
        </>}
        {tab === "Audio" && <>
          <p className="text-sm text-muted">{capabilities.audio ? "Browser microphone → Gemini Live. No Exotel call is placed." : "Unavailable: configure GEMINI_API_KEY and GEMINI_LIVE_MODELS on the server."}</p>
          <div className="rounded-md border border-line bg-surface p-4 text-center">
            <p className="text-xl font-semibold tabular-nums text-ink">{Math.floor(audio.seconds / 60)}:{String(audio.seconds % 60).padStart(2, "0")}</p>
            <p role="status" className="text-xs text-muted">{audio.status}{audio.model ? ` · ${audio.model}` : ""}</p>
            <div className="my-3 flex h-12 items-center justify-center gap-1" aria-label="Microphone amplitude" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(audio.level * 100)}>
              {Array.from({ length: 25 }, (_, i) => <span key={i} className="w-1 rounded-full bg-accent transition-all" style={{ height: `${Math.max(3, audio.level * 48 * (1 - Math.abs(i - 12) / 25))}px` }} />)}
            </div>
            <p className="text-xs text-muted">Estimated usage: {agent?.config.calls.estimated_cost_per_minute == null ? "Set a per-minute rate to estimate cost" : `${agent.config.calls.currency} ${(audio.seconds / 60 * agent.config.calls.estimated_cost_per_minute).toFixed(4)}`}</p>
          </div>
          <div className="flex flex-wrap gap-2"><Button variant="primary" disabled={disabled || !capabilities.audio} onClick={() => { setAudioMessages([]); setError(""); void audio.start(agent!.id); }}>Start call</Button><Button disabled={audio.status === "idle"} onClick={() => { audio.stop(); setHistoryLoaded(false); }}>End call</Button><Button disabled={audio.status !== "connected"} onClick={audio.toggleMute}>{audio.muted ? "Unmute" : "Mute"}</Button></div>
          <div role="log" aria-label="Live audio transcript" aria-live="polite" className="max-h-64 overflow-auto rounded-md border border-line p-3">{audioMessages.length ? audioMessages.map((m, i) => <p key={i} className="text-sm text-ink"><span className="font-semibold">{m.role === "user" ? "You" : "Agent"}: </span>{m.content}</p>) : <p className="text-sm text-muted">Live transcription appears here when enabled.</p>}</div>
        </>}
        {(tab === "Chat" || tab === "Audio") && <Button disabled={disabled || !transcript.length || !agent?.config.extraction.enabled} onClick={() => void action(async () => {
          const r = await api.post(`${base}/extract`, { messages: transcript.slice(-50), variables: {}, mocks: {} }); setResult(r.data);
          setMemory(typeof r.data.summary === "string" ? r.data.summary : JSON.stringify(r.data, null, 2));
        })}>Extract structured JSON</Button>}
        {tab === "Simulation" && <>
          <p className="text-xs text-muted">Each scenario makes a real model request. Pass/fail uses a case-insensitive text match against expected_contains. Up to 10 independent scenarios per run.</p>
          <JsonEditor label="Test scenarios" value={scenarios} onValidity={v => updateValid("scenarios", v)} onChange={v => { if (Array.isArray(v)) setScenarios(v as Scenario[]); else updateValid("scenarios", false); }} />
          <Button variant="primary" disabled={disabled} loading={busy} onClick={() => void action(async () => { const r = await api.post(`${base}/simulate`, { scenarios, variables, mocks }, { timeout: 600000 }); setResult(r.data); })}>Run scenarios</Button>
          <div className="flex flex-wrap gap-2"><Button disabled={disabled} onClick={() => void action(async () => { await api.put(`${base}/test-suite`, { scenarios, variables, mocks }); setResult({ saved: true, message: "Scenarios, variables and mocks saved." }); })}>Save test suite</Button><Button disabled={!agent || busy} onClick={() => void action(async () => { const r = await api.get(`${base}/test-suite`); if (!r.data) throw new Error("No saved test suite for this agent."); setScenarios(r.data.scenarios); setVariables(r.data.variables); setMocks(r.data.mocks); setValid({ variables: true, mocks: true, scenarios: true }); })}>Load saved suite</Button></div>
        </>}
        {tab === "Variables & mocks" && <>
          <p className="text-xs text-muted">Use dummy customer information only. Variables are string values. Mocks map configured function names to JSON result objects; execution logs explicitly identify mocked results.</p>
          <JsonEditor label="Variables" value={variables} onValidity={v => updateValid("variables", v)} onChange={v => { if (v && typeof v === "object" && !Array.isArray(v) && Object.values(v).every(x => typeof x === "string")) setVariables(v as Record<string, string>); else updateValid("variables", false); }} />
          <JsonEditor label="Mock function responses" value={mocks} onValidity={v => updateValid("mocks", v)} onChange={v => { if (v && typeof v === "object" && !Array.isArray(v)) setMocks(v as Record<string, object>); else updateValid("mocks", false); }} />
          <Button onClick={() => { setVariables({}); setMocks({}); setValid(v => ({ ...v, variables: true, mocks: true })); }}>Clear test data</Button>
        </>}
        {tab === "History" && <>
          <Button disabled={busy || !agent} onClick={() => setHistoryLoaded(false)}>Refresh history</Button>
          <p className="text-xs text-muted">Latest 100 test and audit events.</p>
          <div className="max-h-[600px] space-y-2 overflow-auto">{runs.map(run => <details key={run.id} className="rounded-md border border-line p-3"><summary className="cursor-pointer text-sm text-ink">{run.kind} <span className="text-xs text-muted">{new Date(run.created_at).toLocaleString()}</span></summary><pre className="mt-2 overflow-auto whitespace-pre-wrap break-words text-xs text-muted">{JSON.stringify(run.data, null, 2)}</pre></details>)}{historyLoaded && !runs.length && <p className="text-sm text-muted">No test history yet.</p>}</div>
        </>}
        {tab === "Memory" && <>
          <p className="text-xs text-muted">Review extracted summaries or enter approved customer preferences. Use a pseudonymous customer key; saving replaces memory for that key.</p>
          <Field label="Customer key">{id => <Input id={id} value={customer} maxLength={120} onChange={e => setCustomer(e.target.value)} />}</Field>
          <Field label="Approved memory content">{id => <Textarea id={id} value={memory} maxLength={5000} onChange={e => setMemory(e.target.value)} />}</Field>
          <Button disabled={disabled || !customer.trim() || !memory.trim() || !agent?.config.knowledge.memory_enabled} onClick={() => setApprove(true)}>Review & save memory</Button>
          {!agent?.config.knowledge.memory_enabled && <p className="text-xs text-muted">Enable and save customer memory in agent configuration first.</p>}
          {memories.map(m => <div key={m.id} className="space-y-2 rounded-md border border-line p-3"><p className="text-sm font-semibold text-ink">{m.customer_key}</p><p className="whitespace-pre-wrap text-sm text-muted">{m.content}</p><div className="flex gap-2"><Button size="sm" onClick={() => { setCustomer(m.customer_key); setMemory(m.content); }}>Edit</Button><Button size="sm" disabled={busy} onClick={() => void action(async () => { await api.delete(`${base}/memories/${m.id}`); setMemories(ms => ms.filter(x => x.id !== m.id)); })}>Delete</Button></div></div>)}
        </>}
        {result !== null && <div><p className="mb-2 text-xs font-semibold text-muted">Execution result</p><pre className="max-h-80 overflow-auto whitespace-pre-wrap break-words rounded-md border border-line bg-surface p-3 text-xs text-ink">{JSON.stringify(result, null, 2)}</pre></div>}
      </CardBody>
    </Card>
    <details className="rounded-lg border border-line bg-white p-4"><summary className="cursor-pointer text-sm font-medium text-ink">Integration availability & limitations</summary><ul className="mt-3 list-disc space-y-2 pl-4 text-xs text-muted">{capabilities.limitations.map(l => <li key={l}>{l}</li>)}</ul></details>
    <ConfirmDialog open={approve} onClose={() => setApprove(false)} danger={false} title="Approve customer memory" message={<div><p>Save this content for customer key “{customer}”? Existing memory for this key will be replaced.</p><p className="mt-3 whitespace-pre-wrap">{memory}</p></div>} confirmLabel="Approve & save" onConfirm={async () => { await api.post(`${base}/memories`, { customer_key: customer, content: memory, approved: true }); setHistoryLoaded(false); setMemory(""); }} />
  </div>;
}
