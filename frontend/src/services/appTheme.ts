import type { AppThemeSetting } from "@/lib/theme";
import { api } from "@/services/api";

export interface AdminAppTheme extends AppThemeSetting {
  updated_at: string | null;
  updated_by: number | null;
}

export const appThemeApi = {
  /** Public: the login page uses the theme too. */
  get: () => api.get<AppThemeSetting>("/app-theme", { skipAuthHandler: true }).then((r) => r.data),
  admin: () => api.get<AdminAppTheme>("/admin/app-theme").then((r) => r.data),
  save: (value: AppThemeSetting) => api.put<AdminAppTheme>("/admin/app-theme", value).then((r) => r.data),
};
