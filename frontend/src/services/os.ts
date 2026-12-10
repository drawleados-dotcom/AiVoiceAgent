import { api } from "@/services/api";
import type { OsAction, OsActionType, OsConnection, OsConnectionInput, OsLog, OsMethod, OsOverview } from "@/types/os";

export const osApi = {
  overview: () => api.get<OsOverview>("/os/overview").then((r) => r.data),
  connections: () => api.get<OsConnection[]>("/os/connections").then((r) => r.data),
  createConnection: (input: OsConnectionInput) => api.post<OsConnection>("/os/connections", input).then((r) => r.data),
  updateConnection: (id: number, input: OsConnectionInput) =>
    api.put<OsConnection>(`/os/connections/${id}`, input).then((r) => r.data),
  deleteConnection: (id: number) => api.delete(`/os/connections/${id}`),
  check: (id: number) => api.post<OsConnection>(`/os/connections/${id}/check`).then((r) => r.data),
  sync: (id: number) => api.post<OsConnection>(`/os/connections/${id}/sync`).then((r) => r.data),
  activity: (connection_id?: number) =>
    api.get<OsLog[]>("/os/activity", { params: connection_id ? { connection_id } : {} }).then((r) => r.data),
  actions: (status?: string) => api.get<OsAction[]>("/os/actions", { params: status ? { status } : {} }).then((r) => r.data),
  createAction: (input: {
    connection_id: number;
    title: string;
    action_type: OsActionType;
    method: OsMethod;
    path: string;
    payload: unknown;
  }) => api.post<OsAction>("/os/actions", input).then((r) => r.data),
  aiPlan: (connection_id: number, instruction: string) =>
    api.post<OsAction>("/os/actions/ai-plan", { connection_id, instruction }).then((r) => r.data),
  approve: (id: number, confirm: boolean, confirm_text?: string) =>
    api.post<OsAction>(`/os/actions/${id}/approve`, { confirm, confirm_text }).then((r) => r.data),
  reject: (id: number) => api.post<OsAction>(`/os/actions/${id}/reject`).then((r) => r.data),
};
