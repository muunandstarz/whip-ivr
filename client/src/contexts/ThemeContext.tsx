import React, { createContext, useContext, useEffect, useState } from "react";

export type Theme = "light" | "dark" | "high-contrast";

interface ThemeContextType {
  theme: Theme;
  setTheme: (t: Theme) => void;
  // legacy compat
  toggleTheme?: () => void;
  switchable: boolean;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

const STORAGE_KEY = "whip-theme";

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<Theme>(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored === "light" || stored === "dark" || stored === "high-contrast") {
        return stored;
      }
    } catch {
      // Storage can be unavailable or blocked; the theme still works in memory.
    }
    return "light";
  });

  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove("dark", "high-contrast");
    if (theme === "dark") root.classList.add("dark");
    if (theme === "high-contrast") root.classList.add("high-contrast");
    try {
      localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      // A persistence failure must not prevent applying or changing the theme.
    }
  }, [theme]);

  const setTheme = (t: Theme) => setThemeState(t);
  const toggleTheme = () => setThemeState(current => current === "light" ? "dark" : "light");

  return (
    <ThemeContext.Provider value={{ theme, setTheme, toggleTheme, switchable: true }}>
      {children}
    </ThemeContext.Provider>
  );
}

/** For shared controls that can also render outside the application provider. */
export function useOptionalTheme() {
  return useContext(ThemeContext);
}

export function useTheme() {
  const context = useOptionalTheme();
  if (!context) throw new Error("useTheme must be used within ThemeProvider");
  return context;
}
