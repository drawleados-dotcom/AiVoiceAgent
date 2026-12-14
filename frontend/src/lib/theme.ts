/**
 * App themes (Settings → Appearance).
 *
 * Every Tailwind colour utility reads a theme variable with today's colour as fallback (styles/theme-colors.css):
 * bg-* reads --bg-{scale}-{shade}, text-* reads --tx-…, border/divide/ring-* read --bd-…, bg-white reads --bg-white.
 * A theme is one <style id="aios-theme"> that sets those variables on :root. Default Theme is an empty style,
 * so the app looks exactly as it does without themes.
 *
 * Variables hold full colours ("rgb(R G B)"): Tailwind v4 applies opacity modifiers with color-mix(), so no
 * <alpha-value> is needed, and the fallback can stay Tailwind's own colour.
 */

export type ThemeMode = "default" | "dark" | "custom";

export interface CustomColors {
  primary: string;
  background: string;
  surface: string;
  text: string;
  border: string;
}

export interface AppThemeSetting {
  mode: ThemeMode;
  custom: CustomColors;
  allow_user_choice: boolean;
}

export const THEME_MODES: { id: ThemeMode; label: string }[] = [
  { id: "default", label: "Default Theme" },
  { id: "dark", label: "Dark Theme" },
  { id: "custom", label: "Multi Theme" },
];

export const CUSTOM_FIELDS: { key: keyof CustomColors; label: string }[] = [
  { key: "primary", label: "Primary (buttons, links, active tabs)" },
  { key: "background", label: "Page background" },
  { key: "surface", label: "Panels, cards and header" },
  { key: "text", label: "Text" },
  { key: "border", label: "Borders and lines" },
];

/** Primary is the app's button colour (the `accent` token, which sits in the ACCENT-600 slot). */
export const DEFAULT_CUSTOM: CustomColors = {
  primary: "#6366f1",
  background: "#f8fafc",
  surface: "#ffffff",
  text: "#0f172a",
  border: "#e2e8f0",
};

export const THEME_PRESETS: { name: string; colors: CustomColors }[] = [
  { name: "Ocean", colors: { primary: "#0369a1", background: "#eef6fb", surface: "#ffffff", text: "#0c2a3d", border: "#cfe3ef" } },
  { name: "Forest", colors: { primary: "#15803d", background: "#f1f7f2", surface: "#ffffff", text: "#13291a", border: "#d3e6d8" } },
  { name: "Sunset", colors: { primary: "#ea580c", background: "#fdf6f0", surface: "#fffdfb", text: "#3b1d0e", border: "#f1dccb" } },
  { name: "Lavender", colors: { primary: "#7c3aed", background: "#f6f3fd", surface: "#ffffff", text: "#24163f", border: "#e0d7f5" } },
  { name: "Rose", colors: { primary: "#e11d48", background: "#fdf3f5", surface: "#ffffff", text: "#3a1220", border: "#f3d3dc" } },
  { name: "Midnight", colors: { primary: "#38bdf8", background: "#0b1324", surface: "#131d33", text: "#e6edf7", border: "#26344f" } },
];

export const DEFAULT_SETTING: AppThemeSetting = { mode: "default", custom: DEFAULT_CUSTOM, allow_user_choice: false };

// ---------------------------------------------------------------------------------------------------------------
// Colour maths

type RGB = readonly [number, number, number];

const HEX_RE = /^#[0-9a-fA-F]{6}$/;

export function isHex(value: unknown): value is string {
  return typeof value === "string" && HEX_RE.test(value);
}

