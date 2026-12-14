import { useEffect, useState } from "react";
import { Pencil, Plus, Trash2, Workflow } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmptyState, ErrorState, Notice, PageLoader } from "@/components/ui/Feedback";
import { Field, Input, Select, Textarea, Toggle } from "@/components/ui/Form";
import { IconAction } from "@/components/ui/IconAction";
import { Modal } from "@/components/ui/Modal";
import { Page } from "@/components/ui/Page";
import { Table, td, th } from "@/components/ui/Table";
import { useResource } from "@/hooks/useResource";
import { AiReplyCard } from "@/modules/whatsapp/shared";
import { errorMessage } from "@/services/api";
import { voiceApi } from "@/services/voice";
import { waApi } from "@/services/whatsapp";
import { useAuthStore } from "@/stores/authStore";
import { toast } from "@/stores/toastStore";
import type { VoiceAgent } from "@/types/voice";
import type { WaRule, WaRuleInput } from "@/types/whatsapp";
import { hasPermission } from "@/utils/permissions";

const EMPTY: WaRuleInput = {
  name: "",
  trigger_type: "keyword",
  match_type: "contains",
  keywords: [],
  response_type: "text",
  response_text: "",
  call_agent_id: null,
  is_active: true,
  priority: 100,
};

const RESPONSE: Record<WaRuleInput["response_type"], { label: string; tone: "accent" | "neutral" | "success" }> = {
  text: { label: "Fixed reply", tone: "neutral" },
  ai: { label: "AI reply", tone: "accent" },
  call: { label: "Voice call", tone: "success" },
};

function triggerLabel(r: WaRule) {
  if (r.trigger_type === "any") return "Any message";
  if (r.trigger_type === "first_message") return "First message";
  const how = { contains: "contains", exact: "is", starts_with: "starts with" }[r.match_type];
  return `Message ${how} ${r.keywords.map((k) => `“${k}”`).join(", ")}`;
}

function RuleModal({
  open,
  rule,
  agents,
  onClose,
  onSaved,
}: {
  open: boolean;
  rule: WaRule | null;
  agents: VoiceAgent[] | null;
  onClose: () => void;
  onSaved: (r: WaRule) => void;
}) {
  const [form, setForm] = useState<WaRuleInput>(EMPTY);
  const [keywords, setKeywords] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    const base = rule ? { ...EMPTY, ...rule } : EMPTY;
    setForm(base);
    setKeywords(base.keywords.join(", "));
    setErrors({});
  }, [open, rule]);

  const set = <K extends keyof WaRuleInput>(k: K, v: WaRuleInput[K]) => setForm((f) => ({ ...f, [k]: v }));

  const save = async () => {
    const kw = keywords.split(",").map((k) => k.trim()).filter(Boolean);
    const errs: Record<string, string> = {};
    if (!form.name.trim()) errs.name = "Name is required.";
    if (form.trigger_type === "keyword" && !kw.length) errs.keywords = "Add at least one keyword.";
    if (form.response_type === "text" && !form.response_text.trim()) errs.response = "Reply text is required.";
    if (form.response_type === "call" && !form.call_agent_id) errs.agent = "Choose the agent that calls.";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    try {
      const payload = { ...form, name: form.name.trim(), keywords: kw };
      const saved = rule ? await waApi.updateRule(rule.id, payload) : await waApi.createRule(payload);
      toast.success("Rule saved");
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
      title={rule ? "Edit rule" : "New rule"}
      size="lg"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={busy} onClick={save}>
            Save
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name" required error={errors.name} className="sm:col-span-2">
          {(id) => <Input id={id} value={form.name} onChange={(e) => set("name", e.target.value)} maxLength={120} autoFocus />}
        </Field>
        <Field label="Trigger">
          {(id) => (
            <Select id={id} value={form.trigger_type} onChange={(e) => set("trigger_type", e.target.value as WaRuleInput["trigger_type"])}>
              <option value="keyword">Keyword</option>
              <option value="first_message">First message from contact</option>
              <option value="any">Any message</option>
            </Select>
          )}
        </Field>
        {form.trigger_type === "keyword" ? (
          <Field label="Match">
            {(id) => (
              <Select id={id} value={form.match_type} onChange={(e) => set("match_type", e.target.value as WaRuleInput["match_type"])}>
                <option value="contains">Contains</option>
                <option value="exact">Exact</option>
                <option value="starts_with">Starts with</option>
              </Select>
            )}
          </Field>
        ) : (
          <div className="hidden sm:block" />
        )}
        {form.trigger_type === "keyword" && (
          <Field label="Keywords" required hint="Comma separated, case-insensitive" error={errors.keywords} className="sm:col-span-2">
            {(id) => <Input id={id} value={keywords} onChange={(e) => setKeywords(e.target.value)} />}
          </Field>
        )}
        <Field label="Response">
          {(id) => (
            <Select id={id} value={form.response_type} onChange={(e) => set("response_type", e.target.value as WaRuleInput["response_type"])}>
              <option value="text">Fixed reply</option>
              <option value="ai">AI reply</option>
              <option value="call">Call the customer (voice agent)</option>
            </Select>
          )}
        </Field>
        <Field label="Priority" hint="Lower runs first">
          {(id) => <Input id={id} type="number" min={0} max={10000} value={form.priority} onChange={(e) => set("priority", Number(e.target.value))} />}
        </Field>
        {form.response_type === "call" && (
          <Field
            label="Voice agent"
            required
            error={errors.agent}
            hint="It phones the contact's WhatsApp number through Exotel. At most once per 10 minutes and 3 times a day per contact."
            className="sm:col-span-2"
          >
            {(id) =>
              agents === null ? (
                <Notice>You need Voice Agent access to choose an agent.</Notice>
              ) : (
                <Select id={id} value={form.call_agent_id ?? ""} onChange={(e) => set("call_agent_id", e.target.value ? Number(e.target.value) : null)}>
                  <option value="">Choose an agent</option>
                  {agents.map((a) => (
                    <option key={a.id} value={a.id} disabled={!a.is_active || !a.outbound_enabled}>
                      {a.name}
                      {!a.is_active || !a.outbound_enabled ? " (outgoing calls off)" : ""}
                    </option>
                  ))}
                </Select>
              )
            }
          </Field>
        )}
        <Field
          label={form.response_type === "text" ? "Reply text" : form.response_type === "call" ? "Reply before calling (optional)" : "Extra AI instructions"}
          required={form.response_type === "text"}
          error={errors.response}
          className="sm:col-span-2"
        >
          {(id) => <Textarea id={id} rows={4} value={form.response_text} onChange={(e) => set("response_text", e.target.value)} maxLength={4096} />}
        </Field>
        <div className="sm:col-span-2">
          <Toggle label="Active" checked={form.is_active} onChange={(v) => set("is_active", v)} />
        </div>
      </div>
    </Modal>
  );
}

