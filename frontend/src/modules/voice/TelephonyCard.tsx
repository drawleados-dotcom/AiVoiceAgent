import { useEffect, useState } from "react";
import { Check, Copy, PlugZap, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EditActions, EditLock } from "@/components/ui/EditLock";
import { ErrorState, Notice, PageLoader } from "@/components/ui/Feedback";
import { Field, Input, Select } from "@/components/ui/Form";
import { useEditMode } from "@/hooks/useEditMode";
import { useResource } from "@/hooks/useResource";
import { ApiError, errorMessage } from "@/services/api";
import { voiceApi } from "@/services/voice";
import { toast } from "@/stores/toastStore";
import type { ExotelHost, TelephonySettings, TelephonySettingsInput } from "@/types/voice";
import { copyText } from "@/utils/clipboard";

interface Form {
  account_sid: string;
  api_key: string;
  api_token: string;
  api_host: ExotelHost;
  caller_id: string;
  app_id: string;
}

const toForm = (v: TelephonySettings): Form => ({
  account_sid: v.account_sid,
  api_key: v.api_key,
  api_token: "",
  api_host: v.api_host || "api.exotel.com",
  caller_id: v.caller_id,
  app_id: v.app_id,
});

function CopyField({ label, value, hint }: { label: string; value: string; hint?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Field label={label} hint={hint}>
      {(id) => (
        <div className="flex gap-2">
          <Input id={id} value={value} readOnly className="font-mono text-xs sm:text-xs" />
          <Button
            size="icon"
            aria-label={`Copy ${label}`}
            onClick={async () => {
              if (await copyText(value)) {
                setCopied(true);
                window.setTimeout(() => setCopied(false), 1500);
              }
            }}
          >
            {copied ? <Check className="h-4 w-4 text-success" /> : <Copy className="h-4 w-4" />}
          </Button>
        </div>
      )}
    </Field>
  );
}

