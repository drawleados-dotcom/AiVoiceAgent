import { useState } from "react";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { Toggle } from "@/components/ui/Form";
import { Page } from "@/components/ui/Page";
import { errorMessage } from "@/services/api";
import { authApi } from "@/services/auth";
import { useAuthStore } from "@/stores/authStore";
import { toast } from "@/stores/toastStore";
import type { NotificationPrefs } from "@/types/auth";

const ITEMS: { key: keyof NotificationPrefs; label: string; description: string }[] = [
  { key: "os_approvals", label: "OS action approvals", description: "Requests waiting for approval in OS Manager" },
  { key: "whatsapp_messages", label: "WhatsApp messages", description: "New inbound messages" },
  { key: "task_assignments", label: "Task assignments", description: "Tasks assigned to you" },
  { key: "call_events", label: "Call events", description: "Completed and failed calls" },
];

export default function NotificationSettings() {
  const { user, setUser } = useAuthStore();
  const [saving, setSaving] = useState<keyof NotificationPrefs | null>(null);
  if (!user) return null;
  const prefs = user.notification_prefs;

  const toggle = async (key: keyof NotificationPrefs, v: boolean) => {
    setSaving(key);
    try {
      setUser(await authApi.updateNotificationPrefs({ ...prefs, [key]: v }));
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(null);
    }
  };

  return (
    <Page className="max-w-3xl">
      <Card>
        <CardHeader title="In-app notifications" />
        <CardBody className="flex flex-col divide-y divide-line py-1">
          {ITEMS.map((i) => (
            <div key={i.key} className="py-2.5">
              <Toggle label={i.label} description={i.description} checked={prefs[i.key]} disabled={saving === i.key} onChange={(v) => void toggle(i.key, v)} />
            </div>
          ))}
        </CardBody>
      </Card>
    </Page>
  );
}