export default function Automation() {
  const { data, loading, error, reload, setData } = useResource(waApi.rules);
  const canVoice = hasPermission(useAuthStore((s) => s.user), "voice.manage");
  const agents = useResource(() => (canVoice ? voiceApi.agents() : Promise.resolve(null)), [canVoice]);
  const [modal, setModal] = useState<{ open: boolean; rule: WaRule | null }>({ open: false, rule: null });
  const [deleting, setDeleting] = useState<WaRule | null>(null);

  const upsert = (r: WaRule) =>
    setData((l) => {
      const next = l?.some((x) => x.id === r.id) ? l.map((x) => (x.id === r.id ? r : x)) : [...(l ?? []), r];
      return next.sort((a, b) => a.priority - b.priority || a.id - b.id);
    });

  const toggle = async (r: WaRule, is_active: boolean) => {
    try {
      upsert(await waApi.updateRule(r.id, { ...r, is_active }));
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  return (
    <Page className="flex flex-col gap-4">
      <Card>
        <CardHeader
          title="Reply rules"
          actions={
            <Button size="sm" variant="primary" icon={Plus} onClick={() => setModal({ open: true, rule: null })}>
              New rule
            </Button>
          }
        />
        {loading && !data ? (
          <PageLoader className="min-h-32" />
        ) : error && !data ? (
          <ErrorState message={error} onRetry={reload} />
        ) : !data?.length ? (
          <EmptyState icon={Workflow} title="No rules" description="Rules run in priority order on every incoming message. The first match replies." />
        ) : (
          <div className="p-3">
            <Table minWidth={720} className="border-0">
              <thead>
                <tr>
                  <th className={th}>Priority</th>
                  <th className={th}>Name</th>
                  <th className={th}>Trigger</th>
                  <th className={th}>Response</th>
                  <th className={th}>Active</th>
                  <th className={`${th} w-24`} />
                </tr>
              </thead>
              <tbody>
                {data.map((r) => (
                  <tr key={r.id} className="hover:bg-surface/50">
                    <td className={`${td} text-muted`}>{r.priority}</td>
                    <td className={`${td} font-medium`}>{r.name}</td>
                    <td className={`${td} max-w-xs`}>
                      <span className="line-clamp-2">{triggerLabel(r)}</span>
                    </td>
                    <td className={td}>
                      <Badge tone={RESPONSE[r.response_type].tone}>{RESPONSE[r.response_type].label}</Badge>
                      {r.response_type === "call" && r.call_agent_id && (
                        <div className="mt-0.5 text-xs text-muted">{agents.data?.find((a) => a.id === r.call_agent_id)?.name ?? "Agent"}</div>
                      )}
                    </td>
                    <td className={td}>
                      <Toggle size="sm" checked={r.is_active} onChange={(v) => void toggle(r, v)} />
                    </td>
                    <td className={td}>
                      <div className="flex justify-end gap-1">
                        <IconAction icon={Pencil} label="Edit rule" onClick={() => setModal({ open: true, rule: r })} />
                        <IconAction icon={Trash2} label="Delete rule" danger onClick={() => setDeleting(r)} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </div>
        )}
      </Card>

      <AiReplyCard />

      <RuleModal open={modal.open} rule={modal.rule} agents={agents.data ?? null} onClose={() => setModal({ open: false, rule: null })} onSaved={upsert} />
      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title="Delete rule"
        message={<>“{deleting?.name}” will be deleted.</>}
        confirmLabel="Delete"
        onConfirm={async () => {
          if (!deleting) return;
          await waApi.deleteRule(deleting.id);
          setData((l) => l?.filter((x) => x.id !== deleting.id));
        }}
      />
    </Page>
  );
}
