import { useNavigate } from "react-router-dom";
import { ArrowRight, Lock } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { EditActions, EditLock } from "@/components/ui/EditLock";
import { ErrorState, PageLoader } from "@/components/ui/Feedback";
import { Field, Input, Toggle } from "@/components/ui/Form";
import { Page } from "@/components/ui/Page";
import { useResource } from "@/hooks/useResource";
import { useSettingsSection } from "@/hooks/useSettingsSection";
import { osApi } from "@/services/os";

export default function OsSettingsPage() {
  const navigate = useNavigate();
  const { value, patch, save, saving, editing, startEdit, cancelEdit, loading, error, reload } = useSettingsSection("os");
  const connections = useResource(osApi.connections);

  if (loading) return <PageLoader />;
  if (error || !value) return <ErrorState message={error ?? "Could not load settings."} onRetry={reload} />;

  return (
    <Page className="flex max-w-3xl flex-col gap-4">
      <Card>
        <CardHeader title="Execution" />
        <CardBody className="flex flex-col gap-4">
          <EditLock locked={!editing} className="flex flex-col gap-4">
            <Field label="Request timeout (seconds)" className="sm:max-w-xs">
              {(id) => (
                <Input
                  id={id}
                  type="number"
                  min={2}
                  max={120}
                  value={value.request_timeout_seconds}
                  onChange={(e) => patch({ request_timeout_seconds: Number(e.target.value) })}
                />
              )}
            </Field>
            <Toggle
              label="AI action planning"
              description="Allow the AI model to propose requests from plain-language instructions."
              checked={value.ai_planning_enabled}
              onChange={(v) => patch({ ai_planning_enabled: v })}
            />
          </EditLock>
          <div className="flex items-start gap-2 rounded-md bg-surface px-3 py-2.5 text-sm text-muted">
            <Lock className="mt-0.5 h-4 w-4 shrink-0" />
            Create, update, delete and automation requests, and every AI proposal, always require approval.
          </div>
          <div className="flex justify-end gap-2">
            <EditActions editing={editing} saving={saving} onEdit={startEdit} onCancel={cancelEdit} onSave={() => void save()} />
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="Connections"
          actions={
            <Button size="sm" variant="ghost" onClick={() => navigate("/os/systems")}>
              Manage <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          }
        />
        <CardBody className="text-sm text-muted">
          {connections.data
            ? `${connections.data.length} connected · ${connections.data.filter((c) => c.is_active).length} enabled`
            : "—"}
        </CardBody>
      </Card>
    </Page>
  );
}
