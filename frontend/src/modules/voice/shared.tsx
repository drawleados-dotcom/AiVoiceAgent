import { useEffect, useState } from "react";
import { Phone } from "lucide-react";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Notice } from "@/components/ui/Feedback";
import { Field, Input, Select } from "@/components/ui/Form";
import { Modal } from "@/components/ui/Modal";
import { useResource } from "@/hooks/useResource";
import { errorMessage } from "@/services/api";
import { voiceApi } from "@/services/voice";
import { toast } from "@/stores/toastStore";
import type { Call } from "@/types/voice";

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

/** Calls that are still being set up or talking: lists refresh while any is live. */
export const isLiveCall = (c: Call) => c.status === "queued" || c.status === "ringing" || c.status === "in_progress";

const FOLLOWUP: Record<string, { label: string; tone: BadgeTone }> = {
  sent: { label: "WhatsApp sent", tone: "success" },
  failed: { label: "WhatsApp failed", tone: "danger" },
  pending: { label: "WhatsApp pending", tone: "neutral" },
};

/** WhatsApp follow-up after the call; skipped follow-ups show nothing. */
export function FollowupBadge({ call }: { call: Pick<Call, "followup_status" | "followup_detail"> }) {
  const f = call.followup_status ? FOLLOWUP[call.followup_status] : undefined;
  if (!f) return null;
  return (
    <span title={call.followup_detail ?? undefined}>
      <Badge tone={f.tone}>{f.label}</Badge>
    </span>
  );
}

/** Choose an agent and a number; the agent phones it through Exotel. */
export function PlaceCallModal({
  open,
  onClose,
  onPlaced,
  number = "",
  title = "New call",
}: {
  open: boolean;
  onClose: () => void;
  onPlaced?: (c: Call) => void;
  number?: string;
  title?: string;
}) {
  const agents = useResource(() => (open ? voiceApi.agents() : Promise.resolve([])), [open]);
  const [agentId, setAgentId] = useState("");
  const [to, setTo] = useState(number);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ready = (agents.data ?? []).filter((a) => a.is_active && a.outbound_enabled);

  useEffect(() => {
    if (open) {
      setTo(number);
      setError(null);
    }
  }, [open, number]);

  useEffect(() => {
    if (open && ready.length && !ready.some((a) => String(a.id) === agentId)) setAgentId(String(ready[0].id));
  }, [open, ready, agentId]);

  const call = async () => {
    if (!agentId) return;
    if (to.replace(/\D/g, "").length < 8) {
      setError("Enter a phone number, e.g. +91 98765 43210.");
      return;
    }
    setBusy(true);
    try {
      const placed = await voiceApi.placeCall(Number(agentId), to.trim());
      toast.success(`Calling ${placed.to_number}`);
      onPlaced?.(placed);
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" icon={Phone} loading={busy} disabled={!agentId} onClick={() => void call()}>
            Call
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {agents.data && !ready.length ? (
          <Notice tone="warning">No agent can make calls yet. Turn on an agent and its outgoing calls in Voice Agents.</Notice>
        ) : (
          <Field label="Agent">
            {(id) => (
              <Select id={id} value={agentId} onChange={(e) => setAgentId(e.target.value)}>
                {ready.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} · {languageLabel(a.language)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        )}
        <Field label="Phone number" error={error} hint="10-digit numbers get the default country code from Voice Settings.">
          {(id) => (
            <Input
              id={id}
              value={to}
              onChange={(e) => {
                setTo(e.target.value);
                setError(null);
              }}
              placeholder="+91 98765 43210"
              inputMode="tel"
              autoComplete="off"
              maxLength={40}
              autoFocus={!number}
            />
          )}
        </Field>
      </div>
    </Modal>
  );
}
