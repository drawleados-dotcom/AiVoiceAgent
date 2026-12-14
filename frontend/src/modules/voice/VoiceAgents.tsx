import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { AudioLines, Pencil, Plus, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmptyState, ErrorState, PageLoader } from "@/components/ui/Feedback";
import { Field, Input, Select, Textarea, Toggle } from "@/components/ui/Form";
import { IconAction } from "@/components/ui/IconAction";
import { Modal } from "@/components/ui/Modal";
import { Page, Toolbar } from "@/components/ui/Page";
import { Table, td, th } from "@/components/ui/Table";
import { useResource } from "@/hooks/useResource";
import { languageLabel } from "@/modules/voice/shared";
import { errorMessage } from "@/services/api";
import { voiceApi } from "@/services/voice";
import { toast } from "@/stores/toastStore";
import type { VoiceAgent, VoiceAgentInput } from "@/types/voice";
import { LANGUAGES, VOICES } from "@/utils/constants";

const EMPTY: VoiceAgentInput = {
  name: "",
  instructions: "",
  greeting: "",
  language: "en",
  voice: "female",
  voice_id: null,
  is_active: false,
  inbound_enabled: false,
  inbound_number: null,
  outbound_enabled: false,
  outbound_caller_id: null,
};

function AgentModal({
  agent,
  open,
  onClose,
  onSaved,
}: {
  agent: VoiceAgent | null;
  open: boolean;
  onClose: () => void;
  onSaved: (a: VoiceAgent) => void;
}) {
  const [form, setForm] = useState<VoiceAgentInput>(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setForm(agent ? { ...EMPTY, ...agent } : EMPTY);
      setError(null);
    }
  }, [open, agent]);

  const set = <K extends keyof VoiceAgentInput>(k: K, v: VoiceAgentInput[K]) => setForm((f) => ({ ...f, [k]: v }));

  const save = async () => {
    if (!form.name.trim()) {
      setError("Name is required.");
      return;
    }
    setBusy(true);
    try {
      const payload = {
        ...form,
        name: form.name.trim(),
        voice_id: form.voice_id?.trim() || null,
        inbound_number: form.inbound_number?.trim() || null,
        outbound_caller_id: form.outbound_caller_id?.trim() || null,
      };
      const saved = agent ? await voiceApi.updateAgent(agent.id, payload) : await voiceApi.createAgent(payload);
      toast.success(agent ? "Agent updated" : "Agent created");
      onSaved(saved);
      onClose();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={agent ? "Edit agent" : "New agent"}
      size="lg"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={busy} onClick={save}>
            {agent ? "Save" : "Create"}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name" required error={error} className="sm:col-span-2">
          {(id) => <Input id={id} value={form.name} onChange={(e) => set("name", e.target.value)} maxLength={120} autoFocus />}
        </Field>
        <Field label="Language">
          {(id) => (
            <Select id={id} value={form.language} onChange={(e) => set("language", e.target.value as VoiceAgentInput["language"])}>
              {LANGUAGES.map((l) => (
                <option key={l.value} value={l.value}>
                  {l.label}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Voice">
          {(id) => (
            <Select id={id} value={form.voice} onChange={(e) => set("voice", e.target.value)}>
              {VOICES.map((v) => (
                <option key={v.value} value={v.value}>
                  {v.label}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Gemini voice name" hint="Optional, e.g. Kore, Puck, Charon, Aoede. Overrides the voice above." className="sm:col-span-2">
          {(id) => <Input id={id} value={form.voice_id ?? ""} onChange={(e) => set("voice_id", e.target.value)} maxLength={120} />}
        </Field>
        <Field label="Greeting" hint="The first thing the agent says when a call connects." className="sm:col-span-2">
          {(id) => <Input id={id} value={form.greeting} onChange={(e) => set("greeting", e.target.value)} maxLength={2000} />}
        </Field>
        <Field label="Instructions" hint="Who the agent is, what the business does, prices, hours, what to collect and when to end the call." className="sm:col-span-2">
          {(id) => (
            <Textarea id={id} rows={6} value={form.instructions} onChange={(e) => set("instructions", e.target.value)} maxLength={20000} />
          )}
        </Field>
      </div>

      <div className="mt-5 grid gap-4 border-t border-line pt-4 sm:grid-cols-2">
        <div className="flex flex-col gap-2">
          <Toggle label="Incoming calls" checked={form.inbound_enabled} onChange={(v) => set("inbound_enabled", v)} />
          {form.inbound_enabled && (
            <>
              <Input
                placeholder="ExoPhone it answers"
                aria-label="Incoming number"
                value={form.inbound_number ?? ""}
                onChange={(e) => set("inbound_number", e.target.value)}
                inputMode="tel"
              />
              <p className="text-xs text-muted">Blank: answers calls to any ExoPhone that no other agent has.</p>
            </>
          )}
        </div>
        <div className="flex flex-col gap-2">
          <Toggle label="Outgoing calls" checked={form.outbound_enabled} onChange={(v) => set("outbound_enabled", v)} />
          {form.outbound_enabled && (
            <>
              <Input
                placeholder="Caller ID (ExoPhone)"
                aria-label="Caller ID"
                value={form.outbound_caller_id ?? ""}
                onChange={(e) => set("outbound_caller_id", e.target.value)}
                inputMode="tel"
              />
              <p className="text-xs text-muted">Blank: the ExoPhone from Voice Settings.</p>
            </>
          )}
        </div>
        <div className="sm:col-span-2">
          <Toggle label="Active" checked={form.is_active} onChange={(v) => set("is_active", v)} />
        </div>
      </div>
    </Modal>
  );
}

export default function VoiceAgents() {
  const [params, setParams] = useSearchParams();
  const { data: agents, loading, error, reload, setData } = useResource(voiceApi.agents);
  const [editing, setEditing] = useState<VoiceAgent | null>(null);
  const [modalOpen, setModalOpen] = useState(params.get("new") === "1");
  const [deleting, setDeleting] = useState<VoiceAgent | null>(null);

  const openNew = () => {
    setEditing(null);
    setModalOpen(true);
  };

  const closeModal = () => {
    setModalOpen(false);
    if (params.get("new")) setParams({}, { replace: true });
  };

  const upsert = (a: VoiceAgent) => setData((list) => (list?.some((x) => x.id === a.id) ? list.map((x) => (x.id === a.id ? a : x)) : [a, ...(list ?? [])]));

  const toggleActive = async (a: VoiceAgent, is_active: boolean) => {
    try {
      upsert(await voiceApi.updateAgent(a.id, { ...a, is_active }));
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  if (loading && !agents) return <PageLoader />;
  if (error && !agents) return <ErrorState message={error} onRetry={reload} />;

  return (
    <Page>
      <Toolbar
        actions={
          <Button variant="primary" icon={Plus} onClick={openNew}>
            New agent
          </Button>
        }
      />
      {!agents?.length ? (
        <EmptyState icon={AudioLines} title="No voice agents" description="Create an agent to define its voice, language and call behaviour." />
      ) : (
        <Table minWidth={760}>
          <thead>
            <tr>
              <th className={th}>Name</th>
              <th className={th}>Language</th>
              <th className={th}>Voice</th>
              <th className={th}>Incoming</th>
              <th className={th}>Outgoing</th>
              <th className={th}>Active</th>
              <th className={`${th} w-24`} />
            </tr>
          </thead>
          <tbody>
            {agents.map((a) => (
              <tr key={a.id} className="hover:bg-surface/50">
                <td className={td}>
                  <div className="font-medium">{a.name}</div>
                  {a.greeting && <div className="max-w-xs truncate text-xs text-muted">{a.greeting}</div>}
                </td>
                <td className={td}>{languageLabel(a.language)}</td>
                <td className={`${td} capitalize`}>{a.voice}</td>
                <td className={td}>{a.inbound_enabled ? <Badge tone="accent">{a.inbound_number || "On"}</Badge> : <span className="text-muted">Off</span>}</td>
                <td className={td}>{a.outbound_enabled ? <Badge tone="accent">{a.outbound_caller_id || "On"}</Badge> : <span className="text-muted">Off</span>}</td>
                <td className={td}>
                  <Toggle size="sm" checked={a.is_active} onChange={(v) => void toggleActive(a, v)} label={undefined} />
                </td>
                <td className={td}>
                  <div className="flex justify-end gap-1">
                    <IconAction
                      icon={Pencil}
                      label="Edit agent"
                      onClick={() => {
                        setEditing(a);
                        setModalOpen(true);
                      }}
                    />
                    <IconAction icon={Trash2} label="Delete agent" danger onClick={() => setDeleting(a)} />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}

      <AgentModal agent={editing} open={modalOpen} onClose={closeModal} onSaved={upsert} />
      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title="Delete agent"
        message={<>“{deleting?.name}” will be deleted. Call records are kept.</>}
        confirmLabel="Delete"
        onConfirm={async () => {
          if (!deleting) return;
          await voiceApi.deleteAgent(deleting.id);
          setData((list) => list?.filter((x) => x.id !== deleting.id));
          toast.success("Agent deleted");
        }}
      />
    </Page>
  );
}
