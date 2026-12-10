import { api } from "@/services/api";
import type { Call, CallDetail, VoiceAgent, VoiceAgentInput, VoiceOverview } from "@/types/voice";

export const voiceApi = {
  overview: () => api.get<VoiceOverview>("/voice/overview").then((r) => r.data),
  agents: () => api.get<VoiceAgent[]>("/agents").then((r) => r.data),
  createAgent: (input: VoiceAgentInput) => api.post<VoiceAgent>("/agents", input).then((r) => r.data),
  updateAgent: (id: number, input: VoiceAgentInput) => api.put<VoiceAgent>(`/agents/${id}`, input).then((r) => r.data),
  deleteAgent: (id: number) => api.delete(`/agents/${id}`),
  calls: (params: { agent_id?: number; status?: string; direction?: string; with_transcript?: boolean } = {}) =>
    api.get<Call[]>("/calls", { params }).then((r) => r.data),
  call: (id: number) => api.get<CallDetail>(`/calls/${id}`).then((r) => r.data),
};
