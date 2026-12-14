import { api } from "@/services/api";
import type { ManagedUser, ManagedUserCreate, ManagedUserUpdate, Role } from "@/types/auth";

/** Team account management (requires `users.manage`). */
export const usersAdminApi = {
  roles: () => api.get<Role[]>("/admin/roles").then((r) => r.data),
  list: () => api.get<ManagedUser[]>("/admin/users").then((r) => r.data),
  create: (data: ManagedUserCreate) => api.post<ManagedUser>("/admin/users", data).then((r) => r.data),
  update: (id: number, data: ManagedUserUpdate) => api.patch<ManagedUser>(`/admin/users/${id}`, data).then((r) => r.data),
  resetPassword: (id: number, temporary_password: string) =>
    api.post<ManagedUser>(`/admin/users/${id}/reset-password`, { temporary_password }).then((r) => r.data),
  remove: (id: number) => api.delete(`/admin/users/${id}`),
};
