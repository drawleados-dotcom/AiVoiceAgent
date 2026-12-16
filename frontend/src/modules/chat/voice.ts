/** Browser speech helpers for AI Chat: speech recognition (listening) and a queue that reads
 * a streamed reply aloud, sentence by sentence, with the AI voice or the browser's voice. */

export type SpeechLang = "en-IN" | "ta-IN";

export interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
}

type SpeechCtor = new () => SpeechRecognitionLike;

export function speechCtor(): SpeechCtor | null {
  const w = window as unknown as { SpeechRecognition?: SpeechCtor; webkitSpeechRecognition?: SpeechCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/** How long a toast that tells the user what to change stays up. */
export const HELP_TOAST_MS = 15_000;

type MicProblem = "insecure" | "embedded" | "blocked" | "dismissed" | "refused" | "system" | "no-device" | "busy";

async function micPermission(): Promise<PermissionState | null> {
  try {
    return (await navigator.permissions.query({ name: "microphone" as PermissionName })).state;
  } catch {
    return null;
  }
}

/** False when the page sits in a frame that may not use the microphone. */
function micAllowedInFrame(): boolean {
  type Policy = { allowsFeature: (feature: string) => boolean };
  const d = document as unknown as { permissionsPolicy?: Policy; featurePolicy?: Policy };
  const policy = d.permissionsPolicy ?? d.featurePolicy;
  return policy ? policy.allowsFeature("microphone") : true;
}

async function findMicProblem(probe: boolean): Promise<MicProblem | null> {
  if (!window.isSecureContext) return "insecure";
  if (!micAllowedInFrame()) return "embedded";
  if (!probe && (await micPermission()) === "granted") return null;
  if (!navigator.mediaDevices?.getUserMedia) return null;
  try {
    // Shows the browser's permission prompt if the user hasn't answered it yet.
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach((t) => t.stop());
    return null;
  } catch (e) {
    const name = e instanceof DOMException ? e.name : "";
    if (name === "NotFoundError" || name === "OverconstrainedError") return "no-device";
    if (name === "NotReadableError" || name === "AbortError") return "busy";
    if (name !== "NotAllowedError" && name !== "SecurityError") return null;
    // Chrome/Edge say "Permission denied by system" when the OS privacy settings block the
    // browser, and "Permission dismissed" when the prompt was closed without an answer.
    const message = (e as Error).message;
    if (/system/i.test(message)) return "system";
    if (/dismiss/i.test(message)) return "dismissed";
    const state = await micPermission();
    if (state === "prompt") return "dismissed";
    return state === "granted" ? "refused" : "blocked";
  }
}

function micProblemMessage(problem: MicProblem): string {
  const ua = navigator.userAgent;
  switch (problem) {
    case "insecure":
      return "The microphone only works when Ai Voice Vision is opened over https.";
    case "embedded":
      return "This window isn't allowed to use the microphone. Open Ai Voice Vision in its own Chrome or Edge tab.";
    case "blocked":
      return "The microphone is blocked for this site. Click the icon to the left of the web address, set Microphone to Allow, then try again.";
    case "dismissed":
      return "Ai Voice Vision needs your microphone to hear you. Try again and choose Allow when the browser asks. If it doesn't ask, click the icon to the left of the web address and set Microphone to Allow.";
    case "refused":
      return "The browser refused the microphone. Reload the page and try again.";
    case "system":
      if (/Windows/i.test(ua))
        return "Windows is blocking the microphone. Open Settings → Privacy & security → Microphone, turn on microphone access and “Let desktop apps access your microphone”, then try again.";
      if (/Mac OS X|Macintosh/i.test(ua) && !/Mobile/i.test(ua))
        return "macOS is blocking the microphone. Open System Settings → Privacy & Security → Microphone, turn on your browser, then try again.";
      return "Your device is blocking the browser from using the microphone. Allow it in the device's privacy settings, then try again.";
    case "no-device":
      return "No microphone was found. Connect one and try again.";
    case "busy":
      return "The microphone couldn't start. It may be in use by another app: close that app and try again.";
  }
}

/** Ask for the microphone (the browser prompts the first time). Returns what the user must fix,
 * or null when it can be used. `probe` opens it even when the site already has permission, to
 * find a block outside the browser. */
export async function checkMic(probe = false): Promise<string | null> {
  const problem = await findMicProblem(probe);
  return problem ? micProblemMessage(problem) : null;
}

const SPEECH_ERRORS: Record<string, string> = {
  "not-allowed": "This browser won't run speech recognition. Open Ai Voice Vision in Chrome or Edge to talk.",
  "service-not-allowed": "This browser doesn't offer speech recognition. Open Ai Voice Vision in Chrome or Edge to talk.",
  "audio-capture": "No microphone was found. Connect one and try again.",
  network: "The browser's speech service couldn't be reached. Check your connection, or use Chrome or Edge.",
  "language-not-supported": "This browser can't recognise that language. Switch the language, or use Chrome or Edge.",
};

/** Speech errors that mean listening can't work until the user changes something. */
export const FATAL_SPEECH_ERRORS = new Set(["not-allowed", "service-not-allowed", "audio-capture"]);

/** Words for a speech recognition error; null for errors not worth reporting. Errors that can come
 * from the microphone check it first, so the message names the real cause. */
export async function describeSpeechError(code: string): Promise<string | null> {
  if (FATAL_SPEECH_ERRORS.has(code)) {
    const mic = await checkMic(true);
    if (mic) return mic;
  }
  return SPEECH_ERRORS[code] ?? null;
}

/** Listen for one utterance; the browser ends it after a pause. `cancel` ends without a result. */
export function listenOnce(
  lang: SpeechLang,
  on: { interim: (text: string) => void; done: (text: string) => void; error: (code: string) => void },
): { finish: () => void; cancel: () => void } {
  const Speech = speechCtor();
  if (!Speech) {
    on.error("unsupported");
    return { finish: () => undefined, cancel: () => undefined };
  }
  const rec = new Speech();
  rec.lang = lang;
  rec.interimResults = true;
  rec.continuous = false;
  let text = "";
  let cancelled = false;
  let failed = false;
  rec.onresult = (e) => {
    text = "";
    for (let i = 0; i < e.results.length; i++) text += e.results[i][0].transcript;
    on.interim(text.trim());
  };
  rec.onerror = (e) => {
    if (e.error === "aborted") return;
    failed = true;
    if (!cancelled) on.error(e.error);
  };
  rec.onend = () => {
    if (!cancelled && !failed) on.done(text.trim());
  };
  rec.start();
  return {
    finish: () => rec.stop(),
    cancel: () => {
      cancelled = true;
      rec.abort();
    },
  };
}

/** Markdown and emoji removed, so the voice doesn't read symbols aloud. */
export function cleanForSpeech(md: string): string {
  return md
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/^\s*(?:[-*+]|\d+[.)])\s+/gm, "")
    .replace(/[*_~>|#]+/g, "")
    .replace(/\p{Extended_Pictographic}/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

// One shared audio element, unlocked by the tap that starts voice mode (phones block audio
// that starts later without a tap).
const SILENT_WAV = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=";
let player: HTMLAudioElement | null = null;

function getPlayer(): HTMLAudioElement {
  if (!player) player = new Audio();
  return player;
}

/** Call from a click handler before any reply is spoken. */
export function unlockAudio() {
  const a = getPlayer();
  a.src = SILENT_WAV;
  void a.play().catch(() => undefined);
  // Chrome loads the voice list lazily.
  if ("speechSynthesis" in window) window.speechSynthesis.getVoices();
}

function browserVoice(lang: SpeechLang): SpeechSynthesisVoice | null {
  if (!("speechSynthesis" in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  const base = lang.slice(0, 2);
  const exact = voices.filter((v) => v.lang.replace("_", "-") === lang);
  const near = voices.filter((v) => v.lang.toLowerCase().startsWith(base));
  const natural = (list: SpeechSynthesisVoice[]) => list.find((v) => /natural|online|google/i.test(v.name));
  return natural(exact) ?? exact[0] ?? natural(near) ?? near[0] ?? null;
}

// Sentence end followed by space, or a line break.
const BOUNDARY = /[.!?।]+["')\]]*\s+|\n+/g;
const FIRST_MIN = 12;
const LATER_MIN = 160;

interface QueueOptions {
  lang: SpeechLang;
  /** Fetch AI voice audio; null means use the browser's voice. */
  fetchAudio: ((text: string, signal: AbortSignal) => Promise<Blob>) | null;
  /** The first clip started playing. */
  onStart: () => void;
  /** Everything has been spoken. */
  onIdle: () => void;
  /** AI voice failed and the browser's voice was used instead. */
  onFallback: () => void;
}

/** Reads a streamed reply aloud. The first sentence starts as soon as it arrives; later text is
 * spoken in larger pieces (fewer voice requests). Audio for the next piece is fetched while
 * the current one plays. */
export class SpeechQueue {
  private buffer = "";
  private emitted = 0;
  private clips: { text: string; audio: Promise<Blob | null> }[] = [];
  private playing = false;
  private started = false;
  private finished = false;
  private stopped = false;
  private idle = false;
  private abort = new AbortController();
  private audio: HTMLAudioElement | null = null;
  private wake: (() => void) | null = null;

  constructor(private opts: QueueOptions) {}

  push(delta: string) {
    if (this.stopped) return;
    this.buffer += delta;
    this.cut(false);
  }

  finish() {
    if (this.stopped) return;
    this.finished = true;
    this.cut(true);
    this.maybeIdle();
  }

  stop() {
    this.stopped = true;
    this.abort.abort();
    this.audio?.pause();
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    this.wake?.();
  }

  /** Emit every complete piece in the buffer; at the end, the rest too. */
  private cut(final: boolean) {
    for (let end = this.boundary(); end > 0; end = this.boundary()) this.emit(end);
    if (final && this.buffer.trim()) this.emit(this.buffer.length);
  }

  /** End of the first sentence boundary that makes the piece long enough, or -1. */
  private boundary(): number {
    const min = this.emitted === 0 ? FIRST_MIN : LATER_MIN;
    BOUNDARY.lastIndex = 0;
    for (let m = BOUNDARY.exec(this.buffer); m; m = BOUNDARY.exec(this.buffer)) {
      const at = m.index + m[0].length;
      if (at >= min) return at;
    }
    return -1;
  }

  private emit(end: number) {
    const piece = cleanForSpeech(this.buffer.slice(0, end));
    this.buffer = this.buffer.slice(end);
    this.emitted++;
    if (piece) this.enqueue(piece);
  }

  private enqueue(text: string) {
    const fetchAudio = this.opts.fetchAudio;
    const audio = fetchAudio
      ? fetchAudio(text, this.abort.signal).catch(() => {
          if (!this.stopped) this.opts.onFallback();
          return null;
        })
      : Promise.resolve(null);
    this.clips.push({ text, audio });
    if (!this.playing) void this.playNext();
  }

  private async playNext() {
    const clip = this.clips.shift();
    if (!clip) {
      this.playing = false;
      this.maybeIdle();
      return;
    }
    this.playing = true;
    const blob = await clip.audio;
    if (this.stopped) return;
    if (!this.started) {
      this.started = true;
      this.opts.onStart();
    }
    const played = blob ? await this.playBlob(blob) : false;
    if (this.stopped) return;
    if (!played) {
      // The AI voice clip wouldn't play (blocked or unreadable): say it with the browser's voice.
      if (blob) this.opts.onFallback();
      await this.speakWithBrowser(clip.text);
    }
    if (!this.stopped) void this.playNext();
  }

  /** Resolves true when the clip played (or was cut short), false when it couldn't play. */
  private playBlob(blob: Blob) {
    return new Promise<boolean>((resolve) => {
      const url = URL.createObjectURL(blob);
      const a = getPlayer();
      a.src = url;
      this.audio = a;
      // Safety net: continue even if the browser never reports the end.
      let timer = window.setTimeout(() => done(true), 60_000);
      const done = (ok: boolean) => {
        window.clearTimeout(timer);
        a.onended = a.onerror = a.onloadedmetadata = null;
        URL.revokeObjectURL(url);
        this.wake = null;
        resolve(ok);
      };
      this.wake = () => done(true);
      a.onended = () => done(true);
      a.onerror = () => done(false);
      a.onloadedmetadata = () => {
        if (!Number.isFinite(a.duration)) return;
        window.clearTimeout(timer);
        timer = window.setTimeout(() => done(true), (a.duration + 3) * 1000);
      };
      a.play().catch(() => done(false));
    });
  }

  private speakWithBrowser(text: string) {
    return new Promise<void>((resolve) => {
      if (!("speechSynthesis" in window)) return resolve();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = this.opts.lang;
      const voice = browserVoice(this.opts.lang);
      if (voice) u.voice = voice;
      // Some browsers never fire onend; allow about 90 ms per character, then move on.
      const timer = window.setTimeout(() => done(), 4000 + text.length * 90);
      const done = () => {
        window.clearTimeout(timer);
        this.wake = null;
        resolve();
      };
      this.wake = done;
      u.onend = done;
      u.onerror = done;
      window.speechSynthesis.speak(u);
    });
  }

  private maybeIdle() {
    if (this.finished && !this.playing && !this.clips.length && !this.stopped && !this.idle) {
      this.idle = true;
      this.opts.onIdle();
    }
  }
}
