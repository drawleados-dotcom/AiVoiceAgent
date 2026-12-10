import { useEffect, useState } from "react";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Field, Input, Select, Textarea, Toggle } from "@/components/ui/Form";
import { Modal } from "@/components/ui/Modal";
import { errorMessage } from "@/services/api";
import { osApi } from "@/services/os";
import { toast } from "@/stores/toastStore";
import type { OsAction, OsConnection, OsConnectionInput, OsCredentialsInput, OsPermissions } from "@/types/os";
import { OS_AUTH_TYPES, OS_CATEGORIES } from "@/utils/constants";

const HEALTH: Record<OsConnection["status"], { label: string; tone: BadgeTone }> = {
  healthy: { label: "Healthy", tone: "success" },
  degraded: { label: "Slow", tone: "warning" },
  down: { label: "Down", tone: "danger" },
  unknown: { label: "Not checked", tone: "neutral" },
};

export function HealthBadge({ status }: { status: OsConnection["status"] }) {
  const h = HEALTH[status] ?? HEALTH.unknown;
  return (
    <Badge tone={h.tone} dot>
      {h.label}
    </Badge>
  );
}

const ACTION_STATUS: Record<OsAction["status"], { label: string; tone: BadgeTone }> = {
  pending: { label: "Pending approval", tone: "warning" },
  approved: { label: "Approved", tone: "accent" },
  rejected: { label: "Rejected", tone: "neutral" },
  executed: { label: "Executed", tone: "success" },
  failed: { label: "Failed", tone: "danger" },
};

export function ActionStatusBadge({ status }: { status: OsAction["status"] }) {
  const s = ACTION_STATUS[status];
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

export function MethodBadge({ method }: { method: string }) {
  const tone: BadgeTone = method === "GET" ? "neutral" : method === "DELETE" ? "danger" : "warning";
  return (
    <Badge tone={tone} className="font-mono">
      {method}
    </Badge>
  );
}

export const categoryLabel = (c: string) => OS_CATEGORIES.find((x) => x.value === c)?.label ?? c;

const PERMISSION_LABELS: { key: keyof OsPermissions; label: string; description: string }[] = [
  { key: "read", label: "Read data", description: "GET requests: dashboards, reports, records, status" },
  { key: "create", label: "Create records", description: "POST requests" },
  { key: "update", label: "Update records", description: "PUT / PATCH requests" },
  { key: "delete", label: "Delete records", description: "DELETE requests" },
  { key: "automation", label: "Trigger automation", description: "Run workflows in the external system" },
];

export function PermissionBadges({ permissions }: { permissions: OsPermissions }) {
  const on = PERMISSION_LABELS.filter((p) => permissions[p.key]);
  if (!on.length) return <span className="text-xs text-muted">None</span>;
  return (
    <div className="flex flex-wrap gap-1">
      {on.map((p) => (
        <Badge key={p.key} tone={p.key === "delete" ? "danger" : p.key === "read" ? "neutral" : "warning"}>
          {p.label.split(" ")[0]}
        </Badge>
      ))}
    </div>
  );
}

const EMPTY: OsConnectionInput = {
  name: "",
  base_url: "",
  category: "erp",
  description: "",
  api_notes: "",
  auth_type: "none",
  auth_header_name: "X-API-Key",
  credentials: null,
  health_path: "",
  sync_path: "",
  permissions: { read: true, create: false, update: false, delete: false, automation: false },
  is_active: true,
};

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-t border-line pt-4 first:border-0 first:pt-0">
      <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted">{title}</h3>
      {children}
    </section>
  );
}

