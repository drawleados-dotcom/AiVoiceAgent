import { api } from "@/services/api";
import type {
  ActivityItem,
  WaContact,
  WaContactInput,
  WaConversation,
  WaConversationDetail,
  WaMessage,
  WaRule,
  WaRuleInput,
  WaStatus,
  WaTemplate,
  WaTemplateInput,
} from "@/types/whatsapp";
import type { Call } from "@/types/voice";

export const waApi = {
  status: () => api.get<WaStatus>("/whatsapp/status").then((r) => r.data),
  verify: () => api.post<WaStatus>("/whatsapp/status/verify").then((r) => r.data),

  conversations: (params: { q?: string; status?: string; assigned?: string } = {}) =>
    api.get<WaConversation[]>("/whatsapp/conversations", { params }).then((r) => r.data),
  conversation: (id: number) => api.get<WaConversationDetail>(`/whatsapp/conversations/${id}`).then((r) => r.data),
  updateConversation: (id: number, patch: Partial<Pick<WaConversation, "status" | "assigned_user_id" | "ai_reply_enabled">>) =>
    api.patch<WaConversation>(`/whatsapp/conversations/${id}`, patch).then((r) => r.data),
  conversationActivity: (id: number) =>
    api.get<ActivityItem[]>(`/whatsapp/conversations/${id}/activity`).then((r) => r.data),
  /** Voice calls with this contact, matched by phone number. */
  conversationCalls: (id: number) => api.get<Call[]>(`/whatsapp/conversations/${id}/calls`).then((r) => r.data),
  send: (body: { conversation_id?: number; contact_id?: number; body?: string; template_id?: number }) =>
    api.post<WaMessage>("/whatsapp/messages", body).then((r) => r.data),

  contacts: (q?: string) => api.get<WaContact[]>("/whatsapp/contacts", { params: q ? { q } : {} }).then((r) => r.data),
  createContact: (input: WaContactInput) => api.post<WaContact>("/whatsapp/contacts", input).then((r) => r.data),
  updateContact: (id: number, input: WaContactInput) => api.put<WaContact>(`/whatsapp/contacts/${id}`, input).then((r) => r.data),
  deleteContact: (id: number) => api.delete(`/whatsapp/contacts/${id}`),

  templates: () => api.get<WaTemplate[]>("/whatsapp/templates").then((r) => r.data),
  createTemplate: (input: WaTemplateInput) => api.post<WaTemplate>("/whatsapp/templates", input).then((r) => r.data),
  updateTemplate: (id: number, input: WaTemplateInput) => api.put<WaTemplate>(`/whatsapp/templates/${id}`, input).then((r) => r.data),
  deleteTemplate: (id: number) => api.delete(`/whatsapp/templates/${id}`),

  rules: () => api.get<WaRule[]>("/whatsapp/rules").then((r) => r.data),
  createRule: (input: WaRuleInput) => api.post<WaRule>("/whatsapp/rules", input).then((r) => r.data),
  updateRule: (id: number, input: WaRuleInput) => api.put<WaRule>(`/whatsapp/rules/${id}`, input).then((r) => r.data),
  deleteRule: (id: number) => api.delete(`/whatsapp/rules/${id}`),

  activity: () => api.get<ActivityItem[]>("/whatsapp/activity").then((r) => r.data),
};
