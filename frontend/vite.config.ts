import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath, URL } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const root = fileURLToPath(new URL(".", import.meta.url));

function git(...args: string[]): string {
  return execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
}

/**
 * App version: "<base>.<build>". The base (major.minor.patch) comes from version.json.
 * The build number counts the commits made since version.json last changed, so every
 * commit raises it by one, and changing the base resets it to 0.
 * APP_VERSION in the environment overrides this (for builds without git history).
 */
function appVersion(): string {
  if (process.env.APP_VERSION) return process.env.APP_VERSION;
  const { base } = JSON.parse(readFileSync(new URL("./version.json", import.meta.url), "utf8")) as { base: string };
  try {
    const since = git("log", "-1", "--format=%H", "--", "version.json");
    const build = since ? git("rev-list", "--count", `${since}..HEAD`) : "0";
    return `${base}.${build}`;
  } catch {
    console.warn("[version] git history unavailable; showing build 0");
    return `${base}.0`;
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss()],
  define: {
    __APP_VERSION__: JSON.stringify(appVersion()),
  },
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  server: {
    host: "localhost",
    port: 5173,
    strictPort: true,
  },
  preview: {
    host: "localhost",
    port: 4173,
  },
  build: {
    outDir: "dist",
    sourcemap: false,
    chunkSizeWarningLimit: 900,
  },
});
