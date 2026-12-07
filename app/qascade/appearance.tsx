"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { inkTransition } from "./ink-transition";

type Theme = "light" | "dark";
type Appearance = { theme: Theme; setTheme: (theme: Theme, origin?: HTMLElement) => void };
const AppearanceContext = createContext<Appearance | null>(null);

export function AppearanceProvider({ children }: { children: ReactNode }) {
  const [theme, setCurrent] = useState<Theme>("light");
  const busy = useRef(false);
  const cancelTransition = useRef<(() => void) | null>(null);
  useEffect(() => () => cancelTransition.current?.(), []);
  useEffect(() => {
    let saved: string | null = null;
    try { saved = localStorage.getItem("qascade.appearance"); } catch { /* Preferences are optional when storage is unavailable. */ }
    const value = saved === "dark" ? "dark" : "light";
    document.documentElement.classList.toggle("dark", value === "dark");
    setCurrent(value);
  }, []);
  const setTheme = useCallback((value: Theme, origin?: HTMLElement) => {
    if (busy.current || document.documentElement.classList.contains("dark") === (value === "dark")) return;
    busy.current = true;
    cancelTransition.current = inkTransition(() => {
      flushSync(() => {
        setCurrent(value);
        document.documentElement.classList.toggle("dark", value === "dark");
      });
      try { localStorage.setItem("qascade.appearance", value); } catch { /* Theme still applies in this tab. */ }
    }, origin, () => { busy.current = false; });
  }, []);
  return <AppearanceContext.Provider value={{ theme, setTheme }}>{children}</AppearanceContext.Provider>;
}

export function useAppearance() {
  const appearance = useContext(AppearanceContext);
  if (!appearance) throw new Error("AppearanceProvider is required.");
  return appearance;
}
