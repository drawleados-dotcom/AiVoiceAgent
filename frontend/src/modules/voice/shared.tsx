import { Badge, type BadgeTone } from "@/components/ui/Badge";

const CALL_TONES: Record<string, BadgeTone> = {
  completed: "success",
  in_progress: "accent",
  ringing: "accent",
  queued: "neutral",
  failed: "danger",
  busy: "danger",
  no_answer: "warning",
};

export function CallStatusBadge({ status }: { status: string }) {
  return <Badge tone={CALL_TONES[status] ?? "neutral"}>{status.replace(/_/g, " ")}</Badge>;
}

export const languageLabel = (l: string) => (l === "ta" ? "Tamil" : "English");