function hexToRgb(hex: string): RGB {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbToHex(c: RGB): string {
  return `#${c.map((x) => Math.round(x).toString(16).padStart(2, "0")).join("")}`;
}

/** Moves a toward b by t (0 = a, 1 = b). */
export function mix(a: RGB, b: RGB, t: number): RGB {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/** WCAG relative luminance, 0 (black) to 1 (white). */
function luminance(c: RGB): number {
  const lin = c.map((x) => {
    const v = x / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

const css = (c: RGB) => `rgb(${Math.round(c[0])} ${Math.round(c[1])} ${Math.round(c[2])})`;

const WHITE: RGB = [255, 255, 255];
const BLACK: RGB = [0, 0, 0];

// ---------------------------------------------------------------------------------------------------------------
// Tailwind v4's palette in sRGB (its oklch values converted), shades 50 … 950.

const SHADES = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950] as const;
type Shade = (typeof SHADES)[number];

const PALETTE: Record<string, string> = {
  slate: "f8fafc f1f5f9 e2e8f0 cad5e2 90a1b9 62748e 45556c 314158 1d293d 0f172b 020618",
  gray: "f9fafb f3f4f6 e5e7eb d1d5dc 99a1af 6a7282 4a5565 364153 1e2939 101828 030712",
  sky: "f0f9ff dff2fe b8e6fe 74d4ff 00bcff 00a6f4 0084d1 0069a8 00598a 024a70 052f4a",
  blue: "eff6ff dbeafe bedbff 8ec5ff 51a2ff 2b7fff 155dfc 1447e6 193cb8 1c398e 162456",
  indigo: "eef2ff e0e7ff c6d2ff a3b3ff 7c86ff 615fff 4f39f6 432dd7 372aac 312c85 1e1a4d",
  violet: "f5f3ff ede9fe ddd6ff c4b4ff a684ff 8e51ff 7f22fe 7008e7 5d0ec0 4d179a 2f0d68",
  purple: "faf5ff f3e8ff e9d4ff dab2ff c27aff ad46ff 9810fa 8200db 6e11b0 59168b 3c0366",
  fuchsia: "fdf4ff fae8ff f6cfff f4a8ff ed6aff e12afb c800de a800b7 8a0194 721378 4b004f",
  pink: "fdf2f8 fce7f3 fccee8 fda5d5 fb64b6 f6339a e60076 c6005c a3004c 861043 510424",
  rose: "fff1f2 ffe4e6 ffccd3 ffa1ad ff637e ff2056 ec003f c70036 a50036 8b0836 4d0218",
  red: "fef2f2 ffe2e2 ffc9c9 ffa2a2 ff6467 fb2c36 e7000b c10007 9f0712 82181a 460809",
  orange: "fff7ed ffedd4 ffd6a7 ffb86a ff8904 ff6900 f54900 ca3500 9f2d00 7e2a0c 441306",
  amber: "fffbeb fef3c6 fee685 ffd230 ffb900 fe9a00 e17100 bb4d00 973c00 7b3306 461901",
  yellow: "fefce8 fef9c2 fff085 ffdf20 fdc700 f0b100 d08700 a65f00 894b00 733e0a 432004",
  lime: "f7fee7 ecfcca d8f999 bbf451 9ae600 7ccf00 5ea500 497d00 3c6300 35530e 192e03",
  green: "f0fdf4 dcfce7 b9f8cf 7bf1a8 05df72 00c950 00a63e 008236 016630 0d542b 032e15",
  emerald: "ecfdf5 d0fae5 a4f4cf 5ee9b5 00d492 00bc7d 009966 007a55 006045 004f3b 002c22",
  teal: "f0fdfa cbfbf1 96f7e4 46ecd5 00d5be 00bba7 009689 00786f 005f5a 0b4f4a 022f2e",
  cyan: "ecfeff cefafe a2f4fd 53eafd 00d3f2 00b8db 0092b8 007595 005f78 104e64 053345",
};

function tw(scale: string, shade: Shade): RGB {
  return hexToRgb(`#${PALETTE[scale].split(" ")[SHADES.indexOf(shade)]}`);
}

/** The app's buttons, links and active tabs use indigo (the `accent` tokens). */
const ACCENT = "indigo";
const NEUTRALS = ["slate", "gray"];
const COLOURED = Object.keys(PALETTE).filter((s) => !NEUTRALS.includes(s));

// ---------------------------------------------------------------------------------------------------------------
// Theme variables

type Kind = "bg" | "tx" | "bd";
type Vars = Record<string, string>;

function put(vars: Vars, kind: Kind, scale: string, shades: Partial<Record<Shade, RGB>>) {
  for (const [shade, c] of Object.entries(shades)) vars[`--${kind}-${scale}-${shade}`] = css(c as RGB);
}

function darkVars(): Vars {
  const v: Vars = {};
  for (const n of NEUTRALS) {
    const s = (shade: Shade) => tw(n, shade);
    put(v, "bg", n, { 50: [10, 16, 32], 100: s(800), 200: s(700), 300: s(600), 400: s(500), 800: s(700), 900: s(600), 950: s(800) });
    put(v, "tx", n, { 500: s(400), 600: [170, 182, 199], 700: s(300), 800: s(200), 900: s(100), 950: s(50) });
    put(v, "bd", n, { 50: s(800), 100: s(800), 200: s(700), 300: s(600), 400: s(500), 700: s(400), 800: s(300), 900: s(200), 950: s(100) });
  }
  const base = tw("slate", 900);
  for (const sc of COLOURED) {
    const c = tw(sc, 500);
    put(v, "bg", sc, { 50: mix(base, c, 0.14), 100: mix(base, c, 0.22), 200: mix(base, c, 0.32), 300: mix(base, c, 0.45) });
    put(v, "tx", sc, { 600: tw(sc, 400), 700: tw(sc, 300), 800: tw(sc, 200), 900: tw(sc, 200), 950: tw(sc, 100) });
    put(v, "bd", sc, { 50: mix(base, c, 0.25), 100: mix(base, c, 0.3), 200: mix(base, c, 0.4), 300: mix(base, c, 0.55) });
  }
  v["--bg-white"] = css(base);
  return v;
}

function isLight(custom: CustomColors): boolean {
  return luminance(hexToRgb(custom.surface)) > 0.4;
}

function customVars(custom: CustomColors): Vars {
  const P = hexToRgb(custom.primary);
  const B = hexToRgb(custom.background);
  const S = hexToRgb(custom.surface);
  const T = hexToRgb(custom.text);
  const L = hexToRgb(custom.border);
  const light = isLight(custom);
  const pale = light ? WHITE : S;
  const deep = light ? BLACK : WHITE;

  const v: Vars = {};
  const accent = {
    50: mix(pale, P, 0.07),
    100: mix(pale, P, 0.14),
    200: mix(pale, P, 0.28),
    300: mix(pale, P, 0.45),
    400: mix(pale, P, 0.7),
    500: mix(pale, P, 0.88),
    600: P,
    700: mix(P, deep, 0.18),
    800: mix(P, deep, 0.32),
    900: mix(P, deep, 0.45),
    950: mix(P, deep, 0.6),
  };
  for (const kind of ["bg", "tx", "bd"] as const) put(v, kind, ACCENT, accent);
  for (const n of NEUTRALS) {
    put(v, "bg", n, { 50: B, 100: mix(B, T, 0.05), 200: mix(B, T, 0.11), 300: mix(B, T, 0.2) });
    put(v, "tx", n, { 900: T, 800: mix(T, S, 0.1), 700: mix(T, S, 0.2), 600: mix(T, S, 0.32), 500: mix(T, S, 0.45), 400: mix(T, S, 0.58) });
    put(v, "bd", n, { 50: mix(L, S, 0.6), 100: mix(L, S, 0.45), 200: L, 300: mix(L, T, 0.15) });
  }
  // Green, red, amber and the other status colours stay as they are.
  v["--bg-white"] = css(S);
  return v;
}

/** The variables a theme sets. Default sets none. */
export function themeVars(mode: ThemeMode, custom: CustomColors): Vars {
  if (mode === "dark") return darkVars();
  if (mode === "custom") return customVars(normalizeCustom(custom));
  return {};
}

function colorScheme(mode: ThemeMode, custom: CustomColors): "light" | "dark" | null {
  if (mode === "dark") return "dark";
  if (mode === "custom") return isLight(normalizeCustom(custom)) ? "light" : "dark";
  return null;
}

export function themeCss(mode: ThemeMode, custom: CustomColors): string {
  const scheme = colorScheme(mode, custom);
  if (!scheme) return "";
  const vars = Object.entries(themeVars(mode, custom)).map(([k, v]) => `${k}:${v}`);
  return `:root{color-scheme:${scheme};${vars.join(";")}}`;
}

/** Every variable any theme can set: the preview resets the ones its theme leaves unset. */
const ALL_VARS = Array.from(new Set([...Object.keys(darkVars()), ...Object.keys(customVars(DEFAULT_CUSTOM))]));

/** Inline style that shows a theme inside one element (the Appearance preview), whatever the page's theme is. */
export function previewStyle(mode: ThemeMode, custom: CustomColors): Record<string, string> {
  const vars = themeVars(mode, custom);
  const style: Record<string, string> = { colorScheme: colorScheme(mode, custom) ?? "light" };
  for (const name of ALL_VARS) style[name] = vars[name] ?? "initial";
  return style;
}

/** Four colours that sum a theme up: primary, background, panels, text. */
export function themeSwatch(mode: ThemeMode, custom: CustomColors): string[] {
  if (mode === "dark") return ["#6366f1", "#0a1020", rgbToHex(tw("slate", 900)), rgbToHex(tw("gray", 100))];
  if (mode === "custom") {
    const c = normalizeCustom(custom);
    return [c.primary, c.background, c.surface, c.text];
  }
  return ["#6366f1", "#f5f6f8", "#ffffff", "#111827"];
}

/** The browser bar colour (meta theme-color): the header's colour. */
function headerColour(mode: ThemeMode, custom: CustomColors): string {
  if (mode === "dark") return rgbToHex(tw("slate", 900));
  if (mode === "custom") return normalizeCustom(custom).surface;
  return "#FFFFFF";
}

// ---------------------------------------------------------------------------------------------------------------
// Settings

export function normalizeCustom(input: unknown): CustomColors {
  const src = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const out = { ...DEFAULT_CUSTOM };
  for (const { key } of CUSTOM_FIELDS) {
    const value = src[key];
    if (isHex(value)) out[key] = value.toLowerCase();
  }
  return out;
}

function isMode(value: unknown): value is ThemeMode {
  return value === "default" || value === "dark" || value === "custom";
}

export function normalizeSetting(input: unknown): AppThemeSetting {
  const src = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  return {
    mode: isMode(src.mode) ? src.mode : "default",
    custom: normalizeCustom(src.custom),
    allow_user_choice: src.allow_user_choice === true,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Applying and caching

const STYLE_ID = "aios-theme";
const KEY_SETTING = "aios.theme.app";
/** The last applied theme's CSS, re-applied by public/theme-boot.js before the app loads (no white flash). */
const KEY_BOOT = "aios.theme.boot";
const userKey = (userId: number) => `aios.theme.user.${userId}`;

export const THEME_EVENT = "aios:theme";

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* storage full or blocked: the theme still applies for this page */
  }
}

function loadCachedSetting(): AppThemeSetting {
  try {
    return normalizeSetting(JSON.parse(read(KEY_SETTING) ?? "null"));
  } catch {
    return DEFAULT_SETTING;
  }
}

let current: AppThemeSetting = loadCachedSetting();

/** The last app theme setting from the server (cached in localStorage). */
export function getAppTheme(): AppThemeSetting {
  return current;
}

/** Writes the theme into one <style> in <head> and marks <html data-app-theme>. */
export function applyTheme(mode: ThemeMode, custom: CustomColors) {
  const text = themeCss(mode, custom);
  let el = document.getElementById(STYLE_ID) as HTMLStyleElement | null;
  if (!el) {
    el = document.createElement("style");
    el.id = STYLE_ID;
    document.head.appendChild(el);
  }
  if (el.textContent !== text) el.textContent = text;
  document.documentElement.dataset.appTheme = mode;
  const meta = headerColour(mode, custom);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", meta);
  write(KEY_BOOT, JSON.stringify({ mode, css: text, meta }));
}

/** The user's own pick, kept in this browser only. */
export function getUserMode(userId: number | null | undefined): ThemeMode | null {
  if (userId == null) return null;
  const value = read(userKey(userId));
  return isMode(value) ? value : null;
}

/** Saves the user's pick. Picking the app's own theme clears it, so later admin changes reach this user again. */
export function setUserMode(userId: number, mode: ThemeMode) {
  write(userKey(userId), mode === current.mode ? null : mode);
  window.dispatchEvent(new Event(THEME_EVENT));
}

/** The user's pick when users may choose, otherwise the app's theme. */
export function effectiveMode(setting: AppThemeSetting, userId: number | null | undefined): ThemeMode {
  if (setting.allow_user_choice) return getUserMode(userId) ?? setting.mode;
  return setting.mode;
}

/** Caches a new app setting and tells the app, so the screen changes without a refresh. */
export function announceTheme(setting: unknown) {
  current = normalizeSetting(setting);
  write(KEY_SETTING, JSON.stringify(current));
  window.dispatchEvent(new Event(THEME_EVENT));
}

/** Calls back when the theme setting or the user's pick changes, here or in another tab. */
export function subscribeTheme(callback: () => void): () => void {
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY_SETTING) current = loadCachedSetting();
    if (e.key === KEY_SETTING || e.key?.startsWith("aios.theme.user.")) callback();
  };
  window.addEventListener(THEME_EVENT, callback);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(THEME_EVENT, callback);
    window.removeEventListener("storage", onStorage);
  };
}
