import { create } from "zustand";

export type ToastTone = "success" | "error" | "info";

export interface Toast {
  id: number;
  tone: ToastTone;
  message: string;
}

interface ToastState {
  toasts: Toast[];
  /** `ms`: how long it stays up; by default 6 s for errors, 3.5 s otherwise. */
  push: (tone: ToastTone, message: string, ms?: number) => void;
  dismiss: (id: number) => void;
}

let seq = 0;

export const useToastStore = create<ToastState>((set, get) => ({
  toasts: [],
  push: (tone, message, ms) => {
    const id = ++seq;
    set({ toasts: [...get().toasts.slice(-3), { id, tone, message }] });
    window.setTimeout(() => get().dismiss(id), ms ?? (tone === "error" ? 6000 : 3500));
  },
  dismiss: (id) => set({ toasts: get().toasts.filter((t) => t.id !== id) }),
}));

export const toast = {
  success: (message: string, ms?: number) => useToastStore.getState().push("success", message, ms),
  error: (message: string, ms?: number) => useToastStore.getState().push("error", message, ms),
  info: (message: string, ms?: number) => useToastStore.getState().push("info", message, ms),
};
