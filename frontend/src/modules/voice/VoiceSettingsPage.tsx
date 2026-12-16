import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { EditActions, EditLock } from "@/components/ui/EditLock";
import { ErrorState, Notice, PageLoader } from "@/components/ui/Feedback";
import { Field, Input, Select, Toggle } from "@/components/ui/Form";
import { Page } from "@/components/ui/Page";
import { useResource } from "@/hooks/useResource";
import { useSettingsSection } from "@/hooks/useSettingsSection";
import { TelephonyCard } from "@/modules/voice/TelephonyCard";
import { waApi } from "@/services/whatsapp";
import { useAuthStore } from "@/stores/authStore";
import { LANGUAGES, VOICES } from "@/utils/constants";
import { hasPermission } from "@/utils/permissions";

export default function VoiceSettingsPage() {
  const user = useAuthStore((s) => s.user);
  const isAdmin = hasPermission(user, "settings.manage");
  const canWhatsApp = hasPermission(user, "whatsapp.manage");
  const { value, patch, save, saving, editing, startEdit, cancelEdit, loading, error, reload } = useSettingsSection("voice");
  const templates = useResource(() => (canWhatsApp ? waApi.templates() : Promise.resolve([])), [canWhatsApp]);

  if (loading) return <PageLoader />;
  if (error || !value) return <ErrorState message={error ?? "Could not load settings."} onRetry={reload} />;

  const approved = (templates.data ?? []).filter((t) => t.status === "approved");
  const templateSelect = (id: string, current: number | null, onChange: (v: number | null) => void) => (
    <Select id={id} value={current ?? ""} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}>
      <option value="">{approved.length ? "No template" : "No approved templates"}</option>
      {approved.map((t) => (
        <option key={t.id} value={t.id}>
          {t.name} ({t.language})
        </option>
      ))}
    </Select>
  );

  return (
    <Page className="max-w-3xl">
      <div className="flex flex-col gap-4">
        {isAdmin && <TelephonyCard />}

        <Card>
          <CardHeader title="Call preferences" />
          <CardBody>
            <EditLock locked={!editing} className="grid gap-4 sm:grid-cols-2">
              <Field label="Default language">
                {(id) => (
                  <Select id={id} value={value.default_language} onChange={(e) => patch({ default_language: e.target.value as "en" | "ta" })}>
                    {LANGUAGES.map((l) => (
                      <option key={l.value} value={l.value}>
                        {l.label}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <Field label="Default voice">
                {(id) => (
                  <Select id={id} value={value.default_voice} onChange={(e) => patch({ default_voice: e.target.value })}>
                    {VOICES.map((v) => (
                      <option key={v.value} value={v.value}>
                        {v.label}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <Field label="Maximum call length (minutes)" hint="The agent wraps up and says goodbye before this.">
                {(id) => (
                  <Input id={id} type="number" min={1} max={120} value={value.max_call_minutes} onChange={(e) => patch({ max_call_minutes: Number(e.target.value) })} />
                )}
              </Field>
              <Field label="Silence timeout (seconds)" hint="After this much silence the agent checks in; then it ends the call.">
                {(id) => (
                  <Input
                    id={id}
                    type="number"
                    min={2}
                    max={60}
                    value={value.silence_timeout_seconds}
                    onChange={(e) => patch({ silence_timeout_seconds: Number(e.target.value) })}
                  />
                )}
              </Field>
              <Field label="Default country code" hint="Added to 10-digit numbers, e.g. 91 for India.">
                {(id) => (
                  <Input
                    id={id}
                    value={value.default_country_code}
                    onChange={(e) => patch({ default_country_code: e.target.value.replace(/\D/g, "").slice(0, 4) })}
                    inputMode="numeric"
                    maxLength={4}
                  />
                )}
              </Field>
              <div className="flex items-end pb-1">
                <Toggle
                  label="Record calls"
                  description="Outgoing calls through Connect Voice AI. For flows, turn on Record in the Voicebot applet."
                  checked={value.record_calls}
                  onChange={(v) => patch({ record_calls: v })}
                />
              </div>
            </EditLock>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="WhatsApp follow-up" />
          <CardBody className="flex flex-col gap-4">
            <p className="text-sm text-muted">
              After a call, Ai Voice Vision can message the customer on WhatsApp. Inside WhatsApp's 24-hour window it sends a short AI-written message; outside it,
              the approved template you choose.
            </p>
            {!canWhatsApp && <Notice>You need WhatsApp access to choose templates.</Notice>}
            <EditLock locked={!editing} className="grid gap-4 sm:grid-cols-2">
              <Toggle
                label="After a completed call"
                description="Thank the customer and recap the next step."
                checked={value.wa_followup_completed}
                onChange={(v) => patch({ wa_followup_completed: v })}
              />
              <Field label="Template outside the 24-hour window">
                {(id) => templateSelect(id, value.wa_completed_template_id, (v) => patch({ wa_completed_template_id: v }))}
              </Field>
              <Toggle
                label="When an outgoing call is not answered"
                description="Busy, no answer or failed."
                checked={value.wa_followup_missed}
                onChange={(v) => patch({ wa_followup_missed: v })}
              />
              <Field label="Template outside the 24-hour window">
                {(id) => templateSelect(id, value.wa_missed_template_id, (v) => patch({ wa_missed_template_id: v }))}
              </Field>
            </EditLock>
          </CardBody>
        </Card>

        <div className="flex justify-end gap-2">
          <EditActions editing={editing} saving={saving} onEdit={startEdit} onCancel={cancelEdit} onSave={() => void save()} saveLabel="Save preferences" />
        </div>
      </div>
    </Page>
  );
}
