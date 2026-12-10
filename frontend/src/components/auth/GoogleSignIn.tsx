import { useEffect, useRef, useState } from "react";
import type { AuthProviders } from "@/types/auth";

let scriptPromise: Promise<void> | null = null;

function loadGoogleScript(): Promise<void> {
  if (window.google?.accounts?.id) return Promise.resolve();
  if (!scriptPromise) {
    scriptPromise = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = "https://accounts.google.com/gsi/client";
      s.async = true;
      s.defer = true;
      s.onload = () => resolve();
      s.onerror = () => {
        scriptPromise = null;
        reject(new Error("Google Sign-In could not be loaded."));
      };
      document.head.appendChild(s);
    });
  }
  return scriptPromise;
}

function GoogleMark() {
  return (
    <svg viewBox="0 0 18 18" className="h-[18px] w-[18px]" aria-hidden>
      <path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.57 2.68-3.88 2.68-6.62Z" />
      <path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.84.86-3.04.86-2.34 0-4.33-1.58-5.04-3.7H.96v2.33A9 9 0 0 0 9 18Z" />
      <path fill="#FBBC05" d="M3.96 10.72A5.4 5.4 0 0 1 3.68 9c0-.6.1-1.18.28-1.72V4.95H.96A9 9 0 0 0 0 9c0 1.45.35 2.83.96 4.05l3-2.33Z" />
      <path fill="#EA4335" d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.58A9 9 0 0 0 .96 4.95l3 2.33C4.67 5.16 6.66 3.58 9 3.58Z" />
    </svg>
  );
}

interface GoogleSignInProps {
  config: AuthProviders["google"] | null | undefined;
  onCredential: (credential: string) => void;
  text?: "continue_with" | "signin_with";
}

/** Official Google Identity Services button; the ID token is verified by the backend. */
export function GoogleSignIn({ config, onCredential, text = "continue_with" }: GoogleSignInProps) {
  const ref = useRef<HTMLDivElement>(null);
  const callback = useRef(onCredential);
  callback.current = onCredential;
  const [error, setError] = useState<string | null>(null);

  const enabled = !!config?.enabled && !!config.client_id;

  useEffect(() => {
    if (!enabled || !config?.client_id) return;
    let cancelled = false;
    loadGoogleScript()
      .then(() => {
        const el = ref.current;
        if (cancelled || !el || !window.google) return;
        window.google.accounts.id.initialize({
          client_id: config.client_id!,
          callback: (r) => callback.current(r.credential),
          ux_mode: config.ux_mode,
          login_uri: config.login_uri ?? undefined,
          auto_select: false,
          itp_support: true,
        });
        el.innerHTML = "";
        window.google.accounts.id.renderButton(el, {
          theme: "outline",
          size: "large",
          text,
          shape: "rectangular",
          logo_alignment: "center",
          width: Math.min(400, Math.max(200, Math.floor(el.clientWidth))),
        });
      })
      .catch((e: Error) => !cancelled && setError(e.message));
    return () => {
      cancelled = true;
    };
  }, [enabled, config?.client_id, config?.ux_mode, config?.login_uri, text]);

  if (!enabled) {
    return (
      <div>
        <button
          type="button"
          disabled
          className="flex h-10 w-full items-center justify-center gap-2.5 rounded-md border border-line bg-white text-sm font-medium text-muted opacity-70"
        >
          <GoogleMark /> Continue with Google
        </button>
        <p className="mt-1.5 text-center text-xs text-muted">Google Sign-In is not configured on the server.</p>
      </div>
    );
  }

  return (
    <div>
      <div ref={ref} className="flex min-h-10 w-full justify-center" />
      {error && <p className="mt-1.5 text-center text-xs text-danger">{error}</p>}
    </div>
  );
}
