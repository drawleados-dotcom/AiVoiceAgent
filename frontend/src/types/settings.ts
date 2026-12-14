export type AiProviderId = "openai" | "gemini" | "local";

export interface AiSettings {
  provider: "" | AiProviderId;
  models: Record<AiProviderId, string>;
  temperature: number | null;
  system_prompt: string;
  max_history_messages: number;
}

export interface VoiceSettings {
  default_language: "en" | "ta";
  default_voice: string;
  record_calls: boolean;
  max_call_minutes: number;
  silence_timeout_seconds: number;
  /** Added to 10-digit numbers when dialling and matching callers to WhatsApp contacts. */
  default_country_code: string;
  wa_followup_completed: boolean;
  wa_completed_template_id: number | null;
  wa_followup_missed: boolean;
  wa_missed_template_id: number | null;
}

export interface WhatsAppSettings {
  ai_reply_enabled: boolean;
  ai_instructions: string;
}

export interface OsSettings {
  request_timeout_seconds: number;
  ai_planning_enabled: boolean;
}

export interface ApplicationSettings {
  timezone: string;
  date_format: "DD MMM YYYY" | "DD/MM/YYYY" | "MM/DD/YYYY" | "YYYY-MM-DD";
  week_starts_on: "monday" | "sunday";
}

export interface AllSettings {
  ai: AiSettings;
  voice: VoiceSettings;
  whatsapp: WhatsAppSettings;
  os: OsSettings;
  application: ApplicationSettings;
}

export type SmtpSecurity = "starttls" | "ssl" | "none";

/** Settings → Email. `source`: "app" saved here, "env" SMTP_* in backend/.env, "none" not set up. */
export interface EmailSettings {
  source: "app" | "env" | "none";
  host: string;
  port: number;
  username: string;
  from_address: string;
  security: SmtpSecurity;
  has_password: boolean;
  env_configured: boolean;
  test_recipient: string;
}

export interface EmailSettingsInput {
  host: string;
  port: number;
  username: string;
  /** null keeps the password saved in the app. */
  password: string | null;
  from_address: string;
  security: SmtpSecurity;
}

export interface AiProviderStatus {
  id: AiProviderId;
  label: string;
  credentials_configured: boolean;
  model: string;
  configured: boolean;
  active: boolean;
}

export interface IntegrationStatus {
  id: string;
  label: string;
  state: "configured" | "not_configured" | "connected" | "error" | "partial";
  detail: string;
}

export interface NotificationItem {
  id: number;
  type: string;
  title: string;
  body: string;
  link: string | null;
  is_read: boolean;
  created_at: string;
}

export interface NotificationList {
  unread: number;
  items: NotificationItem[];
}
