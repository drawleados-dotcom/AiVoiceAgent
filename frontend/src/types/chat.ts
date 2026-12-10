export interface Conversation {
  id: number;
  title: string;
  created_at: string;
  updated_at: string;
  last_message_at: string;
}

export type ChatMessageStatus = "complete" | "streaming" | "stopped" | "error";

export interface ChatMessage {
  id: number;
  conversation_id: number;
  role: "user" | "assistant";
  content: string;
  status: ChatMessageStatus;
  provider: string | null;
  model: string | null;
  attachments: { name: string; size: number }[];
  error: string | null;
  created_at: string;
}

export interface ConversationDetail extends Conversation {
  messages: ChatMessage[];
}

export interface ChatStatus {
  configured: boolean;
  provider: string | null;
  label: string | null;
  model: string | null;
}

export interface ChatAttachment {
  name: string;
  size: number;
  content: string;
}
