import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { LogOut } from "lucide-react";
import { EmailProviderIcon } from "@/components/auth/ProviderMarks";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { EditActions, EditLock } from "@/components/ui/EditLock";
import { Field, Input } from "@/components/ui/Form";
import { Page } from "@/components/ui/Page";
import { useEditMode } from "@/hooks/useEditMode";
import { EmailCard } from "@/modules/account/EmailCard";
import { errorMessage } from "@/services/api";
import { authApi } from "@/services/auth";
import { useAuthStore } from "@/stores/authStore";
import { toast } from "@/stores/toastStore";
import { formatDate, formatDateTime } from "@/utils/format";

export default function ProfilePage() {
  const navigate = useNavigate();
  const { user, setUser, logout } = useAuthStore();
  const [name, setName] = useState(user?.name ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { editing, startEdit, cancelEdit, finishEdit } = useEditMode(name, (saved) => {
    setName(saved);
    setError(null);
  });

  useEffect(() => setName(user?.name ?? ""), [user?.name]);

  if (!user) return null;

  const save = async () => {
    if (!name.trim()) {
      setError("Name is required.");
      return;
    }
    setError(null);
    if (name.trim() === user.name) {
      finishEdit();
      return;
    }
    setBusy(true);
    try {
      setUser(await authApi.updateProfile(name.trim()));
      finishEdit();
      toast.success("Profile updated");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Page className="flex max-w-3xl flex-col gap-4">
      <Card>
        <CardHeader title="Profile" />
        <CardBody className="flex flex-col gap-5">
          <div className="flex items-center gap-3">
            <Avatar name={user.name} src={user.avatar_url} size={48} />
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold">{user.name}</div>
              <div className="flex min-w-0 items-center gap-1.5 text-sm text-muted">
                {user.email_verified_at && <EmailProviderIcon email={user.email} googleEmail={user.google_email} className="h-3.5 w-3.5" />}
                <span className="truncate">{user.email}</span>
              </div>
            </div>
          </div>
          <EditLock locked={!editing} className="grid gap-4 sm:grid-cols-2">
            <Field label="Name" error={error} hint="Shown at the top right of every page.">
              {(id) => <Input id={id} value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoComplete="name" />}
            </Field>
          </EditLock>
          <dl className="grid gap-4 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-[13px] font-medium text-ink">Last sign-in</dt>
              <dd className="mt-1.5 text-muted">{formatDateTime(user.last_login_at)}</dd>
            </div>
            <div>
              <dt className="text-[13px] font-medium text-ink">Member since</dt>
              <dd className="mt-1.5 text-muted">{formatDate(user.created_at)}</dd>
            </div>
          </dl>
          <div className="flex justify-end gap-2">
            <EditActions editing={editing} saving={busy} onEdit={startEdit} onCancel={cancelEdit} onSave={() => void save()} />
          </div>
        </CardBody>
      </Card>

      <EmailCard />

      <Card>
        <CardBody className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-sm text-ink">Sign out of this device</span>
          <Button
            variant="danger-ghost"
            icon={LogOut}
            onClick={async () => {
              if (!window.confirm("Sign out of this device?")) return;
              await logout();
              navigate("/login", { replace: true });
            }}
          >
            Sign out
          </Button>
        </CardBody>
      </Card>
    </Page>
  );
}
