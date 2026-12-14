export interface AgentConfig {
  name: string; description: string; provider: string; model: string; instructions: string;
  greeting: string; language: string; voice: string; active: boolean;
  functions: { name: string; description: string; enabled: boolean; operation: string; parameters: Record<string, string>; require_approval: true }[];
  knowledge: { business_information: string; instructions: string; memory_enabled: boolean };
  speech: { provider: string; tone: string; response_behaviour: string; interruptions: boolean };
  transcription: { input: boolean; output: boolean };
  calls: { max_duration_seconds: number; silence_timeout_seconds: number; estimated_cost_per_minute: number | null; currency: string };
  security: { fallback_provider: string; redact_sensitive_data: boolean };
  extraction: { enabled: boolean; fields: string[] };
  memory: { retention_days: number; save_summary: boolean };
}
export interface Agent { id: number; config: AgentConfig; updated_at: string }
export interface Message { role: "user" | "assistant"; content: string }
export interface Capabilities {
  defaults: AgentConfig; audio: boolean; live_models: string[]; limitations: string[];
  providers: { id: string; label: string; configured: boolean; model: string }[];
}
export interface Run { id: number; kind: string; data: unknown; created_at: string }
