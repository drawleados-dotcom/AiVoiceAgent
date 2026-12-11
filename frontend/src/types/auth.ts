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
  /** Set once the user confirms the email with a one-time code. */
  email_verified_at: string | null;
  /** Optional sign-in ID; the user can sign in with it or with the email. */
  username: string | null;
  name: string;
  role: Role;
  must_change_password: boolean;
  has_password: boolean;
  password_changed_at: string | null;
  google_linked: boolean;
  google_email: string | null;
  avatar_url: string | null;
  last_login_at: string | null;
  created_at: string;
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

export interface EmailCodeInfo {
  email: string;
  expires_at: string;
  resend_after_seconds: number;
  /** "log": development server without SMTP; the code is printed in the backend log. */
  delivery: "email" | "log";
}

export interface SignInEntry {
  id: number;
  auth_method: string;
  ip_address: string | null;
  user_agent: string | null;
  created_at: string;
  last_seen_at: string;
  status: "active" | "signed_out" | "expired";
  current: boolean;
}

export interface AccountEvent {
  id: number;
  action: string;
  summary: string;
  created_at: string;
}

export interface SecurityActivity {
  sign_ins: SignInEntry[];
  events: AccountEvent[];
}

/** An account as seen in User ID management (Super Admin). */
export interface ManagedUser {
  id: number;
  email: string;
  email_verified: boolean;
  username: string | null;
  name: string;
  role: Role;
  is_active: boolean;
  has_password: boolean;
  must_change_password: boolean;
  google_linked: boolean;
  last_login_at: string | null;
  created_at: string;
  is_bootstrap_admin: boolean;
}

export interface ManagedUserCreate {
  email: string;
  name: string;
  username: string | null;
  role: string;
  temporary_password: string;
}

export type ManagedUserUpdate = Partial<{
  name: string;
  username: string | null;
  role: string;
  is_active: boolean;
}>;
