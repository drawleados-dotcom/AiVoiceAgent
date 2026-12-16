import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { ArrowUp, AudioLines, FileText, Mic, Paperclip, Square, X } from "lucide-react";
import {
  checkMic,
  describeSpeechError,
  HELP_TOAST_MS,
  speechCtor,
  type SpeechLang,
  type SpeechRecognitionLike,
} from "@/modules/chat/voice";
import { toast } from "@/stores/toastStore";
import type { ChatAttachment } from "@/types/chat";
import { cn } from "@/utils/cn";
import { formatBytes } from "@/utils/format";

const MAX_FILES = 3;
const MAX_BYTES = 100_000;
const ACCEPT =
  ".txt,.md,.csv,.tsv,.json,.log,.xml,.yaml,.yml,.html,.css,.js,.jsx,.ts,.tsx,.py,.java,.go,.rs,.rb,.php,.sql,.sh,.ini,.toml,.env.example";

interface ComposerProps {
  disabled: boolean;
  placeholder: string;
  streaming: boolean;
  onSend: (text: string, attachments: ChatAttachment[]) => Promise<boolean>;
  onStop: () => void;
  focusKey?: unknown;
  /** Language for voice input and voice conversation. */
  lang: SpeechLang;
  onLangChange: (lang: SpeechLang) => void;
  /** Start a voice conversation (shown when the browser supports speech input). */
  onVoice?: () => void;
}

