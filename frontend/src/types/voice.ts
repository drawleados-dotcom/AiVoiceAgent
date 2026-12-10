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
  has_transcript: boolean;
}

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
  pipeline: { stt: boolean; ai: boolean; tts: boolean; telephony: boolean };
  performance: AgentPerformance[];
}
