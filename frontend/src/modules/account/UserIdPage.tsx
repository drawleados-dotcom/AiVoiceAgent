import { useEffect, useState, type FormEvent } from "react";
import { AtSign, Ban, CircleCheck, Copy, KeyRound, Pencil, Plus, Trash2, Users } from "lucide-react";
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
import {
  USER_ID_HINT,
  TemporaryPasswordField,
  copyWithToast,
  generateTemporaryPassword,
  normalizeUserId,
  temporaryPasswordProblem,
  userIdProblem,
} from "@/modules/account/shared";
import { ApiError, errorMessage } from "@/services/api";
import { authApi } from "@/services/auth";
import { usersAdminApi } from "@/services/users";
import { useAuthStore } from "@/stores/authStore";
import { toast } from "@/stores/toastStore";
import type { ManagedUser, Role } from "@/types/auth";
import { formatDateTime, relativeTime } from "@/utils/format";
import { hasPermission } from "@/utils/permissions";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const ROLE_HINTS: Record<string, string> = {
  super_admin: "Full access, including User ID management.",
  admin: "All modules and settings. Cannot manage User IDs.",
  member: "AI Chat and Progress Tracker.",
};

/* ---------- Your User ID ---------- */

function MyUserIdCard() {
  const { user, setUser } = useAuthStore();
  const [value, setValue] = useState(user?.username ?? "");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => setValue(user?.username ?? ""), [user?.username]);
  if (!user) return null;

  const normalized = normalizeUserId(value);
  const unchanged = normalized === (user.username ?? "");

  const save = async (next: string | null) => {
    const errs: Record<string, string> = {};
    const problem = next ? userIdProblem(next) : null;
    if (problem) errs.username = problem;
    if (user.has_password && !password) errs.password = "Enter your current password to confirm.";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    try {
      setUser(await authApi.updateUsername(next, password || null));
      setPassword("");
      toast.success(next ? "User ID saved" : "User ID removed");
    } catch (e) {
      if (e instanceof ApiError && (e.code === "username_taken" || e.code === "invalid_username")) setErrors({ username: e.message });
      else if (e instanceof ApiError && e.code === "invalid_current_password") setErrors({ password: e.message });
      else toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!normalized) {
      setErrors({ username: "Enter a User ID." });
      return;
    }
    void save(normalized);
  };

  return (
    <Card>
      <CardHeader title="Your User ID" actions={user.username ? <Badge tone="success" dot>Set</Badge> : <Badge dot>Not set</Badge>} />
      <CardBody className="flex flex-col gap-4">
        <p className="text-sm text-muted">
          A User ID is a short name you can sign in with instead of your email. Your email <span className="text-ink">{user.email}</span> keeps working
          too.
        </p>
        {!user.has_password && (
          <Notice tone="warning">You sign in with Google only. Set a password in Account → Password to sign in with your User ID.</Notice>
        )}
        <form onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
          <Field label="User ID" error={errors.username} hint={USER_ID_HINT}>
            {(id) => (
              <div className="relative">
                <AtSign className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-subtle" />
                <Input
                  id={id}
                  value={value}
                  onChange={(e) => setValue(e.target.value)}
                  maxLength={32}
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  autoComplete="off"
                  placeholder="e.g. alex.kumar"
                  aria-invalid={!!errors.username}
                  className="pl-9 font-mono"
                />
              </div>
            )}
          </Field>
          {user.has_password && (
            <Field label="Current password" error={errors.password}>
              {(id) => (
                <Input
                  id={id}
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  aria-invalid={!!errors.password}
                />
              )}
            </Field>
          )}
          <div className="flex flex-wrap items-center justify-end gap-2 sm:col-span-2">
            {user.username && (
              <Button variant="danger-ghost" disabled={busy} onClick={() => void save(null)}>
                Remove User ID
              </Button>
            )}
            <Button type="submit" variant="primary" loading={busy} disabled={unchanged}>
              {user.username ? "Change User ID" : "Save User ID"}
            </Button>
          </div>
        </form>
      </CardBody>
    </Card>
  );
}

/* ---------- Team User IDs (Super Admin) ---------- */