/** Voice Settings → Exotel connection: the phone line the voice agents call and answer on. Admins only. */
export function TelephonyCard() {
  const res = useResource(voiceApi.telephony);
  const [form, setForm] = useState<Form | null>(null);
  const [errors, setErrors] = useState<Partial<Record<keyof Form, string>>>({});
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [test, setTest] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const { editing, startEdit, cancelEdit, finishEdit } = useEditMode(form, (saved) => {
    setForm(saved);
    setErrors({});
    setTest(null);
  });

  useEffect(() => {
    if (res.data) {
      setForm(toForm(res.data));
      setErrors({});
    }
  }, [res.data]);

  if (res.loading && !res.data) return <PageLoader className="min-h-32" />;
  if (res.error || !res.data || !form) return <ErrorState message={res.error ?? "Could not load the Exotel connection."} onRetry={res.reload} />;

  const current = res.data;
  const patch = (p: Partial<Form>) => {
    setForm({ ...form, ...p });
    setErrors((e) => {
      const next = { ...e };
      for (const k of Object.keys(p) as (keyof Form)[]) delete next[k];
      return next;
    });
  };

  const validate = (): TelephonySettingsInput | null => {
    const errs: Partial<Record<keyof Form, string>> = {};
    if (!/^[A-Za-z0-9_-]+$/.test(form.account_sid.trim())) errs.account_sid = "Enter the Account SID from Exotel.";
    if (!form.api_key.trim() || /\s/.test(form.api_key.trim())) errs.api_key = "Enter the API key.";
    if (!form.api_token && !current.has_token) errs.api_token = "Enter the API token.";
    if (form.api_token && /\s/.test(form.api_token)) errs.api_token = "The token has no spaces.";
    if (!/^\+?[0-9][0-9 ()-]{3,38}$/.test(form.caller_id.trim())) errs.caller_id = "Enter your ExoPhone number, e.g. 080 4718 0000.";
    if (!/^[A-Za-z0-9_-]*$/.test(form.app_id.trim())) errs.app_id = "Use the flow's numeric ID.";
    setErrors(errs);
    if (Object.keys(errs).length) return null;
    return {
      account_sid: form.account_sid.trim(),
      api_key: form.api_key.trim(),
      api_token: form.api_token || null,
      api_host: form.api_host,
      caller_id: form.caller_id.trim(),
      app_id: form.app_id.trim(),
    };
  };

  const showFieldErrors = (e: unknown): boolean => {
    if (!(e instanceof ApiError) || !e.fields?.length) return false;
    const errs: Partial<Record<keyof Form, string>> = {};
    for (const f of e.fields) if (f.field in form) errs[f.field as keyof Form] = f.message.replace(/^Value error, /, "");
    setErrors(errs);
    return Object.keys(errs).length > 0;
  };

  const onTest = async () => {
    const value = validate();
    if (!value) return;
    setTesting(true);
    setTest(null);
    try {
      const r = await voiceApi.testTelephony(value);
      setTest({ ok: r.ok, text: r.ok ? `${r.message} Save to use it.` : r.message });
    } catch (e) {
      if (!showFieldErrors(e)) setTest({ ok: false, text: errorMessage(e) });
    } finally {
      setTesting(false);
    }
  };

  const onSave = async () => {
    const value = validate();
    if (!value) return;
    setSaving(true);
    try {
      res.setData(await voiceApi.saveTelephony(value));
      finishEdit();
      toast.success("Exotel connection saved");
    } catch (e) {
      if (!showFieldErrors(e)) toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const status =
    current.source === "none" ? (
      <Badge tone="neutral" dot>
        Not connected
      </Badge>
    ) : (
      <Badge tone="success" dot>
        {current.source === "env" ? "Connected in .env" : "Connected"}
      </Badge>
    );

  return (
    <>
      <Card>
        <CardHeader title="Exotel connection" actions={status} />
        <CardBody className="flex flex-col gap-4">
          <p className="text-sm text-muted">
            The phone line for your voice agents. Copy the values from the Exotel dashboard (Settings → API) and test them before you save.
          </p>
          {current.source === "env" && <Notice>These values come from the server's .env file. Saving here overrides them.</Notice>}

          <EditLock locked={!editing} className="grid gap-4 sm:grid-cols-2">
            <Field label="Account SID" error={errors.account_sid} required>
              {(id) => (
                <Input id={id} value={form.account_sid} onChange={(e) => patch({ account_sid: e.target.value })} maxLength={120} autoComplete="off" spellCheck={false} />
              )}
            </Field>
            <Field label="Region (API subdomain)">
              {(id) => (
                <Select id={id} value={form.api_host} onChange={(e) => patch({ api_host: e.target.value as ExotelHost })}>
                  <option value="api.exotel.com">Singapore · api.exotel.com</option>
                  <option value="api.in.exotel.com">Mumbai · api.in.exotel.com</option>
                </Select>
              )}
            </Field>
            <Field label="API key" error={errors.api_key} required>
              {(id) => <Input id={id} value={form.api_key} onChange={(e) => patch({ api_key: e.target.value })} maxLength={200} autoComplete="off" spellCheck={false} />}
            </Field>
            <Field label="API token" error={errors.api_token} required={!current.has_token} hint={current.has_token ? "Leave blank to keep the saved token." : undefined}>
              {(id) => (
                <Input
                  id={id}
                  type="password"
                  value={form.api_token}
                  onChange={(e) => patch({ api_token: e.target.value })}
                  placeholder={current.has_token ? "•••••••• (saved)" : ""}
                  maxLength={200}
                  autoComplete="new-password"
                />
              )}
            </Field>
            <Field label="ExoPhone (caller ID)" error={errors.caller_id} required hint="Shown to customers. An agent's own caller ID overrides it.">
              {(id) => <Input id={id} value={form.caller_id} onChange={(e) => patch({ caller_id: e.target.value })} inputMode="tel" maxLength={40} autoComplete="off" />}
            </Field>
            <Field label="Call flow ID (optional)" error={errors.app_id} hint="Blank: outgoing calls connect straight to the AI (Connect Voice AI). Set: they run this flow.">
              {(id) => <Input id={id} value={form.app_id} onChange={(e) => patch({ app_id: e.target.value })} maxLength={40} autoComplete="off" spellCheck={false} />}
            </Field>
          </EditLock>

          {test && <Notice tone={test.ok ? "success" : "danger"}>{test.text}</Notice>}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              {current.source === "app" && (
                <Button variant="danger-ghost" icon={Trash2} onClick={() => setConfirmRemove(true)}>
                  Remove
                </Button>
              )}
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <Button icon={PlugZap} loading={testing} disabled={saving} onClick={() => void onTest()}>
                Test connection
              </Button>
              <EditActions editing={editing} saving={saving} saveDisabled={testing} onEdit={startEdit} onCancel={cancelEdit} onSave={() => void onSave()} />
            </div>
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Exotel setup" />
        <CardBody className="flex flex-col gap-4">
          <CopyField
            label="Voicebot stream URL"
            value={current.stream_url}
            hint="Exotel → App Bazaar → your flow → Voicebot applet → URL. Add a Hangup applet after it. Keep this URL private."
          />
          <CopyField label="Status callback URL" value={current.status_callback_url} hint="Ai Voice Vision sends it with every outgoing call; nothing to paste." />
          <ol className="list-decimal space-y-1 pl-5 text-sm text-muted">
            <li>Incoming calls: on the ExoPhone, use a flow with the Voicebot applet set to the stream URL above.</li>
            <li>The agent whose Incoming number matches the ExoPhone answers; with none, the first agent with incoming calls on.</li>
            <li>
              Outgoing calls: {current.outbound_mode === "flow" ? "run the call flow above, which must hold the same Voicebot applet." : "use Exotel's Connect Voice AI API (ask Exotel to enable it), or set a call flow ID."}
            </li>
          </ol>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted">Realtime AI voice</span>
            {current.voice_ai ? (
              <Badge tone="success" dot>
                Ready · {current.voice_models[0]}
              </Badge>
            ) : (
              <Badge tone="warning" dot>
                GEMINI_API_KEY missing on the server
              </Badge>
            )}
          </div>
        </CardBody>
      </Card>

      <ConfirmDialog
        open={confirmRemove}
        onClose={() => setConfirmRemove(false)}
        onConfirm={async () => {
          res.setData(await voiceApi.removeTelephony());
          finishEdit();
          setTest(null);
          toast.success("Exotel connection removed");
        }}
        title="Remove the Exotel connection?"
        message={current.env_configured ? "Ai Voice Vision will go back to the Exotel settings in the server's .env file." : "Voice agents won't be able to make or answer calls until Exotel is connected again."}
        confirmLabel="Remove"
      />
    </>
  );
}
