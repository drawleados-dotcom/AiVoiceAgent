import { create } from "zustand";

const COLLAPSE_KEY = "aios.sidebarCollapsed";

interface UiState {
  sidebarCollapsed: boolean;
  navDrawerOpen: boolean;
  toggleSidebar: () => void;
  setNavDrawerOpen: (open: boolean) => void;
}

export const useUiStore = create<UiState>((set, get) => ({
  sidebarCollapsed: localStorage.getItem(COLLAPSE_KEY) === "1",
  navDrawerOpen: false,
  toggleSidebar: () => {
    const next = !get().sidebarCollapsed;
    localStorage.setItem(COLLAPSE_KEY, next ? "1" : "0");
    set({ sidebarCollapsed: next });
  },
  setNavDrawerOpen: (open) => set({ navDrawerOpen: open }),
}));
