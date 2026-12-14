import { useState } from "react";
import { Check, CheckCheck, CircleAlert, Clock, Copy, ShieldCheck } from "lucide-react";
import { Badge, ConfiguredBadge, type BadgeTone } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { EditActions, EditLock } from "@/components/ui/EditLock";
import { ErrorState, PageLoader } from "@/components/ui/Feedback";
import { Field, Input, Textarea, Toggle } from "@/components/ui/Form";
import { useResource } from "@/hooks/useResource";
import { useSettingsSection } from "@/hooks/useSettingsSection";
import { errorMessage } from "@/services/api";
import { waApi } from "@/services/whatsapp";
import { toast } from "@/stores/toastStore";
import type { WaMessageStatus, WaStatus } from "@/types/whatsapp";
import { copyText } from "@/utils/clipboard";
import { cn } from "@/utils/cn";
import { formatDateTime } from "@/utils/format";

const STATE: Record<WaStatus["state"], { label: string; tone: BadgeTone }> = {
  not_configured: { label: "Not configured", tone: "neutral" },
  unverified: { label: "Not verified", tone: "warning" },
  connected: { label: "Connected", tone: "success" },
  error: { label: "Connection error", tone: "danger" },
};

export function ConnectionBadge({ state }: { state: WaStatus["state"] }) {
  const s = STATE[state];
  return (
    <Badge tone={s.tone} dot>
      {s.label}
    </Badge>
  );
}

export function MessageStatusIcon({ status }: { status: WaMessageStatus }) {
  const cls = "h-3.5 w-3.5";
  switch (status) {
    case "sending":
      return <Clock className={cls} aria-label="Sending" />;
    case "sent":
      return <Check className={cls} aria-label="Sent" />;
    case "delivered":
      return <CheckCheck className={cls} aria-label="Delivered" />;
    case "read":
      return <CheckCheck className={cn(cls, "text-accent")} aria-label="Read" />;
    case "failed":
      return <CircleAlert className={cn(cls, "text-danger")} aria-label="Failed" />;
    default:
      return null;
  }
}

const CONFIG_LABELS: Record<string, string> = {
  access_token: "Access token",
  phone_number_id: "Phone number ID",
  business_account_id: "Business account ID",
  verify_token: "Webhook verify token",
  app_secret: "App secret",
};

const CONFIG_ENV: Record<string, string> = {
  access_token: "WHATSAPP_ACCESS_TOKEN",
  phone_number_id: "WHATSAPP_PHONE_NUMBER_ID",
  business_account_id: "WHATSAPP_BUSINESS_ACCOUNT_ID",
  verify_token: "WHATSAPP_VERIFY_TOKEN",
  app_secret: "WHATSAPP_APP_SECRET",
};

export function ConnectionCard() {
  const { data, loading, error, reload, setData } = useResource(waApi.status);
  const [verifying, setVerifying] = useState(false);
  const [copied, setCopied] = useState(false);

  if (loading && !data) return <PageLoader />;
  if (error || !data) return <ErrorState message={error ?? "Could not load status."} onRetry={reload} />;

  const verify = async () => {
    setVerifying(true);
    try {
      const s = await waApi.verify();
      setData(s);
      if (s.state === "connected") toast.success("WhatsApp connection verified");
      else toast.error(s.last_error ?? "Verification failed");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader
          title="Connection"
          actions={
            <Button size="sm" icon={ShieldCheck} loading={verifying} disabled={!data.can_send} onClick={verify}>
              Verify connection
            </Button>
          }
        />
        <CardBody>
          <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs text-muted">Status</dt>
              <dd className="mt-1">
                <ConnectionBadge state={data.state} />
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted">Phone number</dt>
              <dd className="mt-1">{data.display_phone_number ?? "—"}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">Business name</dt>
              <dd className="mt-1">{data.verified_name ?? "—"}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">Last verified</dt>
              <dd className="mt-1">{data.verified_at ? formatDateTime(data.verified_at) : "—"}</dd>
            </div>
          </dl>
          {data.last_error && <p className="mt-3 rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">{data.last_error}</p>}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Server credentials" />
        <CardBody className="flex flex-col divide-y divide-line py-1">
          {Object.entries(data.config).map(([key, ok]) => (
            <div key={key} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
              <div className="min-w-0">
                <div className="text-sm">{CONFIG_LABELS[key] ?? key}</div>
                <div className="truncate font-mono text-[11px] text-muted">{CONFIG_ENV[key]}</div>
              </div>
              <ConfiguredBadge ok={ok} okLabel="Set" noLabel="Missing" />
            </div>
          ))}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Webhook" />
        <CardBody className="flex flex-col gap-4">
          <Field label="Callback URL" hint="Add this URL and your verify token in the Meta app dashboard (WhatsApp → Configuration).">
            {(id) => (
              <div className="flex gap-2">
                <Input id={id} value={data.webhook_url} readOnly className="font-mono text-xs sm:text-xs" />
                <Button
                  size="icon"
                  aria-label="Copy webhook URL"
                  onClick={async () => {
                    if (await copyText(data.webhook_url)) {
                      setCopied(true);
                      window.setTimeout(() => setCopied(false), 1500);
                    }
                  }}
                >
                  {copied ? <Check className="h-4 w-4 text-success" /> : <Copy className="h-4 w-4" />}
                </Button>
              </div>
            )}
          </Field>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
            <span className="flex items-center gap-2">
              Incoming messages <ConfiguredBadge ok={data.can_receive} okLabel="Enabled" noLabel="Disabled" />
            </span>
            <span className="text-muted">Graph API {data.api_version}</span>
          </div>
        </CardBody>
      </Card>
    </div>
  );
}

export function AiReplyCard() {
  const { value, patch, save, saving, editing, startEdit, cancelEdit, loading, error, reload } = useSettingsSection("whatsapp");
  if (loading) return <PageLoader className="min-h-24" />;
  if (error || !value) return <ErrorState message={error ?? "Could not load settings."} onRetry={reload} />;
  return (
    <Card>
      <CardHeader title="AI replies" />
      <CardBody className="flex flex-col gap-4">
        <EditLock locked={!editing} className="flex flex-col gap-4">
          <Toggle
            label="Reply with AI when no rule matches"
            description="Uses the active AI model. Can be turned off per conversation."
            checked={value.ai_reply_enabled}
            onChange={(v) => patch({ ai_reply_enabled: v })}
          />
          <Field label="Business instructions">
            {(id) => (
              <Textarea
                id={id}
                rows={5}
                value={value.ai_instructions}
                onChange={(e) => patch({ ai_instructions: e.target.value })}
                placeholder="Opening hours, services, tone, what to escalate to a person…"
                maxLength={10000}
              />
            )}
          </Field>
        </EditLock>
        <div className="flex justify-end gap-2">
          <EditActions editing={editing} saving={saving} onEdit={startEdit} onCancel={cancelEdit} onSave={() => void save()} />
        </div>
      </CardBody>
    </Card>
  );
}