export function Composer({ disabled, placeholder, streaming, onSend, onStop, focusKey, lang, onLangChange, onVoice }: ComposerProps) {
  const [text, setText] = useState("");
  const [files, setFiles] = useState<ChatAttachment[]>([]);
  const [listening, setListening] = useState(false);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const recRef = useRef<SpeechRecognitionLike | null>(null);
  const baseRef = useRef("");
  const textRef = useRef(text);
  textRef.current = text;
  /** Waiting for the microphone check before dictation starts. */
  const startingRef = useRef(false);
  const Speech = speechCtor();

  const resize = () => {
    const ta = taRef.current;
    if (!ta) return;
    ta.style.height = "auto";
    ta.style.height = `${Math.min(ta.scrollHeight, 200)}px`;
  };

  useEffect(resize, [text]);

  useEffect(() => {
    if (!disabled && window.matchMedia("(pointer: fine)").matches) taRef.current?.focus();
  }, [focusKey, disabled]);

  useEffect(() => () => recRef.current?.stop(), []);

  const canSend = !disabled && !streaming && (text.trim().length > 0 || files.length > 0);

  const submit = async () => {
    if (!canSend) return;
    recRef.current?.stop();
    const sentText = text.trim();
    const sentFiles = files;
    setText("");
    setFiles([]);
    const ok = await onSend(sentText, sentFiles);
    if (!ok) {
      setText(sentText);
      setFiles(sentFiles);
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && window.matchMedia("(pointer: fine)").matches) {
      e.preventDefault();
      void submit();
    }
  };

  const addFiles = async (list: FileList | null) => {
    if (!list) return;
    const next = [...files];
    for (const f of Array.from(list)) {
      if (next.length >= MAX_FILES) {
        toast.error(`Up to ${MAX_FILES} files per message.`);
        break;
      }
      if (f.size > MAX_BYTES) {
        toast.error(`${f.name} is larger than ${formatBytes(MAX_BYTES)}.`);
        continue;
      }
      const content = await f.text();
      if (content.includes("\u0000")) {
        toast.error(`${f.name} is not a text file.`);
        continue;
      }
      next.push({ name: f.name, size: f.size, content });
    }
    setFiles(next);
    if (fileRef.current) fileRef.current.value = "";
  };

  const toggleMic = async () => {
    if (!Speech || startingRef.current) return;
    if (listening) {
      recRef.current?.stop();
      return;
    }
    startingRef.current = true;
    const problem = await checkMic();
    startingRef.current = false;
    if (problem) {
      toast.error(problem, HELP_TOAST_MS);
      return;
    }
    const rec = new Speech();
    rec.lang = lang;
    rec.interimResults = true;
    rec.continuous = true;
    baseRef.current = textRef.current;
    rec.onresult = (e) => {
      let transcript = "";
      for (let i = 0; i < e.results.length; i++) transcript += e.results[i][0].transcript;
      const base = baseRef.current;
      setText(base + (base && !base.endsWith(" ") ? " " : "") + transcript.trim());
    };
    rec.onerror = (e) => {
      if (e.error === "aborted" || e.error === "no-speech") return;
      void describeSpeechError(e.error).then((msg) =>
        msg ? toast.error(msg, HELP_TOAST_MS) : toast.error("Voice input stopped."),
      );
    };
    rec.onend = () => {
      setListening(false);
      recRef.current = null;
    };
    recRef.current = rec;
    rec.start();
    setListening(true);
  };

  const iconBtn =
    "flex h-9 w-9 items-center justify-center rounded-md text-muted transition-colors hover:bg-hover hover:text-ink disabled:pointer-events-none disabled:opacity-40";

  return (
    <div className="shrink-0 bg-white px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2 sm:px-4">
      <div className="mx-auto max-w-3xl">
        <div
          className={cn(
            "rounded-xl border border-line bg-white shadow-xs transition-colors focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/15",
            disabled && "bg-surface",
          )}
        >
          {files.length > 0 && (
            <div className="flex flex-wrap gap-2 px-3 pt-3">
              {files.map((f, i) => (
                <span key={`${f.name}-${i}`} className="flex h-8 max-w-full items-center gap-2 rounded-md border border-line bg-surface pl-2 pr-1 text-xs">
                  <FileText className="h-3.5 w-3.5 shrink-0 text-muted" />
                  <span className="truncate">{f.name}</span>
                  <span className="shrink-0 text-subtle">{formatBytes(f.size)}</span>
                  <button
                    type="button"
                    aria-label={`Remove ${f.name}`}
                    onClick={() => setFiles(files.filter((_, j) => j !== i))}
                    className="flex h-6 w-6 items-center justify-center rounded text-muted hover:bg-hover hover:text-ink"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </span>
              ))}
            </div>
          )}
          <textarea
            ref={taRef}
            rows={1}
            value={text}
            disabled={disabled}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder={placeholder}
            aria-label="Message"
            className="scroll-thin block max-h-[200px] w-full resize-none bg-transparent px-3.5 pb-1 pt-3 text-base leading-relaxed text-ink outline-none placeholder:text-subtle sm:text-[15px]"
          />
          <div className="flex items-center gap-0.5 px-2 pb-2">
            <input ref={fileRef} type="file" accept={ACCEPT} multiple hidden onChange={(e) => void addFiles(e.target.files)} />
            <button type="button" className={iconBtn} disabled={disabled} onClick={() => fileRef.current?.click()} aria-label="Attach text files" title="Attach text files">
              <Paperclip className="h-[18px] w-[18px]" strokeWidth={1.8} />
            </button>
            {Speech && (
              <>
                <button
                  type="button"
                  className={cn(iconBtn, listening && "bg-danger-soft text-danger hover:bg-danger-soft hover:text-danger")}
                  disabled={disabled}
                  onClick={() => void toggleMic()}
                  aria-label={listening ? "Stop voice input" : "Voice input"}
                  aria-pressed={listening}
                  title={listening ? "Stop voice input" : "Voice input"}
                >
                  <Mic className="h-[18px] w-[18px]" strokeWidth={1.8} />
                </button>
                <button
                  type="button"
                  disabled={disabled || listening}
                  onClick={() => onLangChange(lang === "en-IN" ? "ta-IN" : "en-IN")}
                  className="h-7 rounded px-1.5 text-[11px] font-semibold text-muted hover:bg-hover hover:text-ink disabled:opacity-40"
                  title="Voice input language"
                  aria-label={`Voice input language: ${lang === "en-IN" ? "English" : "Tamil"}`}
                >
                  {lang === "en-IN" ? "EN" : "TA"}
                </button>
              </>
            )}
            <div className="flex-1" />
            {Speech && onVoice && !streaming && (
              <button
                type="button"
                disabled={disabled}
                onClick={() => {
                  recRef.current?.stop();
                  onVoice();
                }}
                className="mr-1.5 flex h-9 items-center gap-1.5 rounded-full border border-line px-3 text-sm font-medium text-ink transition-colors hover:bg-hover disabled:pointer-events-none disabled:opacity-40"
                aria-label="Talk to Ai Voice Vision"
                title="Talk to Ai Voice Vision: it answers out loud"
              >
                <AudioLines className="h-4 w-4 text-accent" strokeWidth={2} />
                Talk
              </button>
            )}
            {streaming ? (
              <button
                type="button"
                onClick={onStop}
                aria-label="Stop generating"
                title="Stop generating"
                className="flex h-9 w-9 items-center justify-center rounded-full bg-ink text-white hover:bg-gray-700"
              >
                <Square className="h-3.5 w-3.5" fill="currentColor" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void submit()}
                disabled={!canSend}
                aria-label="Send message"
                title="Send"
                className="flex h-9 w-9 items-center justify-center rounded-full bg-accent text-white transition-colors hover:bg-accent-hover disabled:bg-gray-200 disabled:text-gray-400"
              >
                <ArrowUp className="h-[18px] w-[18px]" strokeWidth={2.2} />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
