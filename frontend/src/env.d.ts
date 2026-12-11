interface ImportMetaEnv {
  readonly VITE_API_BASE_URL?: string;
}

/** Set by vite.config.ts at build time. */
declare const __APP_VERSION__: string;

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
