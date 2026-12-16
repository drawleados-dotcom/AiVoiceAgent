import { useEffect, useState } from "react";
import { Send, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EditActions, EditLock } from "@/components/ui/EditLock";
import { ErrorState, Notice, PageLoader } from "@/components/ui/Feedback";
import { Field, Input, Select } from "@/components/ui/Form";
import { Page } from "@/components/ui/Page";
import { useEditMode } from "@/hooks/useEditMode";
import { useResource } from "@/hooks/useResource";
import { ApiError, errorMessage } from "@/services/api";
import { settingsApi } from "@/services/settings";
import { toast } from "@/stores/toastStore";
import type { EmailSettings as EmailSettingsValue, EmailSettingsInput, SmtpSecurity } from "@/types/settings";

type Provider = "gmail" | "outlook" | "other";

const PRESETS: Record<Exclude<Provider, "other">, { host: string; port: number; security: SmtpSecurity }> = {
  gmail: { host: "smtp.gmail.com", port: 587, security: "starttls" },
  outlook: { host: "smtp.office365.com", port: 587, security: "starttls" },
};

const DEFAULT_PORT: Record<SmtpSecurity, number> = { starttls: 587, ssl: 465, none: 25 };

const EMAIL_RE = /[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+/;

interface Form {
  host: string;
  port: string;
  username: string;
  password: string;
  from_address: string;
  security: SmtpSecurity;
}

function providerOf(host: string): Provider {
  const h = host.trim().toLowerCase();
  if (h === PRESETS.gmail.host) return "gmail";
  if (h === PRESETS.outlook.host) return "outlook";
  return "other";
}

function presetFields(p: Exclude<Provider, "other">): Pick<Form, "host" | "port" | "security"> {
  const preset = PRESETS[p];
  return { host: preset.host, port: String(preset.port), security: preset.security };
}

/** Server values; with nothing set up yet, start from Gmail. */
function toForm(v: EmailSettingsValue): Form {
  return {
    host: v.host,
    port: String(v.port || 587),
    username: v.username,
    password: "",
    from_address: v.from_address,
    security: v.security,
    ...(v.host ? {} : presetFields("gmail")),
  };
}

/** Settings → Email: the SMTP account that sends verification codes. Admins only. */
export default function EmailSettings() {
  const res = useResource(settingsApi.email);
  const [form, setForm] = useState<Form | null>(null);
  const [provider, setProvider] = useState<Provider>("gmail");
  const [errors, setErrors] = useState<Partial<Record<keyof Form, string>>>({});
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [test, setTest] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const { editing, startEdit, cancelEdit, finishEdit } = useEditMode({ form, provider }, (saved) => {
    setForm(saved.form);
    setProvider(saved.provider);
    setErrors({});
    setTest(null);
  });

  // Fill the form from the server on load and after save/remove.
  useEffect(() => {
    if (!res.data) return;
    const next = toForm(res.data);
    setForm(next);
    setProvider(providerOf(next.host));
    setErrors({});
  }, [res.data]);

  if (res.loading && !res.data) return <PageLoader />;
  if (res.error || !res.data || !form) return <ErrorState message={res.error ?? "Could not load email settings."} onRetry={res.reload} />;

  const current = res.data;
  const patch = (p: Partial<Form>) => {
    setForm({ ...form, ...p });
    setErrors((e) => {
      const next = { ...e };
      for (const k of Object.keys(p) as (keyof Form)[]) delete next[k];
      return next;
    });
  };

  const chooseProvider = (p: Provider) => {
    setProvider(p);
    if (p !== "other") patch(presetFields(p));
    else if (providerOf(form.host) !== "other") patch({ host: "" });
  };

  const validate = (): EmailSettingsInput | null => {
    const errs: Partial<Record<keyof Form, string>> = {};
    const port = Number(form.port);
    if (!form.host.trim()) errs.host = "Enter the SMTP server.";
    else if (!/^[A-Za-z0-9._:-]+$/.test(form.host.trim())) errs.host = "Enter a server name such as smtp.gmail.com.";
    if (!Number.isInteger(port) || port < 1 || port > 65535) errs.port = "Enter a port from 1 to 65535.";
    if (!EMAIL_RE.test(form.from_address)) errs.from_address = "Enter an address, e.g. Ai Voice Vision <you@gmail.com>.";
    if (form.username.trim() && !form.password && !current.has_password) errs.password = "Enter the password for this account.";
    setErrors(errs);
    if (Object.keys(errs).length) return null;
    return {
      host: form.host.trim(),
      port,
      username: form.username.trim(),
      password: form.password || null,
      from_address: form.from_address.trim(),
      security: form.security,
    };
  };

  const showFieldErrors = (e: unknown): boolean => {
    if (!(e instanceof ApiError) || !e.fields?.length) return false;
    const errs: Partial<Record<keyof Form, string>> = {};
    for (const f of e.fields) {
      if (f.field in form) errs[f.field as keyof Form] = f.message.replace(/^Value error, /, "");
    }
    setErrors(errs);
    return Object.keys(errs).length > 0;
  };

  const onSave = async () => {
    const value = validate();
    if (!value) return;
    setSaving(true);
    try {
      const saved = await settingsApi.saveEmail(value);
      res.setData(saved);
      finishEdit();
      toast.success("Email settings saved");
    } catch (e) {
      if (!showFieldErrors(e)) toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const onTest = async () => {
    const value = validate();
    if (!value) return;
    setTesting(true);
    setTest(null);
    try {
      const r = await settingsApi.testEmail(value);
      setTest({ ok: true, text: `Test email sent to ${r.to}. Check the inbox (and the spam folder), then save.` });
    } catch (e) {
      if (!showFieldErrors(e)) setTest({ ok: false, text: errorMessage(e) });
    } finally {
      setTesting(false);
    }
  };

  const onRemove = async () => {
    const after = await settingsApi.removeEmail();
    res.setData(after);
    finishEdit();
    setTest(null);
    toast.success("Saved email settings removed");
  };

  const status =
    current.source === "app" ? (
      <Badge tone="success" dot>
        Configured
      </Badge>
    ) : current.source === "env" ? (
      <Badge tone="success" dot>
        Configured in .env
      </Badge>
    ) : (
      <Badge tone="neutral" dot>
        Not configured
      </Badge>
    );

  return (
    <Page className="flex max-w-3xl flex-col gap-4">
      <Card>
        <CardHeader title="Email (SMTP)" actions={status} />
        <CardBody className="flex flex-col gap-4">
          <p className="text-sm text-muted">
            Ai Voice Vision sends email verification codes through this account. Test it before you save.
          </p>
          {current.source === "none" && (
            <Notice tone="warning">Email isn't set up, so verification codes can't be sent yet.</Notice>
          )}
          {current.source === "env" && (
            <Notice>These values come from the server's .env file. Saving here overrides them.</Notice>
          )}

          <EditLock locked={!editing} className="grid gap-4 sm:grid-cols-2">
            <Field label="Mail provider">
              {(id) => (
                <Select id={id} value={provider} onChange={(e) => chooseProvider(e.target.value as Provider)}>
                  <option value="gmail">Gmail</option>
                  <option value="outlook">Outlook / Microsoft 365</option>
                  <option value="other">Other SMTP server</option>
                </Select>
              )}
            </Field>
            <div className="hidden sm:block" />

            <Field label="SMTP server" error={errors.host} required>
              {(id) => (
                <Input
                  id={id}
                  value={form.host}
                  onChange={(e) => {
                    patch({ host: e.target.value });
                    setProvider(providerOf(e.target.value));
                  }}
                  placeholder="smtp.example.com"
                  maxLength={253}
                  autoComplete="off"
                  spellCheck={false}
                />
              )}
            </Field>
            <div className="grid grid-cols-2 gap-4">
              <Field label="Security">
                {(id) => (
                  <Select
                    id={id}
                    value={form.security}
                    onChange={(e) => {
                      const security = e.target.value as SmtpSecurity;
                      const usual = Object.values(DEFAULT_PORT).includes(Number(form.port));
                      patch(usual ? { security, port: String(DEFAULT_PORT[security]) } : { security });
                    }}
                  >
                    <option value="starttls">STARTTLS</option>
                    <option value="ssl">SSL/TLS</option>
                    <option value="none">None</option>
                  </Select>
                )}
              </Field>
              <Field label="Port" error={errors.port} required>
                {(id) => (
                  <Input id={id} type="number" min={1} max={65535} value={form.port} onChange={(e) => patch({ port: e.target.value })} />
                )}
              </Field>
            </div>

            <Field label="Username" hint={provider === "gmail" ? "Your full Gmail address." : "Usually the full email address."}>
              {(id) => (
                <Input
                  id={id}
                  value={form.username}
                  onChange={(e) => patch({ username: e.target.value })}
                  onBlur={() => {
                    if (!form.from_address.trim() && EMAIL_RE.test(form.username)) patch({ from_address: `Ai Voice Vision <${form.username.trim()}>` });
                  }}
                  placeholder="you@gmail.com"
                  maxLength={254}
                  autoComplete="off"
                  spellCheck={false}
                />
              )}
            </Field>
            <Field
              label="Password"
              error={errors.password}
              hint={
                current.has_password
                  ? "Leave blank to keep the saved password."
                  : provider === "gmail"
                    ? "A Google App Password (16 letters), not your normal Gmail password."
                    : undefined
              }
            >
              {(id) => (
                <Input
                  id={id}
                  type="password"
                  value={form.password}
                  onChange={(e) => patch({ password: e.target.value })}
                  placeholder={current.has_password ? "•••••••• (saved)" : ""}
                  maxLength={256}
                  autoComplete="new-password"
                />
              )}
            </Field>

            <Field
              label="From"
              error={errors.from_address}
              required
              hint={provider === "gmail" ? "Use the same Gmail address, or Gmail replaces it." : "The name and address emails come from."}
              className="sm:col-span-2"
            >
              {(id) => (
                <Input
                  id={id}
                  value={form.from_address}
                  onChange={(e) => patch({ from_address: e.target.value })}
                  placeholder="Ai Voice Vision <you@gmail.com>"
                  maxLength={320}
                  autoComplete="off"
                  spellCheck={false}
                />
              )}
            </Field>
          </EditLock>

          {provider === "gmail" && (
            <Notice>
              <span>
                To get an App Password, turn on 2-Step Verification for the Google account, then create one at{" "}
                <a href="https://myaccount.google.com/apppasswords" target="_blank" rel="noreferrer" className="font-medium underline underline-offset-2">
                  myaccount.google.com/apppasswords
                </a>
                .
              </span>
            </Notice>
          )}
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
              <Button icon={Send} loading={testing} disabled={saving} onClick={() => void onTest()} title={`Sends to ${current.test_recipient}`}>
                Send test email
              </Button>
              <EditActions
                editing={editing}
                saving={saving}
                saveDisabled={testing}
                onEdit={startEdit}
                onCancel={cancelEdit}
                onSave={() => void onSave()}
              />
            </div>
          </div>
        </CardBody>
      </Card>

      <ConfirmDialog
        open={confirmRemove}
        onClose={() => setConfirmRemove(false)}
        onConfirm={onRemove}
        title="Remove email settings?"
        message={
          current.env_configured
            ? "Ai Voice Vision will go back to the SMTP settings in the server's .env file."
            : "Ai Voice Vision won't be able to send verification codes until email is set up again."
        }
        confirmLabel="Remove"
      />
    </Page>
  );
}