interface UserForm {
  name: string;
  email: string;
  username: string;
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
  const [form, setForm] = useState<UserForm>({ name: "", email: "", username: "", role: "member", password: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const isSelf = target?.id === selfId;

  useEffect(() => {
    if (!open) return;
    setErrors({});
    setForm(
      target
        ? { name: target.name, email: target.email, username: target.username ?? "", role: target.role.name, password: "" }
        : { name: "", email: "", username: "", role: "member", password: generateTemporaryPassword() },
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
    const uid = userIdProblem(form.username);
    if (uid) errs.username = uid;
    setErrors(errs);
    if (Object.keys(errs).length) return;

    const username = normalizeUserId(form.username) || null;
    setBusy(true);
    try {
      if (target) {
        const saved = await usersAdminApi.update(target.id, {
          name: form.name.trim(),
          username,
          ...(isSelf ? {} : { role: form.role }),
        });
        toast.success("User ID updated");
        onSaved(saved);
      } else {
        const saved = await usersAdminApi.create({
          name: form.name.trim(),
          email: form.email.trim(),
          username,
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
      else if (code === "username_taken" || code === "invalid_username") setErrors({ username: msg });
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
      title={target ? `Edit ${target.name}` : "Create User ID"}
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
        <Field label="User ID" error={errors.username} hint="Optional. Lets them sign in without typing their email.">
          {(id) => (
            <Input
              id={id}
              value={form.username}
              maxLength={32}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              autoComplete="off"
              placeholder="e.g. alex.kumar"
              onChange={(e) => set("username", e.target.value)}
              aria-invalid={!!errors.username}
              className="font-mono"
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

/** Shown once after creating a User ID or resetting a password, so the admin can pass it on. */
function CredentialsModal({ info, onClose }: { info: { user: ManagedUser; password: string; created: boolean } | null; onClose: () => void }) {
  if (!info) return null;
  const signInId = info.user.username ?? info.user.email;
  const text = `AIOS sign-in\nUser ID: ${signInId}\nTemporary password: ${info.password}\nYou'll be asked to choose a new password after signing in.`;
  return (
    <Modal
      open
      onClose={onClose}
      title={info.created ? "User ID created" : "Password reset"}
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
            <dd className="mt-1 font-mono text-ink">
              {signInId}
              {info.user.username && <span className="ml-2 font-sans text-xs text-muted">or {info.user.email}</span>}
            </dd>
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

function ManageUserIdsCard() {
  const me = useAuthStore((s) => s.user);
  // Reloads when your own User ID changes in the card above.
  const users = useResource(usersAdminApi.list, [me?.username]);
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
        title="Team User IDs"
        actions={
          <Button size="sm" variant="primary" icon={Plus} onClick={() => setModal({ open: true, target: null })} disabled={!roles.data}>
            Create User ID
          </Button>
        }
      />
      <CardBody className="flex flex-col gap-3">
        <p className="text-sm text-muted">Give people their own sign-in. Each person gets a temporary password and must change it the first time they sign in.</p>
        {users.loading && !users.data ? (
          <PageLoader className="min-h-24" />
        ) : users.error && !users.data ? (
          <ErrorState message={users.error} onRetry={users.reload} />
        ) : !users.data?.length ? (
          <EmptyState icon={Users} title="No accounts" />
        ) : (
          <Table minWidth={760}>
            <thead>
              <tr>
                <th className={th}>Person</th>
                <th className={th}>User ID</th>
                <th className={th}>Role</th>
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
                    <td className={`${td} font-mono text-xs`}>{u.username ?? <span className="font-sans text-muted">—</span>}</td>
                    <td className={td}>{u.role.label}</td>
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
        title={toggling?.is_active ? "Disable User ID" : "Enable User ID"}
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
          toast.success(toggling.is_active ? "User ID disabled" : "User ID enabled");
        }}
      />
      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title="Delete User ID"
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
          toast.success("User ID deleted");
        }}
      />
    </Card>
  );
}

export default function UserIdPage() {
  const user = useAuthStore((s) => s.user);
  return (
    <Page className="flex max-w-5xl flex-col gap-4">
      <div className="max-w-3xl">
        <MyUserIdCard />
      </div>
      {hasPermission(user, "users.manage") && <ManageUserIdsCard />}
    </Page>
  );
}
