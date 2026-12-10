import { Page } from "@/components/ui/Page";
import { AiReplyCard, ConnectionCard } from "@/modules/whatsapp/shared";

/** WhatsApp → Settings: connection, credentials and webhook. */
export default function WhatsAppSettingsPage() {
  return (
    <Page className="max-w-3xl">
      <ConnectionCard />
    </Page>
  );
}

/** Settings → WhatsApp: connection plus AI reply defaults. */
export function WhatsAppSettingsFull() {
  return (
    <Page className="flex max-w-3xl flex-col gap-4">
      <ConnectionCard />
      <AiReplyCard />
    </Page>
  );
}
