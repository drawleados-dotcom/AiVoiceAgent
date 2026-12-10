import { memo, useState } from "react";
import { Check, Copy, FileText, RotateCcw, Sparkles } from "lucide-react";
import { Markdown } from "@/modules/chat/Markdown";
import type { ChatMessage } from "@/types/chat";
import { copyText } from "@/utils/clipboard";
import { formatBytes, formatDateTime, formatTime } from "@/utils/format";

function TypingDots() {
  return (
    <div className="flex h-7 items-center gap-1" aria-label="Generating response">
      <span className="typing-dot h-1.5 w-1.5 rounded-full bg-gray-400" />
      <span className="typing-dot h-1.5 w-1.5 rounded-full bg-gray-400" />
      <span className="typing-dot h-1.5 w-1.5 rounded-full bg-gray-400" />
    </div>
  );
}

const actionBtn = "flex h-8 w-8 items-center justify-center rounded-md text-muted hover:bg-hover hover:text-ink";

export const MessageItem = memo(function MessageItem({
  message,
  canRegenerate,
  onRegenerate,
}: {
  message: ChatMessage;
  canRegenerate: boolean;
  onRegenerate: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    if (await copyText(message.content)) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    }
  };

  if (message.role === "user") {
    return (
      <div className="flex flex-col items-end gap-1.5">
        {message.attachments.length > 0 && (
          <div className="flex max-w-[85%] flex-wrap justify-end gap-1.5">
            {message.attachments.map((a, i) => (
              <span key={i} className="flex h-8 max-w-full items-center gap-2 rounded-md border border-line bg-white px-2 text-xs">
                <FileText className="h-3.5 w-3.5 shrink-0 text-muted" />
                <span className="truncate">{a.name}</span>
                <span className="shrink-0 text-subtle">{formatBytes(a.size ?? 0)}</span>
              </span>
            ))}
          </div>
        )}
        {message.content && (
          <div className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-surface px-4 py-2.5 text-[15px] leading-relaxed text-ink">
            {message.content}
          </div>
        )}
        <div className="flex items-center gap-0.5">
          {message.content && (
            <button type="button" onClick={copy} className={actionBtn} aria-label="Copy message" title="Copy">
              {copied ? <Check className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5" />}
            </button>
          )}
          <time className="px-1 text-[11px] text-subtle" dateTime={message.created_at} title={formatDateTime(message.created_at)}>
            {formatTime(message.created_at)}
          </time>
        </div>
      </div>
    );
  }

  const streaming = message.status === "streaming";
  return (
    <div className="flex gap-3">
      <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-line bg-white text-accent">
        <Sparkles className="h-3.5 w-3.5" />
      </div>
      <div className="min-w-0 flex-1 pt-0.5">
        {streaming && !message.content ? <TypingDots /> : message.content ? <Markdown content={message.content} /> : null}
        {message.status === "stopped" && <div className="mt-2 text-xs text-muted">Response stopped</div>}
        {message.status === "error" && (
          <div className="mt-2 rounded-md border border-red-200 bg-danger-soft px-3 py-2 text-sm text-danger" role="alert">
            {message.error || "The AI provider returned an error."}
          </div>
        )}
        {!streaming && (
          <div className="mt-1 flex items-center gap-0.5">
            {message.content && (
              <button type="button" onClick={copy} className={actionBtn} aria-label="Copy response" title="Copy">
                {copied ? <Check className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5" />}
              </button>
            )}
            {canRegenerate && (
              <button type="button" onClick={onRegenerate} className={actionBtn} aria-label="Regenerate response" title="Regenerate">
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            )}
            <time className="ml-1 truncate text-[11px] text-subtle" dateTime={message.created_at} title={formatDateTime(message.created_at)}>
              {formatTime(message.created_at)}
              {message.model ? ` · ${message.model}` : ""}
            </time>
          </div>
        )}
      </div>
    </div>
  );
});
