import { ConfiguredBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { ErrorState, PageLoader } from "@/components/ui/Feedback";
import { Field, Input, Select, Toggle } from "@/components/ui/Form";
import { Page } from "@/components/ui/Page";
import { useResource } from "@/hooks/useResource";
import { useSettingsSection } from "@/hooks/useSettingsSection";
import { voiceApi } from "@/services/voice";
import { LANGUAGES, VOICES } from "@/utils/constants";

export default function VoiceSettingsPage() {
  const { value, patch, save, saving, loading, error, reload } = useSettingsSection("voice");
  const overview = useResource(voiceApi.overview);

  if (loading) return <PageLoader />;
  if (error || !value) return <ErrorState message={error ?? "Could not load settings."} onRetry={reload} />;

  const pipeline = overview.data?.pipeline;

  return (
    <Page className="max-w-3xl">
      <div className="flex flex-col gap-4">
        <Card>
          <CardHeader title="Voice preferences" />
          <CardBody>
            <div className="grid gap-4 sm:grid-cols-2">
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
              <Field label="Maximum call length (minutes)">
                {(id) => (
                  <Input
                    id={id}
                    type="number"
                    min={1}
                    max={120}
                    value={value.max_call_minutes}
                    onChange={(e) => patch({ max_call_minutes: Number(e.target.value) })}
                  />
                )}
              </Field>
              <Field label="Silence timeout (seconds)">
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
              <div className="sm:col-span-2">
                <Toggle label="Record calls" checked={value.record_calls} onChange={(v) => patch({ record_calls: v })} />
              </div>
            </div>
            <div className="mt-5 flex justify-end">
              <Button variant="primary" loading={saving} onClick={() => void save()}>
                Save
              </Button>
            </div>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Providers" />
          <CardBody className="flex flex-col divide-y divide-line py-1">
            {[
              { label: "Speech-to-Text", ok: pipeline?.stt, env: "STT_PROVIDER, STT_API_KEY" },
              { label: "Text-to-Speech", ok: pipeline?.tts, env: "TTS_PROVIDER, TTS_API_KEY" },
              { label: "Telephony", ok: pipeline?.telephony, env: "TELEPHONY_PROVIDER, TELEPHONY_ACCOUNT_ID, TELEPHONY_AUTH_TOKEN" },
            ].map((p) => (
              <div key={p.label} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <div className="min-w-0">
                  <div className="text-sm font-medium">{p.label}</div>
                  <div className="truncate font-mono text-[11px] text-muted">{p.env}</div>
                </div>
                <ConfiguredBadge ok={!!p.ok} />
              </div>
            ))}
          </CardBody>
        </Card>
      </div>
    </Page>
  );
}
