import { useCallback, useEffect, useRef, useState } from "react";
import { API_BASE, getCsrfToken } from "@/services/api";
import type { Message } from "./types";

export function useBrowserAudio(onTranscript: (m: Message) => void, onError: (s: string) => void, onEnd: () => void) {
  const [status, setStatus] = useState<"idle" | "connecting" | "connected">("idle");
  const [muted, setMuted] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [level, setLevel] = useState(0);
  const [model, setModel] = useState("");
  const resources = useRef<{ ws?: WebSocket; stream?: MediaStream; ctx?: AudioContext; node?: AudioWorkletNode; timer?: number; sources: AudioBufferSourceNode[]; next: number; generation: number }>({ sources: [], next: 0, generation: 0 });
  const callbacks = useRef({ onTranscript, onError, onEnd });
  callbacks.current = { onTranscript, onError, onEnd };
  const mutedRef = useRef(false);

  const stop = useCallback(() => {
    const r = resources.current;
    r.generation++;
    if (r.ws?.readyState === WebSocket.OPEN) r.ws.send(JSON.stringify({ type: "end" }));
    if (r.ws) { r.ws.onclose = null; r.ws.close(); }
    r.stream?.getTracks().forEach(t => t.stop());
    r.node?.disconnect();
    r.sources.forEach(s => { try { s.stop(); } catch { /* already stopped */ } });
    if (r.ctx && r.ctx.state !== "closed") void r.ctx.close();
    window.clearInterval(r.timer);
    resources.current = { sources: [], next: 0, generation: r.generation };
    setStatus("idle"); setLevel(0); setMuted(false); mutedRef.current = false;
  }, []);

  useEffect(() => stop, [stop]);

  async function start(agentId: number) {
    stop();
    const r = resources.current;
    const generation = r.generation;
    setSeconds(0); setModel(""); setStatus("connecting");
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("Microphone testing requires HTTPS or localhost and a supported browser.");
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: false });
      if (resources.current.generation !== generation) { stream.getTracks().forEach(t => t.stop()); return; }
      r.stream = stream;
      const ctx = new AudioContext({ sampleRate: 16000 });
      r.ctx = ctx;
      await ctx.resume();
      // Same-origin script works with the existing production script-src 'self' policy.
      await ctx.audioWorklet.addModule(`${import.meta.env.BASE_URL}new-voice-pcm.js`);
      if (resources.current.generation !== generation) return;
      if (ctx.sampleRate !== 16000) throw new Error("This browser does not support the required 16 kHz microphone stream.");
      const target = new URL(`${API_BASE}/api/new-voice/agents/${agentId}/audio`, window.location.origin);
      target.protocol = target.protocol === "https:" ? "wss:" : "ws:";
      const ws = new WebSocket(target);
      r.ws = ws;
      ws.onopen = () => ws.send(JSON.stringify({ csrf: getCsrfToken() }));
      ws.onerror = () => callbacks.current.onError("Audio connection failed. Check the server connection.");
      ws.onclose = () => { if (resources.current === r) { stop(); callbacks.current.onEnd(); } };
      ws.onmessage = event => {
        if (resources.current !== r) return;
        const m = JSON.parse(event.data);
        if (m.type === "ready") {
          setStatus("connected"); setModel(m.model);
          const startTime = Date.now();
          r.timer = window.setInterval(() => setSeconds(Math.floor((Date.now() - startTime) / 1000)), 1000);
          const node = new AudioWorkletNode(ctx, "new-voice-pcm");
          r.node = node;
          ctx.createMediaStreamSource(stream).connect(node);
          const silent = ctx.createGain(); silent.gain.value = 0; node.connect(silent).connect(ctx.destination);
          node.port.onmessage = ({ data }: { data: number[] }) => {
            if (ws.readyState !== WebSocket.OPEN) return;
            const pcm = new Int16Array(data.length); let peak = 0;
            data.forEach((v, i) => { const s = mutedRef.current ? 0 : Math.max(-1, Math.min(1, v)); pcm[i] = s * 32767; peak = Math.max(peak, Math.abs(s)); });
            setLevel(peak);
            const bytes = new Uint8Array(pcm.buffer);
            ws.send(JSON.stringify({ type: "audio", data: btoa(String.fromCharCode(...bytes)) }));
          };
        } else if (m.type === "audio") {
          const binary = atob(m.data); const bytes = new Uint8Array(binary.length);
          for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
          const pcm = new Int16Array(bytes.buffer); const buffer = ctx.createBuffer(1, pcm.length, m.rate);
          const samples = buffer.getChannelData(0); pcm.forEach((v, i) => { samples[i] = v / 32768; });
          const node = ctx.createBufferSource(); node.buffer = buffer; node.connect(ctx.destination);
          r.next = Math.max(ctx.currentTime, r.next); node.start(r.next); r.next += buffer.duration;
          r.sources.push(node); node.onended = () => { r.sources = r.sources.filter(s => s !== node); };
        } else if (m.type === "interrupted") {
          r.sources.forEach(s => { try { s.stop(); } catch { /* ended */ } }); r.sources = []; r.next = 0;
        } else if (m.type === "transcript") callbacks.current.onTranscript({ role: m.role, content: m.content });
        else if (m.type === "error" || m.type === "ended") { callbacks.current.onError(m.message); stop(); callbacks.current.onEnd(); }
      };
    } catch (e) { if (resources.current === r) { callbacks.current.onError(e instanceof Error ? e.message : "Could not access microphone."); stop(); } }
  }
  return { status, seconds, level, model, muted, start, stop, toggleMute: () => { mutedRef.current = !mutedRef.current; setMuted(mutedRef.current); } };
}
