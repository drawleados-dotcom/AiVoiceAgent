import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { Check, Lock } from "lucide-react";
import { ThemeSwatch } from "@/components/theme/ThemeSwatch";
import { Button } from "@/components/ui/Button";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { EmptyState, ErrorState, PageLoader } from "@/components/ui/Feedback";
import { Field, Input, Toggle } from "@/components/ui/Form";
import { Page } from "@/components/ui/Page";
import { useResource } from "@/hooks/useResource";
import {
  CUSTOM_FIELDS,
  THEME_MODES,
  THEME_PRESETS,
  announceTheme,
  isHex,
  normalizeCustom,
  previewStyle,
  themeSwatch,
  type AppThemeSetting,
  type CustomColors,
  type ThemeMode,
} from "@/lib/theme";
import { errorMessage } from "@/services/api";
import { appThemeApi } from "@/services/appTheme";
import { useAuthStore } from "@/stores/authStore";
import { toast } from "@/stores/toastStore";
import { cn } from "@/utils/cn";
import { hasPermission } from "@/utils/permissions";

/** Colours as typed: a box may hold a wrong hex while it is being edited. */
interface Draft {
  mode: ThemeMode;
  custom: Record<keyof CustomColors, string>;
  allow_user_choice: boolean;
}

const MODE_NOTES: Record<ThemeMode, string> = {
  default: "The app's standard colours.",
  dark: "Dark panels with light text.",
  custom: "Your own colours, set below.",
};

function toDraft(s: AppThemeSetting): Draft {
  return { mode: s.mode, custom: { ...s.custom }, allow_user_choice: s.allow_user_choice };
}

function sameDraft(a: Draft, b: Draft): boolean {
  return (
    a.mode === b.mode &&
    a.allow_user_choice === b.allow_user_choice &&
    CUSTOM_FIELDS.every(({ key }) => a.custom[key].trim().toLowerCase() === b.custom[key].trim().toLowerCase())
  );
}

export default function AppearanceSettings() {
  const user = useAuthStore((s) => s.user);
  if (!hasPermission(user, "appearance.manage")) {
    return <EmptyState icon={Lock} title="Appearance" description="Only the super admin can change the app's theme." />;
  }
  return <AppearanceForm />;
}

