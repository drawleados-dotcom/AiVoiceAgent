import { useEffect, useRef, useState } from "react";
import {
  checkMic,
  describeSpeechError,
  FATAL_SPEECH_ERRORS,
  HELP_TOAST_MS,
  listenOnce,
  speechCtor,
  SpeechQueue,
  unlockAudio,
  type SpeechLang,
} from "@/modules/chat/voice";
import { chatApi, fetchSpeech } from "@/services/chat";
import { toast } from "@/stores/toastStore";

/** off → listening → thinking → speaking → listening …; paused waits for a tap. */
export type VoicePhase = "off" | "listening" | "thinking" | "speaking" | "paused";

interface Options {
  lang: SpeechLang;
  /** Send what the user said. Resolves when the reply has finished; false if it never started. */
  onUtterance: (text: string) => Promise<boolean>;
  /** Stop the reply being generated, if any. */
  onStopReply: () => void;
}

/** Hands-free conversation for AI Chat. All logic reads refs, so a stale copy of the returned
 * object (captured by a running stream) still controls the current session. */
export function useVoiceChat({ lang, onUtterance, onStopReply }: Options) {
  const [phase, setPhase] = useState<VoicePhase>("off");
  const [heard, setHeard] = useState("");
  const [browserVoice, setBrowserVoice] = useState(false);
  const [supported] = useState(() => typeof window !== "undefined" && !!speechCtor());

  const phaseRef = useRef<VoicePhase>("off");
  const listenRef = useRef<{ finish: () => void; cancel: () => void } | null>(null);
  const queueRef = useRef<SpeechQueue | null>(null);
  const aiVoiceRef = useRef(true);
  /** Waiting for the microphone check that starts a conversation. */
  const startingRef = useRef(false);
  /** Bumped by end and unmount, so a microphone check still pending then starts nothing. */
  const startSeqRef = useRef(0);
  const langRef = useRef(lang);
  langRef.current = lang;
  const optsRef = useRef({ onUtterance, onStopReply });
  optsRef.current = { onUtterance, onStopReply };

  const set = (p: VoicePhase) => {
    phaseRef.current = p;
    setPhase(p);
  };

  const stopAll = () => {
    listenRef.current?.cancel();
    listenRef.current = null;
    queueRef.current?.stop();
    queueRef.current = null;
  };

  const end = () => {
    startSeqRef.current++;
    stopAll();
    set("off");
    setHeard("");
  };

  const listen = () => {
    stopAll();
    setHeard("");
    set("listening");
    listenRef.current = listenOnce(langRef.current, {
      interim: setHeard,
      done: (text) => {
        listenRef.current = null;
        if (phaseRef.current !== "listening") return;
        if (!text) return set("paused");
        set("thinking");
        void optsRef.current.onUtterance(text).then((ok) => {
          if (!ok && phaseRef.current === "thinking") set("paused");
        });
      },
      error: (code) => {
        listenRef.current = null;
        if (phaseRef.current !== "listening") return;
        if (FATAL_SPEECH_ERRORS.has(code)) {
          end();
          void describeSpeechError(code).then((msg) => msg && toast.error(msg, HELP_TOAST_MS));
          return;
        }
        set("paused");
        if (code === "no-speech") return;
        void describeSpeechError(code).then((msg) =>
          msg ? toast.error(msg, HELP_TOAST_MS) : toast.error("I couldn't hear you. Tap the mic to try again."),
        );
      },
    });
  };

  const switchToBrowserVoice = () => {
    aiVoiceRef.current = false;
    setBrowserVoice(true);
  };

  const start = () => {
    if (!supported || startingRef.current || phaseRef.current !== "off") return;
    unlockAudio(); // in the tap itself, before anything async
    startingRef.current = true;
    const seq = startSeqRef.current;
    void checkMic().then((problem) => {
      startingRef.current = false;
      if (seq !== startSeqRef.current) return;
      if (problem) return toast.error(problem, HELP_TOAST_MS);
      aiVoiceRef.current = true;
      setBrowserVoice(false);
      chatApi
        .voice()
        .then((v) => !v.ai_voice && switchToBrowserVoice())
        .catch(() => undefined);
      listen();
    });
  };

  /** The big button: done talking / interrupt / talk again. */
  const tap = () => {
    switch (phaseRef.current) {
      case "listening":
        listenRef.current?.finish();
        break;
      case "thinking":
      case "speaking":
        optsRef.current.onStopReply();
        listen();
        break;
      case "paused":
        listen();
        break;
    }
  };

  // Hooks for the chat stream of a voice turn.
  const replyStart = () => {
    if (phaseRef.current === "off") return;
    queueRef.current?.stop();
    const q: SpeechQueue = new SpeechQueue({
      lang: langRef.current,
      fetchAudio: aiVoiceRef.current ? fetchSpeech : null,
      onStart: () => queueRef.current === q && set("speaking"),
      onIdle: () => {
        if (queueRef.current !== q) return;
        queueRef.current = null;
        listen();
      },
      onFallback: switchToBrowserVoice,
    });
    queueRef.current = q;
  };
  const replyDelta = (text: string) => queueRef.current?.push(text);
  const replyDone = () => queueRef.current?.finish();
  const replyFailed = () => {
    queueRef.current?.stop();
    queueRef.current = null;
    if (phaseRef.current === "thinking" || phaseRef.current === "speaking") set("paused");
  };

  // A new language applies to the next listen; restart if listening now.
  useEffect(() => {
    if (phaseRef.current === "listening") listen();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang]);

  useEffect(
    () => () => {
      startSeqRef.current++;
      listenRef.current?.cancel();
      queueRef.current?.stop();
    },
    [],
  );

  return {
    supported,
    active: phase !== "off",
    phase,
    heard,
    browserVoice,
    start,
    end,
    tap,
    replyStart,
    replyDelta,
    replyDone,
    replyFailed,
  };
}

export type VoiceChat = ReturnType<typeof useVoiceChat>;
