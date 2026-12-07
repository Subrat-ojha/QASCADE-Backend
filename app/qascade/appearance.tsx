"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";

type Theme = "light" | "dark";
type Appearance = { theme: Theme; setTheme: (theme: Theme) => void };
const AppearanceContext = createContext<Appearance | null>(null);

export function AppearanceProvider({ children }: { children: ReactNode }) {
  const [theme, setCurrent] = useState<Theme>("light");
  useEffect(() => {
    let saved: string | null = null;
    try { saved = localStorage.getItem("qascade.appearance"); } catch { /* Preferences are optional when storage is unavailable. */ }
    const value = saved === "dark" ? "dark" : "light";
    document.documentElement.classList.toggle("dark", value === "dark");
    setCurrent(value);
  }, []);
  const setTheme = useCallback((value: Theme) => {
    setCurrent(value);
    document.documentElement.classList.toggle("dark", value === "dark");
    try { localStorage.setItem("qascade.appearance", value); } catch { /* Theme still applies in this tab. */ }
  }, []);
  return <AppearanceContext.Provider value={{ theme, setTheme }}>{children}</AppearanceContext.Provider>;
}

export function useAppearance() {
  const appearance = useContext(AppearanceContext);
  if (!appearance) throw new Error("AppearanceProvider is required.");
  return appearance;
}
