import { useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { Ban, CircleCheck, Copy, KeyRound, Pencil, Plus, Trash2, Users } from "lucide-react";
import { EmailProviderIcon } from "@/components/auth/ProviderMarks";
import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmptyState, ErrorState, Notice, PageLoader } from "@/components/ui/Feedback";
import { Field, Input, Select } from "@/components/ui/Form";
import { Menu } from "@/components/ui/Menu";
import { Modal } from "@/components/ui/Modal";
import { Page } from "@/components/ui/Page";
import { Table, td, th } from "@/components/ui/Table";
import { useResource } from "@/hooks/useResource";
import { TemporaryPasswordField, copyWithToast, generateTemporaryPassword, temporaryPasswordProblem } from "@/modules/account/shared";
import { ApiError, errorMessage } from "@/services/api";
import { usersAdminApi } from "@/services/users";
import { useAuthStore } from "@/stores/authStore";
import { toast } from "@/stores/toastStore";
import type { ManagedUser, Role } from "@/types/auth";
import { formatDateTime, relativeTime } from "@/utils/format";
import { hasPermission } from "@/utils/permissions";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const ROLE_HINTS: Record<string, string> = {
  super_admin: "Full access, including team accounts.",
  admin: "All modules and settings. Cannot manage team accounts.",
  member: "AI Chat and Progress Tracker.",
};

interface UserForm {
  name: string;
  email: string;
  role: string;
  password: string;
}

