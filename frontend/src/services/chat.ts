import { API_BASE, ApiError, api, getCsrfToken, notifyUnauthorized, toApiError } from "@/services/api";
import type { ChatAttachment, ChatMessage, ChatStatus, Conversation, ConversationDetail } from "@/types/chat";

export const chatApi = {
  status: () => api.get<ChatStatus>("/chat/status").then((r) => r.data),
  list: (q?: string) => api.get<Conversation[]>("/conversations", { params: q ? { q } : {} }).then((r) => r.data),
  get: (id: number) => api.get<ConversationDetail>(`/conversations/${id}`).then((r) => r.data),
  create: (title = "New chat") => api.post<Conversation>("/conversations", { title }).then((r) => r.data),
  rename: (id: number, title: string) => api.patch<Conversation>(`/conversations/${id}`, { title }).then((r) => r.data),
  remove: (id: number) => api.delete(`/conversations/${id}`),
  /** Whether the server can speak replies with the AI voice. */
  voice: () => api.get<{ ai_voice: boolean }>("/chat/voice").then((r) => r.data),
};

/** AI voice audio (WAV) for one piece of a reply. */
export async function fetchSpeech(text: string, signal: AbortSignal): Promise<Blob> {
  const res = await fetch(`${API_BASE}/api/chat/speech`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json", "X-CSRF-Token": getCsrfToken() ?? "" },
    body: JSON.stringify({ text: text.slice(0, 2000) }),
    signal,
  });
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    if (res.status === 401) notifyUnauthorized();
    throw toApiError(res.status, data);
  }
  return res.blob();
}

export interface ChatStreamRequest {
  conversation_id: number | null;
  message?: string;
  attachments?: ChatAttachment[];
  regenerate?: boolean;
  /** Voice conversation: ask for a short reply suited to being read aloud. */
  voice?: boolean;
}

export interface ChatStreamMeta {
  conversation: Conversation;
  user_message: ChatMessage | null;
  assistant_message: ChatMessage;
}

export interface ChatStreamHandlers {
  onMeta: (meta: ChatStreamMeta) => void;
  onDelta: (text: string) => void;
  onDone: (message: ChatMessage | null) => void;
  onError: (error: { code: string; message: string; assistant_message: ChatMessage | null }) => void;
}

/** POST /api/chat and consume the Server-Sent Events stream. Throws ApiError before the stream starts. */
export async function streamChat(body: ChatStreamRequest, handlers: ChatStreamHandlers, signal: AbortSignal) {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/api/chat`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": getCsrfToken() ?? "" },
      body: JSON.stringify(body),
      signal,
    });
  } catch (e) {
    if ((e as Error).name === "AbortError") throw e;
    throw toApiError(0, null);
  }
  if (!res.ok || !res.body) {
    const data = await res.json().catch(() => null);
    if (res.status === 401) notifyUnauthorized();
    throw toApiError(res.status, data);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  const dispatch = (raw: string) => {
    let event = "message";
    const data: string[] = [];
    for (const line of raw.split("\n")) {
      if (line.startsWith("event:")) event = line.slice(6).trim();
      else if (line.startsWith("data:")) data.push(line.slice(5).trimStart());
    }
    if (!data.length) return;
    let payload: unknown;
    try {
      payload = JSON.parse(data.join("\n"));
    } catch {
      return;
    }
    const p = payload as Record<string, unknown>;
    if (event === "meta") handlers.onMeta(p as unknown as ChatStreamMeta);
    else if (event === "delta") handlers.onDelta(String(p.text ?? ""));
    else if (event === "done") handlers.onDone((p.message as ChatMessage) ?? null);
    else if (event === "error")
      handlers.onError({
        code: String(p.code ?? "error"),
        message: String(p.message ?? "The AI provider returned an error."),
        assistant_message: (p.assistant_message as ChatMessage) ?? null,
      });
  };

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");
    let idx: number;
    while ((idx = buffer.indexOf("\n\n")) >= 0) {
      dispatch(buffer.slice(0, idx));
      buffer = buffer.slice(idx + 2);
    }
  }
  if (buffer.trim()) dispatch(buffer);
}

export { ApiError };
