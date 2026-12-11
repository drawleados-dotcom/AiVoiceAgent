import { create } from "zustand";
import { setCsrfToken, setUnauthorizedHandler } from "@/services/api";
import { authApi } from "@/services/auth";
import type { AuthPayload, User } from "@/types/auth";

type Status = "loading" | "authenticated" | "anonymous";

interface AuthState {
  status: Status;
  user: User | null;
  expiresAt: string | null;
  sessionExpired: boolean;
  lastRefresh: number;
  init: () => Promise<void>;
  setAuth: (payload: AuthPayload) => void;
  setUser: (user: User) => void;
  login: (identifier: string, password: string) => Promise<void>;
  loginWithGoogle: (credential: string) => Promise<void>;
  logout: () => Promise<void>;
  expire: () => void;
  refresh: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  status: "loading",
  user: null,
  expiresAt: null,
  sessionExpired: false,
  lastRefresh: 0,

  init: async () => {
    try {
      get().setAuth(await authApi.me());
    } catch {
      setCsrfToken(null);
      set({ status: "anonymous", user: null, expiresAt: null });
    }
  },

  setAuth: (payload) => {
    setCsrfToken(payload.csrf_token);
    set({
      status: "authenticated",
      user: payload.user,
      expiresAt: payload.expires_at,
      sessionExpired: false,
      lastRefresh: Date.now(),
    });
  },

  setUser: (user) => set({ user }),

  login: async (identifier, password) => {
    get().setAuth(await authApi.login(identifier, password));
  },

  loginWithGoogle: async (credential) => {
    get().setAuth(await authApi.google(credential));
  },

  logout: async () => {
    try {
      await authApi.logout();
    } finally {
      window.google?.accounts.id.disableAutoSelect();
      setCsrfToken(null);
      set({ status: "anonymous", user: null, expiresAt: null, sessionExpired: false });
    }
  },

  expire: () => {
    if (get().status !== "authenticated") return;
    setCsrfToken(null);
    set({ status: "anonymous", user: null, expiresAt: null, sessionExpired: true });
  },

  refresh: async () => {
    if (get().status !== "authenticated") return;
    try {
      get().setAuth(await authApi.refresh());
    } catch {
      /* a 401 here triggers expire() through the API interceptor */
    }
  },
}));

setUnauthorizedHandler(() => useAuthStore.getState().expire());
