import axios, { AxiosError, type InternalAxiosRequestConfig } from "axios";

export const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/+$/, "");

export const api = axios.create({
  baseURL: `${API_BASE}/api`,
  withCredentials: true,
  timeout: 60_000,
  headers: { "Content-Type": "application/json" },
});

let csrfToken: string | null = null;
let unauthorizedHandler: (() => void) | null = null;

export function setCsrfToken(token: string | null) {
  csrfToken = token;
}

export function getCsrfToken() {
  return csrfToken;
}

export function setUnauthorizedHandler(fn: (() => void) | null) {
  unauthorizedHandler = fn;
}

export function notifyUnauthorized() {
  unauthorizedHandler?.();
}

const SAFE = new Set(["GET", "HEAD", "OPTIONS"]);

api.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  const method = (config.method ?? "get").toUpperCase();
  if (csrfToken && !SAFE.has(method)) config.headers.set("X-CSRF-Token", csrfToken);
  return config;
});

export class ApiError extends Error {
  status: number;
  code: string;
  fields?: { field: string; message: string }[];

  constructor(message: string, status: number, code: string, fields?: { field: string; message: string }[]) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

interface ErrorBody {
  error?: { code?: string; message?: string; fields?: { field: string; message: string }[] };
}

export function toApiError(status: number, body: ErrorBody | null | undefined): ApiError {
  const err = body?.error;
  if (status === 0) return new ApiError("Cannot reach the Ai Voice Vision server. Check that the backend is running.", 0, "network_error");
  return new ApiError(err?.message ?? `Request failed (${status}).`, status, err?.code ?? "error", err?.fields);
}

declare module "axios" {
  interface AxiosRequestConfig {
    skipAuthHandler?: boolean;
  }
}

api.interceptors.response.use(
  (r) => r,
  (error: AxiosError<ErrorBody>) => {
    const status = error.response?.status ?? 0;
    if (status === 401 && !error.config?.skipAuthHandler) notifyUnauthorized();
    return Promise.reject(toApiError(status, error.response?.data));
  },
);

export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  if (e instanceof Error) return e.message;
  return "Something went wrong.";
}

export function isApiError(e: unknown, code?: string): e is ApiError {
  return e instanceof ApiError && (code === undefined || e.code === code);
}
