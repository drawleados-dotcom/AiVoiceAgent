import { create } from "zustand";
import { settingsApi } from "@/services/settings";
import type { ApplicationSettings } from "@/types/settings";

const DEFAULTS: ApplicationSettings = {
  timezone: "Asia/Kolkata",
  date_format: "DD MMM YYYY",
  week_starts_on: "monday",
};

interface AppSettingsState {
  app: ApplicationSettings;
  load: () => Promise<void>;
  setApp: (app: ApplicationSettings) => void;
}

export const useAppSettings = create<AppSettingsState>((set) => ({
  app: DEFAULTS,
  load: async () => {
    try {
      const all = await settingsApi.all();
      set({ app: { ...DEFAULTS, ...all.application } });
    } catch {
      /* keep defaults */
    }
  },
  setApp: (app) => set({ app }),
}));