function UserModal({
  open,
  target,
  roles,
  selfId,
  onClose,
  onSaved,
}: {
  open: boolean;
  target: ManagedUser | null;
  roles: Role[];
  selfId: number;
  onClose: () => void;
  onSaved: (u: ManagedUser, tempPassword?: string) => void;
}) {
  const [form, setForm] = useState<UserForm>({ name: "", email: "", role: "member", password: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const isSelf = target?.id === selfId;

  useEffect(() => {
    if (!open) return;
    setErrors({});
    setForm(
      target
        ? { name: target.name, email: target.email, role: target.role.name, password: "" }
        : { name: "", email: "", role: "member", password: generateTemporaryPassword() },
    );
  }, [open, target]);

  const set = <K extends keyof UserForm>(k: K, v: UserForm[K]) => setForm((f) => ({ ...f, [k]: v }));

  const save = async () => {
    const errs: Record<string, string> = {};
    if (!form.name.trim()) errs.name = "Enter a name.";
    if (!target) {
      if (!EMAIL_RE.test(form.email.trim())) errs.email = "Enter a valid email address.";
      const pw = temporaryPasswordProblem(form.password);
      if (pw) errs.password = pw;
    }
    setErrors(errs);
    if (Object.keys(errs).length) return;

    setBusy(true);
    try {
      if (target) {
        const saved = await usersAdminApi.update(target.id, {
          name: form.name.trim(),
          ...(isSelf ? {} : { role: form.role }),
        });
        toast.success("Account updated");
        onSaved(saved);
      } else {
        const saved = await usersAdminApi.create({
          name: form.name.trim(),
          email: form.email.trim(),
          role: form.role,
          temporary_password: form.password,
        });
        onSaved(saved, form.password);
      }
      onClose();
    } catch (e) {
      const code = e instanceof ApiError ? e.code : "";
      const msg = errorMessage(e);
      if (code === "email_taken") setErrors({ email: msg });
      else if (code === "weak_password") setErrors({ password: msg });
      else toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={target ? `Edit ${target.name}` : "Add person"}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={busy} onClick={save}>
            {target ? "Save" : "Create"}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Full name" required error={errors.name}>
          {(id) => <Input id={id} value={form.name} maxLength={120} onChange={(e) => set("name", e.target.value)} aria-invalid={!!errors.name} autoFocus />}
        </Field>
        <Field label="Email" required={!target} error={errors.email} hint={target ? "Email can't be changed." : undefined}>
          {(id) => (
            <Input
              id={id}
              type="email"
              inputMode="email"
              autoComplete="off"
              value={form.email}
              onChange={(e) => set("email", e.target.value)}
              disabled={!!target}
              aria-invalid={!!errors.email}
            />
          )}
        </Field>
        <Field label="Role" hint={isSelf ? "You can't change your own role." : ROLE_HINTS[form.role]}>
          {(id) => (
            <Select id={id} value={form.role} onChange={(e) => set("role", e.target.value)} disabled={isSelf}>
              {roles.map((r) => (
                <option key={r.name} value={r.name}>
                  {r.label}
                </option>
              ))}
            </Select>
          )}
        </Field>
        {!target && (
          <div className="sm:col-span-2">
            <TemporaryPasswordField value={form.password} onChange={(v) => set("password", v)} error={errors.password} />
          </div>
        )}
      </div>
    </Modal>
  );
}

function ResetPasswordModal({ target, onClose, onDone }: { target: ManagedUser | null; onClose: () => void; onDone: (u: ManagedUser, pw: string) => void }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!target) return;
    setError(null);
    setPassword(generateTemporaryPassword());
  }, [target]);

  const submit = async () => {
    if (!target) return;
    const problem = temporaryPasswordProblem(password);
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    try {
      onDone(await usersAdminApi.resetPassword(target.id, password), password);
      onClose();
    } catch (e) {
      if (e instanceof ApiError && e.code === "weak_password") setError(e.message);
      else toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={!!target}
      onClose={onClose}
      title="Reset password"
      size="sm"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={busy} onClick={submit}>
            Reset password
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="text-sm text-muted">
          {target?.name} will be signed out everywhere and must choose a new password the next time they sign in.
        </p>
        <TemporaryPasswordField value={password} onChange={setPassword} error={error} />
      </div>
    </Modal>
  );
}

/** Shown once after creating an account or resetting a password, so the admin can pass it on. */
function CredentialsModal({ info, onClose }: { info: { user: ManagedUser; password: string; created: boolean } | null; onClose: () => void }) {
  if (!info) return null;
  const text = `Ai Voice Vision sign-in\nEmail: ${info.user.email}\nTemporary password: ${info.password}\nYou'll be asked to choose a new password after signing in.`;
  return (
    <Modal
      open
      onClose={onClose}
      title={info.created ? "Account created" : "Password reset"}
      size="sm"
      footer={
        <>
          <Button onClick={onClose}>Done</Button>
          <Button variant="primary" icon={Copy} onClick={() => void copyWithToast(text, "Sign-in details copied")}>
            Copy sign-in details
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Notice tone="warning">This temporary password won't be shown again. Share it with {info.user.name} privately.</Notice>
        <dl className="grid gap-3 text-sm">
          <div>
            <dt className="text-[13px] font-medium text-ink">Sign in with</dt>
            <dd className="mt-1 text-ink">{info.user.email}</dd>
          </div>
          <div>
            <dt className="text-[13px] font-medium text-ink">Temporary password</dt>
            <dd className="mt-1 select-all break-all rounded-md border border-line bg-surface px-3 py-2 font-mono text-ink">{info.password}</dd>
          </div>
        </dl>
      </div>
    </Modal>
  );
}

function StatusBadge({ u }: { u: ManagedUser }) {
  if (!u.is_active) return <Badge tone="danger" dot>Disabled</Badge>;
  if (u.must_change_password) return <Badge tone="warning" dot>Pending first sign-in</Badge>;
  if (!u.has_password && !u.google_linked) return <Badge tone="warning" dot>No sign-in method</Badge>;
  return <Badge tone="success" dot>Active</Badge>;
}

function TeamCard() {
  const me = useAuthStore((s) => s.user);
  const users = useResource(usersAdminApi.list);
  const roles = useResource(usersAdminApi.roles);
  const [modal, setModal] = useState<{ open: boolean; target: ManagedUser | null }>({ open: false, target: null });
  const [resetting, setResetting] = useState<ManagedUser | null>(null);
  const [toggling, setToggling] = useState<ManagedUser | null>(null);
  const [deleting, setDeleting] = useState<ManagedUser | null>(null);
  const [credentials, setCredentials] = useState<{ user: ManagedUser; password: string; created: boolean } | null>(null);
  if (!me) return null;

  const upsert = (u: ManagedUser) =>
    users.setData((list) => (list?.some((x) => x.id === u.id) ? list.map((x) => (x.id === u.id ? u : x)) : [...(list ?? []), u]));

  const onSaved = (u: ManagedUser, tempPassword?: string) => {
    upsert(u);
    if (u.id === me.id) void useAuthStore.getState().refresh();
    if (tempPassword) setCredentials({ user: u, password: tempPassword, created: true });
  };

  return (
    <Card>
      <CardHeader
        title="Team"
        actions={
          <Button size="sm" variant="primary" icon={Plus} onClick={() => setModal({ open: true, target: null })} disabled={!roles.data}>
            Add person
          </Button>
        }
      />
      <CardBody className="flex flex-col gap-3">
        <p className="text-sm text-muted">
          Give people their own sign-in with their name and email. Each person gets a temporary password and must change it the first time they sign in.
        </p>
        {users.loading && !users.data ? (
          <PageLoader className="min-h-24" />
        ) : users.error && !users.data ? (
          <ErrorState message={users.error} onRetry={users.reload} />
        ) : !users.data?.length ? (
          <EmptyState icon={Users} title="No accounts" />
        ) : (
          <Table minWidth={560}>
            <thead>
              <tr>
                <th className={th}>Person</th>
                <th className={th}>Status</th>
                <th className={th}>Last sign-in</th>
                <th className={`${th} w-12`} />
              </tr>
            </thead>
            <tbody>
              {users.data.map((u) => {
                const isSelf = u.id === me.id;
                return (
                  <tr key={u.id} className={u.is_active ? "hover:bg-surface/50" : "bg-surface/40 text-muted"}>
                    <td className={td}>
                      <div className="flex items-center gap-2.5">
                        <Avatar name={u.name} size={28} />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 font-medium">
                            <span className="truncate">{u.name}</span>
                            {isSelf && <Badge tone="accent">You</Badge>}
                          </div>
                          <div className="flex min-w-0 items-center gap-1 text-xs text-muted">
                            {u.email_verified && <EmailProviderIcon email={u.email} className="h-3 w-3" />}
                            <span className="truncate">{u.email}</span>
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className={td}>
                      <StatusBadge u={u} />
                    </td>
                    <td className={`${td} whitespace-nowrap text-muted`} title={u.last_login_at ? formatDateTime(u.last_login_at) : undefined}>
                      {u.last_login_at ? relativeTime(u.last_login_at) : "Never"}
                    </td>
                    <td className={td}>
                      <div className="flex justify-end">
                        <Menu
                          label={`Actions for ${u.name}`}
                          items={[
                            { label: "Edit", icon: Pencil, onClick: () => setModal({ open: true, target: u }) },
                            !isSelf && { label: "Reset password", icon: KeyRound, onClick: () => setResetting(u) },
                            !isSelf && {
                              label: u.is_active ? "Disable" : "Enable",
                              icon: u.is_active ? Ban : CircleCheck,
                              onClick: () => setToggling(u),
                            },
                            !isSelf && !u.is_bootstrap_admin && { label: "Delete", icon: Trash2, danger: true, onClick: () => setDeleting(u) },
                          ]}
                        />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </CardBody>

      <UserModal
        open={modal.open}
        target={modal.target}
        roles={roles.data ?? []}
        selfId={me.id}
        onClose={() => setModal({ open: false, target: null })}
        onSaved={onSaved}
      />
      <ResetPasswordModal
        target={resetting}
        onClose={() => setResetting(null)}
        onDone={(u, pw) => {
          upsert(u);
          setCredentials({ user: u, password: pw, created: false });
        }}
      />
      <CredentialsModal info={credentials} onClose={() => setCredentials(null)} />
      <ConfirmDialog
        open={!!toggling}
        onClose={() => setToggling(null)}
        title={toggling?.is_active ? "Disable account" : "Enable account"}
        message={
          toggling?.is_active
            ? `${toggling?.name} will be signed out everywhere and won't be able to sign in until enabled again.`
            : `${toggling?.name} will be able to sign in again.`
        }
        confirmLabel={toggling?.is_active ? "Disable" : "Enable"}
        danger={!!toggling?.is_active}
        onConfirm={async () => {
          if (!toggling) return;
          upsert(await usersAdminApi.update(toggling.id, { is_active: !toggling.is_active }));
          toast.success(toggling.is_active ? "Account disabled" : "Account enabled");
        }}
      />
      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title="Delete account"
        message={
          <>
            <span className="text-ink">{deleting?.name}</span>'s account will be deleted permanently, including their chats and notifications. Tasks and
            records they created stay, without an owner. To keep everything, disable the account instead.
          </>
        }
        confirmLabel="Delete"
        requireText="DELETE"
        onConfirm={async () => {
          if (!deleting) return;
          await usersAdminApi.remove(deleting.id);
          users.setData((list) => list?.filter((x) => x.id !== deleting.id));
          toast.success("Account deleted");
        }}
      />
    </Card>
  );
}

export default function TeamPage() {
  const user = useAuthStore((s) => s.user);
  if (!hasPermission(user, "users.manage")) return <Navigate to="/account/profile" replace />;
  return (
    <Page className="flex max-w-5xl flex-col gap-4">
      <TeamCard />
    </Page>
  );
}