function AppearanceForm() {
  const res = useResource(appThemeApi.admin);
  const [saved, setSaved] = useState<Draft | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!res.data) return;
    const d = toDraft(res.data);
    setSaved(d);
    setDraft(d);
  }, [res.data]);

  const previewCustom = useMemo(() => normalizeCustom(draft?.custom), [draft?.custom]);

  if (res.loading && !draft) return <PageLoader />;
  if (res.error && !draft) return <ErrorState message={res.error} onRetry={res.reload} />;
  if (!draft || !saved) return <PageLoader />;

  const dirty = !sameDraft(draft, saved);
  const valid = CUSTOM_FIELDS.every(({ key }) => isHex(draft.custom[key].trim()));

  const setColour = (key: keyof CustomColors, value: string) => setDraft({ ...draft, custom: { ...draft.custom, [key]: value } });

  const save = async () => {
    setSaving(true);
    try {
      const custom = Object.fromEntries(CUSTOM_FIELDS.map(({ key }) => [key, draft.custom[key].trim().toLowerCase()])) as unknown as CustomColors;
      const result = await appThemeApi.save({ mode: draft.mode, custom, allow_user_choice: draft.allow_user_choice });
      const d = toDraft(result);
      setSaved(d);
      setDraft(d);
      announceTheme(result);
      toast.success("Theme saved.");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Page className="flex max-w-5xl flex-col gap-4">
      <Card>
        <CardHeader title="App theme" />
        <CardBody>
          <div role="radiogroup" aria-label="App theme" className="grid gap-3 sm:grid-cols-3">
            {THEME_MODES.map((m) => {
              const selected = draft.mode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => setDraft({ ...draft, mode: m.id })}
                  className={cn(
                    "flex flex-col gap-3 rounded-lg border bg-white p-3 text-left transition-colors",
                    selected ? "border-accent ring-2 ring-accent/15" : "border-line hover:bg-hover",
                  )}
                >
                  <ThemeSwatch colors={themeSwatch(m.id, previewCustom)} className="h-10 w-full" />
                  <span className="flex items-start gap-2">
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium text-ink">{m.label}</span>
                      <span className="mt-0.5 block text-xs text-muted">{MODE_NOTES[m.id]}</span>
                    </span>
                    {selected && (
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent text-white">
                        <Check className="h-3.5 w-3.5" strokeWidth={2.6} />
                      </span>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Theme Edit — Multi Theme colours" />
        <CardBody className="flex flex-col gap-5">
          <div className="flex flex-wrap gap-2">
            {THEME_PRESETS.map((p) => (
              <button
                key={p.name}
                type="button"
                onClick={() => setDraft({ ...draft, custom: { ...p.colors } })}
                className="flex h-9 items-center gap-2 rounded-md border border-line bg-white px-2.5 text-[13px] font-medium text-ink shadow-xs hover:bg-hover sm:h-8"
              >
                <ThemeSwatch colors={themeSwatch("custom", p.colors)} className="h-4 w-8" />
                {p.name}
              </button>
            ))}
          </div>

          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
            <div className="flex flex-col gap-4">
              {CUSTOM_FIELDS.map(({ key, label }) => {
                const value = draft.custom[key];
                const ok = isHex(value.trim());
                return (
                  <Field key={key} label={label} error={ok ? null : "Use a 6-digit hex colour, like #1a2b3c."}>
                    {(id) => (
                      <div className="flex items-center gap-2">
                        <Input
                          id={id}
                          value={value}
                          onChange={(e) => setColour(key, e.target.value)}
                          aria-invalid={!ok}
                          spellCheck={false}
                          autoComplete="off"
                          maxLength={7}
                          className="max-w-40 font-mono"
                        />
                        <input
                          type="color"
                          aria-label={`${label}: colour picker`}
                          value={ok ? value.trim().toLowerCase() : previewCustom[key]}
                          onChange={(e) => setColour(key, e.target.value)}
                          className="h-10 w-12 shrink-0 cursor-pointer rounded-md border border-line bg-white p-1"
                        />
                      </div>
                    )}
                  </Field>
                );
              })}
            </div>
            <ThemePreview custom={previewCustom} />
          </div>
          {draft.mode !== "custom" && (
            <p className="text-xs text-muted">These colours are used when Multi Theme is selected.</p>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardBody>
          <Toggle
            checked={draft.allow_user_choice}
            onChange={(v) => setDraft({ ...draft, allow_user_choice: v })}
            label="Allow users to change their own theme"
            description="Shows a palette icon in the header. Each user's pick is saved in their own browser and changes only their screen."
          />
        </CardBody>
      </Card>

      <div className="flex justify-end gap-2">
        <Button disabled={!dirty || saving} onClick={() => setDraft(saved)}>
          Discard
        </Button>
        <Button variant="primary" loading={saving} disabled={!dirty || !valid} onClick={() => void save()}>
          Save Theme
        </Button>
      </div>
    </Page>
  );
}

/** A small mock of the app in the chosen colours. It uses the app's own classes, themed by variables set on it. */
function ThemePreview({ custom }: { custom: CustomColors }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[13px] font-medium text-ink">Preview</span>
      <div
        aria-hidden
        style={previewStyle("custom", custom) as CSSProperties}
        className="overflow-hidden rounded-lg border border-line bg-page text-ink"
      >
        <div className="flex h-11 items-center justify-between border-b border-line bg-white px-3">
          <span className="text-[13px] font-semibold text-ink">AIOS</span>
          <span className="flex h-7 items-center rounded-full bg-accent-soft px-3 text-xs font-semibold text-accent-hover">Admin</span>
        </div>
        <div className="flex gap-1 border-b border-line bg-white px-2 py-1.5">
          <span className="rounded-[4px] bg-active px-2.5 py-1 text-xs font-medium text-ink">Active tab</span>
          <span className="rounded-[4px] px-2.5 py-1 text-xs text-muted">Another tab</span>
        </div>
        <div className="p-3">
          <div className="rounded-lg border border-line bg-white">
            <div className="border-b border-line px-3 py-2 text-[13px] font-semibold text-ink">Panel</div>
            <div className="flex flex-col gap-3 p-3">
              <p className="text-[13px] text-ink">
                Main text sits on panels. <span className="text-muted">Secondary text is softer.</span>
              </p>
              <div className="h-8 rounded-md border border-line bg-white px-2.5 text-xs leading-8 text-subtle">Input field</div>
              <div className="flex items-center gap-3">
                <span className="inline-flex h-8 items-center rounded-md bg-accent px-3 text-xs font-medium text-white shadow-sm">Button</span>
                <span className="text-xs font-medium text-accent underline underline-offset-2">A link</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
