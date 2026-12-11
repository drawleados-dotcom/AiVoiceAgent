import { useEffect, useRef, useState } from "react";
import { GoogleMark } from "@/components/auth/ProviderMarks";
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
