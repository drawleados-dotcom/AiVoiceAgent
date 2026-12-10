import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { MessageCircle, Pencil, Plus, Trash2, Users } from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmptyState, ErrorState, PageLoader } from "@/components/ui/Feedback";
import { Field, Input, SearchInput, Textarea } from "@/components/ui/Form";
import { IconAction } from "@/components/ui/IconAction";
import { Modal } from "@/components/ui/Modal";
import { Page, Toolbar } from "@/components/ui/Page";
import { Table, td, th } from "@/components/ui/Table";
import { useDebounced } from "@/hooks/useDebounced";
import { useResource } from "@/hooks/useResource";
import { ApiError, errorMessage } from "@/services/api";
import { waApi } from "@/services/whatsapp";
import { toast } from "@/stores/toastStore";
import type { WaContact, WaContactInput } from "@/types/whatsapp";
import { formatDate, formatPhone } from "@/utils/format";

function ContactModal({
  open,
  contact,
  onClose,
  onSaved,
}: {
  open: boolean;
  contact: WaContact | null;
  onClose: () => void;
  onSaved: (c: WaContact) => void;
}) {
  const [form, setForm] = useState({ wa_id: "", name: "", notes: "", tags: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setErrors({});
    setForm(
      contact
        ? { wa_id: formatPhone(contact.wa_id), name: contact.name, notes: contact.notes, tags: contact.tags.join(", ") }
        : { wa_id: "", name: "", notes: "", tags: "" },
    );
  }, [open, contact]);

  const save = async () => {
    const digits = form.wa_id.replace(/[\s\-()+]/g, "");
    if (!/^\d{7,15}$/.test(digits)) {
      setErrors({ wa_id: "Enter the number in international format, e.g. +91 98765 43210." });
      return;
    }
    const input: WaContactInput = {
      wa_id: digits,
      name: form.name.trim(),
      notes: form.notes,
      tags: form.tags.split(",").map((t) => t.trim()).filter(Boolean),
    };
    setBusy(true);
    try {
      const saved = contact ? await waApi.updateContact(contact.id, input) : await waApi.createContact(input);
      toast.success(contact ? "Contact updated" : "Contact added");
      onSaved(saved);
      onClose();
    } catch (e) {
      if (e instanceof ApiError && e.code === "contact_exists") setErrors({ wa_id: e.message });
      else toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={contact ? "Edit contact" : "New contact"}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={busy} onClick={save}>
            Save
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="WhatsApp number" required error={errors.wa_id}>
          {(id) => (
            <Input
              id={id}
              inputMode="tel"
              placeholder="+91 98765 43210"
              value={form.wa_id}
              onChange={(e) => setForm({ ...form, wa_id: e.target.value })}
              aria-invalid={!!errors.wa_id}
              autoFocus
            />
          )}
        </Field>
        <Field label="Name">{(id) => <Input id={id} value={form.name} maxLength={120} onChange={(e) => setForm({ ...form, name: e.target.value })} />}</Field>
        <Field label="Tags" hint="Comma separated">
          {(id) => <Input id={id} value={form.tags} onChange={(e) => setForm({ ...form, tags: e.target.value })} />}
        </Field>
        <Field label="Notes">{(id) => <Textarea id={id} rows={4} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />}</Field>
      </div>
    </Modal>
  );
}

export default function Contacts() {
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const dq = useDebounced(q, 250);
  const { data, loading, error, reload, setData } = useResource(() => waApi.contacts(dq.trim() || undefined), [dq]);
  const [modal, setModal] = useState<{ open: boolean; contact: WaContact | null }>({ open: false, contact: null });
  const [deleting, setDeleting] = useState<WaContact | null>(null);

  const upsert = (c: WaContact) => setData((list) => (list?.some((x) => x.id === c.id) ? list.map((x) => (x.id === c.id ? c : x)) : [c, ...(list ?? [])]));

  return (
    <Page>
      <Toolbar
        actions={
          <Button variant="primary" icon={Plus} onClick={() => setModal({ open: true, contact: null })}>
            New contact
          </Button>
        }
      >
        <SearchInput placeholder="Search name or number" value={q} onChange={(e) => setQ(e.target.value)} className="sm:w-72" aria-label="Search contacts" />
      </Toolbar>

      {loading && !data ? (
        <PageLoader />
      ) : error && !data ? (
        <ErrorState message={error} onRetry={reload} />
      ) : !data?.length ? (
        <EmptyState icon={Users} title={q ? "No matching contacts" : "No contacts"} />
      ) : (
        <Table minWidth={680}>
          <thead>
            <tr>
              <th className={th}>Name</th>
              <th className={th}>Number</th>
              <th className={th}>Tags</th>
              <th className={th}>Added</th>
              <th className={`${th} w-32`} />
            </tr>
          </thead>
          <tbody>
            {data.map((c) => (
              <tr key={c.id} className="hover:bg-surface/50">
                <td className={td}>
                  <div className="flex items-center gap-2.5">
                    <Avatar name={c.name || c.wa_id} size={28} />
                    <span className="font-medium">{c.name || "—"}</span>
                  </div>
                </td>
                <td className={`${td} font-mono text-xs`}>{formatPhone(c.wa_id)}</td>
                <td className={td}>
                  <div className="flex flex-wrap gap-1">
                    {c.tags.map((t) => (
                      <Badge key={t}>{t}</Badge>
                    ))}
                  </div>
                </td>
                <td className={`${td} whitespace-nowrap text-muted`}>{formatDate(c.created_at)}</td>
                <td className={td}>
                  <div className="flex justify-end gap-1">
                    {c.conversation_id && (
                      <IconAction icon={MessageCircle} label="Open conversation" onClick={() => navigate(`/whatsapp/inbox/${c.conversation_id}`)} />
                    )}
                    <IconAction icon={Pencil} label="Edit contact" onClick={() => setModal({ open: true, contact: c })} />
                    <IconAction icon={Trash2} label="Delete contact" danger onClick={() => setDeleting(c)} />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}

      <ContactModal open={modal.open} contact={modal.contact} onClose={() => setModal({ open: false, contact: null })} onSaved={upsert} />
      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title="Delete contact"
        message={<>The contact and its full conversation history will be deleted.</>}
        confirmLabel="Delete"
        onConfirm={async () => {
          if (!deleting) return;
          await waApi.deleteContact(deleting.id);
          setData((list) => list?.filter((x) => x.id !== deleting.id));
          toast.success("Contact deleted");
        }}
      />
    </Page>
  );
}
