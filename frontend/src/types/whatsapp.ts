export interface WaContact {
  id: number;
  wa_id: string;
  name: string;
  notes: string;
  tags: string[];
  created_at: string;
  conversation_id: number | null;
}

export interface WaContactInput {
  wa_id: string;
  name: string;
  notes: string;
  tags: string[];
}

export type WaMessageStatus = "received" | "sending" | "sent" | "delivered" | "read" | "failed";

export interface WaMessage {
  id: number;
  conversation_id: number;
  direction: "inbound" | "outbound";
  msg_type: string;
  body: string;
  status: WaMessageStatus;
  error: string | null;
  is_automated: boolean;
  sent_by_user_id: number | null;
  created_at: string;
  status_updated_at: string | null;
}

export interface WaConversation {
  id: number;
  contact: WaContact;
  status: "open" | "closed";
  assigned_user_id: number | null;
  assigned_user_name: string | null;
  ai_reply_enabled: boolean;
  unread_count: number;
  last_message_at: string | null;
  last_message_preview: string;
  within_service_window: boolean;
}

export interface WaConversationDetail extends WaConversation {
  messages: WaMessage[];
}

export interface WaTemplateInput {
  name: string;
  language: string;
  category: "marketing" | "utility" | "authentication";
  header: string;
  body: string;
  footer: string;
  status: "draft" | "approved";
}

export interface WaTemplate extends WaTemplateInput {
  id: number;
  created_at: string;
  updated_at: string;
}

export interface WaRuleInput {
  name: string;
  trigger_type: "keyword" | "any" | "first_message";
  match_type: "contains" | "exact" | "starts_with";
  keywords: string[];
  /** "call": the voice agent in call_agent_id phones the contact. */
  response_type: "text" | "ai" | "call";
  response_text: string;
  call_agent_id: number | null;
  is_active: boolean;
  priority: number;
}

export interface WaRule extends WaRuleInput {
  id: number;
  created_at: string;
}

export interface WaStatus {
  state: "not_configured" | "unverified" | "connected" | "error";
  config: Record<string, boolean>;
  can_send: boolean;
  can_receive: boolean;
  verified_at: string | null;
  display_phone_number: string | null;
  verified_name: string | null;
  last_error: string | null;
  webhook_url: string;
  api_version: string;
}

export interface ActivityItem {
  id: number;
  module: string;
  action: string;
  summary: string;
  entity_type: string | null;
  entity_id: number | null;
  user_id: number | null;
  created_at: string;
}
