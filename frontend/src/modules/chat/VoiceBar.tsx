import { AudioLines, Loader2, Mic, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import type { VoiceChat } from "@/modules/chat/useVoiceChat";
import type { SpeechLang } from "@/modules/chat/voice";
import { cn } from "@/utils/cn";

const TEXT: Record<Exclude<VoiceChat["phase"], "off">, { title: string; hint: string; action: string }> = {
  listening: { title: "Listening…", hint: "Speak now. I'll answer when you pause.", action: "Done talking" },
  thinking: { title: "Thinking…", hint: "", action: "Stop and talk again" },
  speaking: { title: "Speaking…", hint: "Tap to interrupt.", action: "Interrupt and talk" },
  paused: { title: "Tap the mic to talk", hint: "", action: "Talk" },
};

/** Takes the composer's place during a voice conversation. */
export function VoiceBar({ voice, lang, onLangChange }: { voice: VoiceChat; lang: SpeechLang; onLangChange: (l: SpeechLang) => void }) {
  if (voice.phase === "off") return null;
  const t = TEXT[voice.phase];
  const sub = voice.phase === "listening" || voice.phase === "thinking" ? voice.heard || t.hint : t.hint;
  const Icon = voice.phase === "thinking" ? Loader2 : voice.phase === "speaking" ? AudioLines : Mic;

  return (
    <div className="shrink-0 bg-white px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2 sm:px-4">
      <div className="mx-auto max-w-3xl">
        <div className="flex items-center gap-3 rounded-xl border border-accent/40 bg-white px-3 py-3 shadow-xs ring-2 ring-accent/10">
          <button
            type="button"
            onClick={voice.tap}
            aria-label={t.action}
            title={t.action}
            className={cn(
              "relative flex h-12 w-12 shrink-0 items-center justify-center rounded-full transition-colors",
              voice.phase === "paused" ? "border border-line bg-surface text-ink hover:bg-hover" : "bg-accent text-white hover:bg-accent-hover",
              voice.phase === "thinking" && "bg-accent/15 text-accent hover:bg-accent/25",
            )}
          >
            {voice.phase === "listening" && <span className="absolute inset-0 animate-ping rounded-full bg-accent/30" aria-hidden />}
            <Icon className={cn("relative h-5 w-5", voice.phase === "thinking" && "animate-spin", voice.phase === "speaking" && "animate-pulse")} />
          </button>

          <div className="min-w-0 flex-1" aria-live="polite">
            <div className="text-sm font-medium text-ink">{t.title}</div>
            <div className="truncate text-xs text-muted">
              {sub}
              {voice.browserVoice && voice.phase !== "listening" && <span className="text-subtle">{sub ? " · " : ""}Browser voice</span>}
            </div>
          </div>

          <button
            type="button"
            onClick={() => onLangChange(lang === "en-IN" ? "ta-IN" : "en-IN")}
            className="h-8 shrink-0 rounded px-2 text-xs font-semibold text-muted hover:bg-hover hover:text-ink"
            title="Language you speak"
            aria-label={`Language: ${lang === "en-IN" ? "English" : "Tamil"}`}
          >
            {lang === "en-IN" ? "EN" : "TA"}
          </button>
          <Button size="sm" icon={X} onClick={voice.end}>
            End
          </Button>
        </div>
      </div>
    </div>
  );
}
