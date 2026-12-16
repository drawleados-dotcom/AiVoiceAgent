import { api } from "@/services/api";
import type { Call, CallDeleteInput, CallDetail, TelephonySettings, TelephonySettingsInput, VoiceAgent, VoiceAgentInput, VoiceOverview } from "@/types/voice";

export const voiceApi = {
  overview: () => api.get<VoiceOverview>("/voice/overview").then((r) => r.data),
  agents: () => api.get<VoiceAgent[]>("/agents").then((r) => r.data),
  createAgent: (input: VoiceAgentInput) => api.post<VoiceAgent>("/agents", input).then((r) => r.data),
  updateAgent: (id: number, input: VoiceAgentInput) => api.put<VoiceAgent>(`/agents/${id}`, input).then((r) => r.data),
  deleteAgent: (id: number) => api.delete(`/agents/${id}`),
  calls: (params: { agent_id?: number; status?: string; direction?: string; with_transcript?: boolean } = {}) =>
    api.get<Call[]>("/calls", { params }).then((r) => r.data),
  call: (id: number) => api.get<CallDetail>(`/calls/${id}`).then((r) => r.data),
  /** Calls on a day (YYYY-MM-DD, app timezone), or in the whole history. */
  countCalls: (day?: string) =>
    api.get<{ deletable: number; in_progress: number }>("/calls/count", { params: { day } }).then((r) => r.data),
  /** Calls still in progress are skipped. */
  deleteCalls: (input: CallDeleteInput) => api.post<{ deleted: number; skipped: number }>("/calls/delete", input).then((r) => r.data),
  /** The agent phones this number through Exotel. */
  placeCall: (agent_id: number, to_number: string) => api.post<Call>("/calls", { agent_id, to_number }).then((r) => r.data),

  telephony: () => api.get<TelephonySettings>("/voice/telephony").then((r) => r.data),
  saveTelephony: (value: TelephonySettingsInput) => api.put<TelephonySettings>("/voice/telephony", value).then((r) => r.data),
  removeTelephony: () => api.delete<TelephonySettings>("/voice/telephony").then((r) => r.data),
  /** Checks the credentials with Exotel without saving them. */
  testTelephony: (value: TelephonySettingsInput) =>
    api.post<{ ok: boolean; message: string }>("/voice/telephony/test", value).then((r) => r.data),
};
