import { useEffect, useState } from "react";
import { FileText, Pencil, Plus, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmptyState, ErrorState, PageLoader } from "@/components/ui/Feedback";
import { Field, Input, Select, Textarea } from "@/components/ui/Form";
import { IconAction } from "@/components/ui/IconAction";
import { Modal } from "@/components/ui/Modal";
import { Page, Toolbar } from "@/components/ui/Page";
import { Table, td, th } from "@/components/ui/Table";
import { useResource } from "@/hooks/useResource";
import { errorMessage } from "@/services/api";
import { waApi } from "@/services/whatsapp";
import { toast } from "@/stores/toastStore";
import type { WaTemplate, WaTemplateInput } from "@/types/whatsapp";

const EMPTY: WaTemplateInput = { name: "", language: "en", category: "utility", header: "", body: "", footer: "", status: "draft" };

function TemplateModal({ open, template, onClose, onSaved }: { open: boolean; template: WaTemplate | null; onClose: () => void; onSaved: (t: WaTemplate) => void }) {
  const [form, setForm] = useState<WaTemplateInput>(EMPTY);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setForm(template ? { ...EMPTY, ...template } : EMPTY);
      setErrors({});
    }
  }, [open, template]);

  const set = <K extends keyof WaTemplateInput>(k: K, v: WaTemplateInput[K]) => setForm((f) => ({ ...f, [k]: v }));

  const save = async () => {
    const errs: Record<string, string> = {};
    if (!/^[a-z0-9_]+$/.test(form.name)) errs.name = "Use lowercase letters, numbers and underscores.";
    if (!form.body.trim()) errs.body = "Body is required.";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    try {
      const saved = template ? await waApi.updateTemplate(template.id, form) : await waApi.createTemplate(form);
      toast.success("Template saved");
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
      title={template ? "Edit template" : "New template"}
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
        <Field label="Name" required error={errors.name} hint="Must match the template name on Meta." className="sm:col-span-2">
          {(id) => <Input id={id} value={form.name} onChange={(e) => set("name", e.target.value.toLowerCase())} maxLength={120} autoFocus />}
        </Field>
        <Field label="Category">
          {(id) => (
            <Select id={id} value={form.category} onChange={(e) => set("category", e.target.value as WaTemplateInput["category"])}>
              <option value="utility">Utility</option>
              <option value="marketing">Marketing</option>
              <option value="authentication">Authentication</option>
            </Select>
          )}
        </Field>
        <Field label="Language code">{(id) => <Input id={id} value={form.language} onChange={(e) => set("language", e.target.value)} maxLength={10} placeholder="en, en_US, ta" />}</Field>
        <Field label="Header" className="sm:col-span-2">
          {(id) => <Input id={id} value={form.header} onChange={(e) => set("header", e.target.value)} maxLength={60} />}
        </Field>
        <Field label="Body" required error={errors.body} className="sm:col-span-2">
          {(id) => <Textarea id={id} rows={5} value={form.body} onChange={(e) => set("body", e.target.value)} maxLength={1024} />}
        </Field>
        <Field label="Footer" className="sm:col-span-2">
          {(id) => <Input id={id} value={form.footer} onChange={(e) => set("footer", e.target.value)} maxLength={60} />}
        </Field>
        <Field label="Status" hint="Mark approved only after Meta has approved it on your Business Account." className="sm:col-span-2">
          {(id) => (
            <Select id={id} value={form.status} onChange={(e) => set("status", e.target.value as WaTemplateInput["status"])}>
              <option value="draft">Draft</option>
              <option value="approved">Approved on Meta</option>
            </Select>
          )}
        </Field>
      </div>
    </Modal>
  );
}

export default function Templates() {
  const { data, loading, error, reload, setData } = useResource(waApi.templates);
  const [modal, setModal] = useState<{ open: boolean; template: WaTemplate | null }>({ open: false, template: null });
  const [deleting, setDeleting] = useState<WaTemplate | null>(null);
  const upsert = (t: WaTemplate) => setData((l) => (l?.some((x) => x.id === t.id) ? l.map((x) => (x.id === t.id ? t : x)) : [...(l ?? []), t]));

  if (loading && !data) return <PageLoader />;
  if (error && !data) return <ErrorState message={error} onRetry={reload} />;

  return (
    <Page>
      <Toolbar
        actions={
          <Button variant="primary" icon={Plus} onClick={() => setModal({ open: true, template: null })}>
            New template
          </Button>
        }
      />
      {!data?.length ? (
        <EmptyState icon={FileText} title="No templates" description="Templates are required to message customers outside the 24-hour window." />
      ) : (
        <Table minWidth={720}>
          <thead>
            <tr>
              <th className={th}>Name</th>
              <th className={th}>Category</th>
              <th className={th}>Language</th>
              <th className={th}>Status</th>
              <th className={th}>Body</th>
              <th className={`${th} w-24`} />
            </tr>
          </thead>
          <tbody>
            {data.map((t) => (
              <tr key={t.id} className="hover:bg-surface/50">
                <td className={`${td} font-mono text-xs font-medium`}>{t.name}</td>
                <td className={`${td} capitalize`}>{t.category}</td>
                <td className={td}>{t.language}</td>
                <td className={td}>
                  <Badge tone={t.status === "approved" ? "success" : "neutral"}>{t.status === "approved" ? "Approved" : "Draft"}</Badge>
                </td>
                <td className={`${td} max-w-sm`}>
                  <span className="line-clamp-2 text-muted">{t.body}</span>
                </td>
                <td className={td}>
                  <div className="flex justify-end gap-1">
                    <IconAction icon={Pencil} label="Edit template" onClick={() => setModal({ open: true, template: t })} />
                    <IconAction icon={Trash2} label="Delete template" danger onClick={() => setDeleting(t)} />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      <TemplateModal open={modal.open} template={modal.template} onClose={() => setModal({ open: false, template: null })} onSaved={upsert} />
      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title="Delete template"
        message={<>“{deleting?.name}” will be removed from Ai Voice Vision. It is not deleted from Meta.</>}
        confirmLabel="Delete"
        onConfirm={async () => {
          if (!deleting) return;
          await waApi.deleteTemplate(deleting.id);
          setData((l) => l?.filter((x) => x.id !== deleting.id));
        }}
      />
    </Page>
  );
}