export function ConnectionModal({
  open,
  connection,
  onClose,
  onSaved,
}: {
  open: boolean;
  connection: OsConnection | null;
  onClose: () => void;
  onSaved: (c: OsConnection) => void;
}) {
  const [form, setForm] = useState<OsConnectionInput>(EMPTY);
  const [creds, setCreds] = useState<OsCredentialsInput>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setErrors({});
    setCreds({});
    if (connection) {
      const { name, base_url, category, description, api_notes, auth_type, auth_header_name, health_path, sync_path, permissions, is_active } = connection;
      setForm({ name, base_url, category, description, api_notes, auth_type, auth_header_name, credentials: null, health_path, sync_path, permissions, is_active });
    } else setForm(EMPTY);
  }, [open, connection]);

  const set = <K extends keyof OsConnectionInput>(k: K, v: OsConnectionInput[K]) => setForm((f) => ({ ...f, [k]: v }));
  const keepStored = !!connection?.has_credentials && connection.auth_type === form.auth_type;
  const credPlaceholder = keepStored ? "Stored — leave blank to keep" : "";

  const save = async () => {
    const errs: Record<string, string> = {};
    if (!form.name.trim()) errs.name = "Name is required.";
    if (!/^https?:\/\/[^\s/]+/i.test(form.base_url.trim())) errs.base_url = "Enter a full URL starting with https://";
    for (const k of ["health_path", "sync_path"] as const) {
      if (form[k] && !form[k].startsWith("/")) errs[k] = "Must start with /";
    }
    if (form.auth_type === "api_key" && !form.auth_header_name.trim()) errs.auth_header_name = "Header name is required.";
    setErrors(errs);
    if (Object.keys(errs).length) return;

    const filled = Object.fromEntries(Object.entries(creds).filter(([, v]) => v && String(v).trim())) as OsCredentialsInput;
    const payload: OsConnectionInput = {
      ...form,
      name: form.name.trim(),
      base_url: form.base_url.trim(),
      credentials: form.auth_type === "none" || !Object.keys(filled).length ? null : filled,
    };
    setBusy(true);
    try {
      const saved = connection ? await osApi.updateConnection(connection.id, payload) : await osApi.createConnection(payload);
      toast.success(connection ? "Connection updated" : "Connection added");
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
      title={connection ? `Edit ${connection.name}` : "Add connection"}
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
      <div className="flex flex-col gap-5">
        <Section title="General">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Name" required error={errors.name}>
              {(id) => <Input id={id} value={form.name} onChange={(e) => set("name", e.target.value)} maxLength={120} autoFocus />}
            </Field>
            <Field label="Category">
              {(id) => (
                <Select id={id} value={form.category} onChange={(e) => set("category", e.target.value)}>
                  {OS_CATEGORIES.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Base URL" required error={errors.base_url} className="sm:col-span-2">
              {(id) => (
                <Input id={id} value={form.base_url} placeholder="https://erp.example.com/api" onChange={(e) => set("base_url", e.target.value)} inputMode="url" />
              )}
            </Field>
            <Field label="Description" className="sm:col-span-2">
              {(id) => <Input id={id} value={form.description} onChange={(e) => set("description", e.target.value)} maxLength={2000} />}
            </Field>
          </div>
        </Section>

        <Section title="Authentication">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Method">
              {(id) => (
                <Select id={id} value={form.auth_type} onChange={(e) => set("auth_type", e.target.value as OsConnectionInput["auth_type"])}>
                  {OS_AUTH_TYPES.map((a) => (
                    <option key={a.value} value={a.value}>
                      {a.label}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            {form.auth_type === "api_key" && (
              <>
                <Field label="Header name" error={errors.auth_header_name}>
                  {(id) => <Input id={id} value={form.auth_header_name} onChange={(e) => set("auth_header_name", e.target.value)} />}
                </Field>
                <Field label="API key" className="sm:col-span-2">
                  {(id) => (
                    <Input id={id} type="password" autoComplete="off" placeholder={credPlaceholder} value={creds.api_key ?? ""} onChange={(e) => setCreds({ ...creds, api_key: e.target.value })} />
                  )}
                </Field>
              </>
            )}
            {form.auth_type === "bearer" && (
              <Field label="Token" className="sm:col-span-2">
                {(id) => (
                  <Input id={id} type="password" autoComplete="off" placeholder={credPlaceholder} value={creds.token ?? ""} onChange={(e) => setCreds({ ...creds, token: e.target.value })} />
                )}
              </Field>
            )}
            {form.auth_type === "basic" && (
              <>
                <Field label="Username">
                  {(id) => <Input id={id} autoComplete="off" placeholder={credPlaceholder} value={creds.username ?? ""} onChange={(e) => setCreds({ ...creds, username: e.target.value })} />}
                </Field>
                <Field label="Password">
                  {(id) => (
                    <Input id={id} type="password" autoComplete="new-password" placeholder={credPlaceholder} value={creds.password ?? ""} onChange={(e) => setCreds({ ...creds, password: e.target.value })} />
                  )}
                </Field>
              </>
            )}
          </div>
          {form.auth_type !== "none" && <p className="mt-2 text-xs text-muted">Credentials are encrypted on the server and never sent back to the browser.</p>}
        </Section>

        <Section title="Endpoints">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Health check path" error={errors.health_path} hint="GET request, e.g. /health">
              {(id) => <Input id={id} value={form.health_path} onChange={(e) => set("health_path", e.target.value)} placeholder="/health" />}
            </Field>
            <Field label="Sync path" error={errors.sync_path} hint="GET request used by Sync">
              {(id) => <Input id={id} value={form.sync_path} onChange={(e) => set("sync_path", e.target.value)} placeholder="/v1/summary" />}
            </Field>
            <Field label="API notes for AI" hint="Describe available endpoints so AI can plan requests." className="sm:col-span-2">
              {(id) => <Textarea id={id} rows={4} value={form.api_notes} onChange={(e) => set("api_notes", e.target.value)} maxLength={10000} />}
            </Field>
          </div>
        </Section>

        <Section title="Permissions">
          <div className="flex flex-col gap-1">
            {PERMISSION_LABELS.map((p) => (
              <Toggle
                key={p.key}
                label={p.label}
                description={p.description}
                checked={form.permissions[p.key]}
                onChange={(v) => set("permissions", { ...form.permissions, [p.key]: v })}
              />
            ))}
            <div className="mt-2 border-t border-line pt-3">
              <Toggle label="Connection enabled" checked={form.is_active} onChange={(v) => set("is_active", v)} />
            </div>
          </div>
        </Section>
      </div>
    </Modal>
  );
}
