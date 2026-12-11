import { api } from "@/services/api";
import type {
  AuthPayload,
  AuthProviders,
  EmailCodeInfo,
  NotificationPrefs,
  SecurityActivity,
  SessionInfo,
  User,
  UserBrief,
} from "@/types/auth";

export const authApi = {
  providers: () => api.get<AuthProviders>("/auth/providers").then((r) => r.data),
  me: () => api.get<AuthPayload>("/auth/me", { skipAuthHandler: true }).then((r) => r.data),
  /** `identifier` is an email address or a User ID. */
  login: (identifier: string, password: string) =>
    api.post<AuthPayload>("/auth/login", { identifier, password }, { skipAuthHandler: true }).then((r) => r.data),
  google: (credential: string) =>
    api.post<AuthPayload>("/auth/google", { credential }, { skipAuthHandler: true }).then((r) => r.data),
  logout: () => api.post("/auth/logout", null, { skipAuthHandler: true }),
  refresh: () => api.post<AuthPayload>("/auth/refresh").then((r) => r.data),
  changePassword: (current_password: string | null, new_password: string) =>
    api.post<AuthPayload>("/auth/change-password", { current_password, new_password }).then((r) => r.data),
  updateProfile: (name: string) => api.put<User>("/auth/profile", { name }).then((r) => r.data),
  updateUsername: (username: string | null, current_password: string | null) =>
    api.put<User>("/auth/username", { username, current_password }).then((r) => r.data),
  /** No `email`: verify the current address. Another address: change to it once verified. */
  sendEmailCode: (email: string | null, current_password: string | null) =>
    api.post<EmailCodeInfo>("/auth/email/send-code", { email, current_password }).then((r) => r.data),
  verifyEmailCode: (code: string) => api.post<User>("/auth/email/verify", { code }).then((r) => r.data),
  updateNotificationPrefs: (prefs: NotificationPrefs) =>
    api.put<User>("/auth/notification-preferences", prefs).then((r) => r.data),
  sessions: () => api.get<SessionInfo[]>("/auth/sessions").then((r) => r.data),
  revokeSession: (id: number) => api.delete(`/auth/sessions/${id}`),
  revokeOtherSessions: () => api.post("/auth/sessions/revoke-others"),
  securityActivity: () => api.get<SecurityActivity>("/auth/security-activity").then((r) => r.data),
  linkGoogle: (credential: string) => api.post<User>("/auth/google/link", { credential }).then((r) => r.data),
  unlinkGoogle: () => api.delete<User>("/auth/google/link").then((r) => r.data),
  users: () => api.get<UserBrief[]>("/users").then((r) => r.data),
};
