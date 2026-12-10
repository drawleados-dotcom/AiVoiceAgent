export interface Role {
  name: string;
  label: string;
  permissions: string[];
}

export interface NotificationPrefs {
  os_approvals: boolean;
  whatsapp_messages: boolean;
  task_assignments: boolean;
  call_events: boolean;
}

export interface User {
  id: number;
  email: string;
  name: string;
  role: Role;
  must_change_password: boolean;
  has_password: boolean;
  google_linked: boolean;
  google_email: string | null;
  avatar_url: string | null;
  last_login_at: string | null;
  notification_prefs: NotificationPrefs;
}

export interface UserBrief {
  id: number;
  name: string;
  email: string;
}

export interface AuthPayload {
  user: User;
  csrf_token: string;
  expires_at: string;
}

export interface AuthProviders {
  password: boolean;
  google: {
    enabled: boolean;
    client_id: string | null;
    ux_mode: "popup" | "redirect";
    login_uri: string | null;
  };
}

export interface SessionInfo {
  id: number;
  auth_method: string;
  ip_address: string | null;
  user_agent: string | null;
  created_at: string;
  last_seen_at: string;
  expires_at: string;
  current: boolean;
}
