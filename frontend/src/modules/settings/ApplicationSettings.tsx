import { useMemo } from "react";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { EditActions, EditLock } from "@/components/ui/EditLock";
import { ErrorState, PageLoader } from "@/components/ui/Feedback";
import { Field, Select } from "@/components/ui/Form";
import { Page } from "@/components/ui/Page";
import { useResource } from "@/hooks/useResource";
import { useSettingsSection } from "@/hooks/useSettingsSection";
import { settingsApi } from "@/services/settings";
import { useAppSettings } from "@/stores/appSettingsStore";
import type { ApplicationSettings as AppSettingsValue, IntegrationStatus } from "@/types/settings";

const DATE_FORMATS: AppSettingsValue["date_format"][] = ["DD MMM YYYY", "DD/MM/YYYY", "MM/DD/YYYY", "YYYY-MM-DD"];

const STATE: Record<IntegrationStatus["state"], { label: string; tone: BadgeTone }> = {
  connected: { label: "Connected", tone: "success" },
  configured: { label: "Configured", tone: "success" },
  partial: { label: "Partially configured", tone: "warning" },
  error: { label: "Error", tone: "danger" },
  not_configured: { label: "Not configured", tone: "neutral" },
};

function timezones(current: string): string[] {
  let zones: string[] = [];
  try {
    zones = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.("timeZone") ?? [];
  } catch {
    zones = [];
  }
  if (!zones.length) zones = ["UTC", "Asia/Kolkata", "Asia/Dubai", "Asia/Singapore", "Europe/London", "America/New_York"];
  if (!zones.includes("UTC")) zones = ["UTC", ...zones];
  return zones.includes(current) ? zones : [current, ...zones];
}

export default function ApplicationSettings() {
  const { value, patch, save, saving, editing, startEdit, cancelEdit, loading, error, reload } = useSettingsSection("application");
  const integrations = useResource(settingsApi.integrations);
  const setApp = useAppSettings((s) => s.setApp);
  const zones = useMemo(() => timezones(value?.timezone ?? "UTC"), [value?.timezone]);

  if (loading) return <PageLoader />;
  if (error || !value) return <ErrorState message={error ?? "Could not load settings."} onRetry={reload} />;

  return (
    <Page className="flex max-w-3xl flex-col gap-4">
      <Card>
        <CardHeader title="Regional" />
        <CardBody className="flex flex-col gap-4">
          <EditLock locked={!editing} className="grid gap-4 sm:grid-cols-3">
            <Field label="Timezone">
              {(id) => (
                <Select id={id} value={value.timezone} onChange={(e) => patch({ timezone: e.target.value })}>
                  {zones.map((z) => (
                    <option key={z} value={z}>
                      {z.replace(/_/g, " ")}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Date format">
              {(id) => (
                <Select id={id} value={value.date_format} onChange={(e) => patch({ date_format: e.target.value as AppSettingsValue["date_format"] })}>
                  {DATE_FORMATS.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Week starts on">
              {(id) => (
                <Select id={id} value={value.week_starts_on} onChange={(e) => patch({ week_starts_on: e.target.value as AppSettingsValue["week_starts_on"] })}>
                  <option value="monday">Monday</option>
                  <option value="sunday">Sunday</option>
                </Select>
              )}
            </Field>
          </EditLock>
          <div className="flex justify-end gap-2">
            <EditActions
              editing={editing}
              saving={saving}
              onEdit={startEdit}
              onCancel={cancelEdit}
              onSave={async () => {
                const saved = await save();
                if (saved) setApp(saved);
              }}
            />
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Integrations" />
        {integrations.loading && !integrations.data ? (
          <PageLoader className="min-h-24" />
        ) : integrations.error && !integrations.data ? (
          <ErrorState message={integrations.error} onRetry={integrations.reload} />
        ) : (
          <ul className="divide-y divide-line">
            {integrations.data?.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                <div className="min-w-0">
                  <div className="text-sm font-medium">{i.label}</div>
                  {i.detail && <div className="text-xs text-muted">{i.detail}</div>}
                </div>
                <Badge tone={STATE[i.state].tone} dot>
                  {STATE[i.state].label}
                </Badge>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </Page>
  );
}
