export type OsAuthType = "none" | "api_key" | "bearer" | "basic";
export type OsMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
export type OsActionType =
  | "read_dashboard"
  | "get_report"
  | "check_status"
  | "view_records"
  | "create_task"
  | "trigger_automation"
  | "api_call";

export interface OsPermissions {
  read: boolean;
  create: boolean;
  update: boolean;
  delete: boolean;
  automation: boolean;
}

export interface OsCredentialsInput {
  api_key?: string;
  token?: string;
  username?: string;
  password?: string;
}

export interface OsConnectionInput {
  name: string;
  base_url: string;
  category: string;
  description: string;
  api_notes: string;
  auth_type: OsAuthType;
  auth_header_name: string;
  credentials: OsCredentialsInput | null;
  health_path: string;
  sync_path: string;
  permissions: OsPermissions;
  is_active: boolean;
}

export interface OsConnection {
  id: number;
  name: string;
  base_url: string;
  category: string;
  description: string;
  api_notes: string;
  auth_type: OsAuthType;
  auth_header_name: string;
  has_credentials: boolean;
  health_path: string;
  sync_path: string;
  status: "unknown" | "healthy" | "degraded" | "down";
  last_checked_at: string | null;
  last_latency_ms: number | null;
  last_error: string | null;
  sync_status: "never" | "ok" | "failed";
  last_synced_at: string | null;
  permissions: OsPermissions;
  is_active: boolean;
  created_at: string;
}

export interface OsAction {
  id: number;
  connection_id: number;
  connection_name: string | null;
  title: string;
  action_type: OsActionType;
  method: OsMethod;
  path: string;
  payload: unknown;
  source: "manual" | "ai";
  instruction: string | null;
  status: "pending" | "approved" | "rejected" | "executed" | "failed";
  requires_approval: boolean;
  requested_by: number | null;
  reviewed_by: number | null;
  reviewed_at: string | null;
  executed_at: string | null;
  response_status: number | null;
  response_body: string | null;
  error: string | null;
  created_at: string;
}

export interface OsLog {
  id: number;
  connection_id: number | null;
  connection_name: string;
  action_id: number | null;
  event: string;
  detail: string;
  success: boolean;
  user_id: number | null;
  created_at: string;
}

export interface OsOverview {
  total: number;
  healthy: number;
  down: number;
  unknown: number;
  pending_approvals: number;
  executed_24h: number;
}
