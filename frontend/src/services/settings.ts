import { api } from "@/services/api";
import type {
  AiProviderStatus,
  AllSettings,
  IntegrationStatus,
  NotificationList,
} from "@/types/settings";

export const settingsApi = {
  all: () => api.get<AllSettings>("/settings").then((r) => r.data),
  update: <K extends keyof AllSettings>(section: K, value: AllSettings[K]) =>
    api.put<AllSettings[K]>(`/settings/${section}`, value).then((r) => r.data),
  aiProviders: () => api.get<AiProviderStatus[]>("/settings/ai/providers").then((r) => r.data),
  testAi: () =>
    api.post<{ ok: boolean; provider: string; model: string; reply: string }>("/settings/ai/test").then((r) => r.data),
  integrations: () => api.get<IntegrationStatus[]>("/settings/integrations").then((r) => r.data),
};

export const notificationsApi = {
  list: () => api.get<NotificationList>("/notifications").then((r) => r.data),
  markRead: (id: number) => api.post(`/notifications/${id}/read`),
  markAllRead: () => api.post("/notifications/read-all"),
};
