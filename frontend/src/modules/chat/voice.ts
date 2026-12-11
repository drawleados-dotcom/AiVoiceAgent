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
    if (blob) await this.playBlob(blob);
    else await this.speakWithBrowser(clip.text);
    if (!this.stopped) void this.playNext();
  }

  private playBlob(blob: Blob) {
    return new Promise<void>((resolve) => {
      const url = URL.createObjectURL(blob);
      const a = getPlayer();
      a.src = url;
      this.audio = a;
      // Safety net: continue even if the browser never reports the end.
      let timer = window.setTimeout(() => done(), 60_000);
      const done = () => {
        window.clearTimeout(timer);
        a.onended = a.onerror = a.onloadedmetadata = null;
        URL.revokeObjectURL(url);
        this.wake = null;
        resolve();
      };
      this.wake = done;
      a.onended = done;
      a.onerror = done;
      a.onloadedmetadata = () => {
        if (!Number.isFinite(a.duration)) return;
        window.clearTimeout(timer);
        timer = window.setTimeout(() => done(), (a.duration + 3) * 1000);
      };
      a.play().catch(done);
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
