export type VoiceLanguage = "en" | "ta";

export interface VoiceAgentInput {
  name: string;
  instructions: string;
  greeting: string;
  language: VoiceLanguage;
  voice: string;
  voice_id: string | null;
  is_active: boolean;
  inbound_enabled: boolean;
  inbound_number: string | null;
  outbound_enabled: boolean;
  outbound_caller_id: string | null;
}

export interface VoiceAgent extends VoiceAgentInput {
  id: number;
  created_at: string;
  updated_at: string;
}

export interface Call {
  id: number;
  agent_id: number | null;
  agent_name: string | null;
  direction: "inbound" | "outbound";
  from_number: string;
  to_number: string;
  status: string;
  started_at: string | null;
  ended_at: string | null;
  duration_seconds: number;
  provider: string | null;
  summary: string | null;
  recording_url: string | null;
  /** Why the call failed or ended early. */
  error: string | null;
  /** WhatsApp follow-up after the call. */
  followup_status: "pending" | "sent" | "failed" | "skipped" | null;
  followup_detail: string | null;
  has_transcript: boolean;
  /** The customer's WhatsApp contact, matched by phone number. */
  contact_name: string | null;
  conversation_id: number | null;
}

/** Which calls to delete: the given ones, one day (YYYY-MM-DD, app timezone), or all. */
export type CallDeleteInput = { ids: number[] } | { day: string } | { all: true };

export interface TranscriptLine {
  id: number;
  speaker: "agent" | "caller";
  text: string;
  offset_ms: number;
}

export interface CallDetail extends Call {
  transcript: TranscriptLine[];
}

export interface AgentPerformance {
  agent_id: number;
  agent_name: string;
  total_calls: number;
  completed_calls: number;
  avg_duration_seconds: number;
  completion_rate: number;
}

export interface VoiceOverview {
  total_agents: number;
  active_agents: number;
  total_calls: number;
  completed_calls: number;
  avg_duration_seconds: number;
  /** telephony: Exotel · voice_ai: Gemini Live · ai: summaries · whatsapp: follow-ups */
  pipeline: { telephony: boolean; voice_ai: boolean; ai: boolean; whatsapp: boolean };
  performance: AgentPerformance[];
}

export type ExotelHost = "api.exotel.com" | "api.in.exotel.com";

/** Voice Settings → Exotel connection. `source`: "app" saved here, "env" TELEPHONY_* in .env, "none". */
export interface TelephonySettings {
  source: "app" | "env" | "none";
  account_sid: string;
  api_key: string;
  api_host: ExotelHost;
  caller_id: string;
  app_id: string;
  has_token: boolean;
  env_configured: boolean;
  stream_url: string;
  status_callback_url: string;
  outbound_mode: "stream" | "flow";
  voice_ai: boolean;
  voice_models: string[];
}

export interface TelephonySettingsInput {
  account_sid: string;
  api_key: string;
  /** null keeps the token saved in the app. */
  api_token: string | null;
  api_host: ExotelHost;
  caller_id: string;
  app_id: string;
}
