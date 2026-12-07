"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";

export type ThemePreference = "auto" | "light" | "dark";
export type ThemeMode = "dark" | "light";
export type DarkSurfaceMode = "graphite" | "oled";
export type AccentTone = "blue" | "emerald" | "amber" | "crimson";

const THEME_PREF_KEY = "proboption_theme_v1";
const SURFACE_KEY = "proboption_surface_v1";
const ACCENT_KEY = "proboption_accent_v1";

interface ThemeContextValue {
  /** Resolved effective light/dark mode currently active on <html> */
  theme: ThemeMode;
  /** User preference: auto (OS), light, or dark */
  preference: ThemePreference;
  /** Dark surface depth: graphite or oled */
  surface: DarkSurfaceMode;
  /** Brand accent tone */
  accent: AccentTone;
  setPreference: (next: ThemePreference) => void;
  setSurface: (next: DarkSurfaceMode) => void;
  setAccent: (next: AccentTone) => void;
  /** Backwards-compatible helpers */
  setTheme: (next: ThemeMode) => void;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: "dark",
  preference: "auto",
  surface: "graphite",
  accent: "blue",
  setPreference: () => {},
  setSurface: () => {},
  setAccent: () => {},
  setTheme: () => {},
  toggleTheme: () => {},
});

function resolveEffectiveTheme(pref: ThemePreference): ThemeMode {
  if (pref === "light" || pref === "dark") return pref;
  if (typeof window !== "undefined" && window.matchMedia) {
    return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
  }
  return "dark";
}

function applyAppearanceToDom(
  resolved: ThemeMode,
  surface: DarkSurfaceMode,
  accent: AccentTone,
) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.dataset.theme = resolved;
  root.dataset.surface = surface;
  root.dataset.accent = accent;
  root.style.colorScheme = resolved;
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (meta) {
    meta.content =
      resolved === "light"
        ? "#F1EBE0"
        : surface === "oled"
          ? "#000000"
          : "#0D0D0C";
  }
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [preference, setPreferenceState] = useState<ThemePreference>("dark");
  const [theme, setThemeState] = useState<ThemeMode>("dark");
  const [surface, setSurfaceState] = useState<DarkSurfaceMode>("graphite");
  const [accent, setAccentState] = useState<AccentTone>("blue");

  useEffect(() => {
    try {
      const savedPref = window.localStorage.getItem(THEME_PREF_KEY);
      const savedSurface = window.localStorage.getItem(SURFACE_KEY);
      const savedAccent = window.localStorage.getItem(ACCENT_KEY);

      const initialPref: ThemePreference =
        savedPref === "auto" || savedPref === "light" || savedPref === "dark"
          ? savedPref
          : "dark";
      const initialSurface: DarkSurfaceMode =
        savedSurface === "oled" || savedSurface === "graphite" ? savedSurface : "graphite";
      const initialAccent: AccentTone =
        savedAccent === "blue" ||
        savedAccent === "emerald" ||
        savedAccent === "amber" ||
        savedAccent === "crimson"
          ? savedAccent
          : "blue";

      const resolved = resolveEffectiveTheme(initialPref);
      setPreferenceState(initialPref);
      setThemeState(resolved);
      setSurfaceState(initialSurface);
      setAccentState(initialAccent);
      applyAppearanceToDom(resolved, initialSurface, initialAccent);
    } catch {
      // Ignore storage errors in restricted environments
    }
  }, []);

  // React to OS theme changes while in Auto mode
  useEffect(() => {
    if (preference !== "auto" || typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => {
      const resolved: ThemeMode = mq.matches ? "dark" : "light";
      setThemeState(resolved);
      applyAppearanceToDom(resolved, surface, accent);
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [accent, preference, surface]);

  const setPreference = useCallback(
    (next: ThemePreference) => {
      const resolved = resolveEffectiveTheme(next);
      setPreferenceState(next);
      setThemeState(resolved);
      applyAppearanceToDom(resolved, surface, accent);
      try {
        window.localStorage.setItem(THEME_PREF_KEY, next);
      } catch {
        // ignore
      }
    },
    [accent, surface],
  );

  const setSurface = useCallback(
    (next: DarkSurfaceMode) => {
      setSurfaceState(next);
      applyAppearanceToDom(theme, next, accent);
      try {
        window.localStorage.setItem(SURFACE_KEY, next);
      } catch {
        // ignore
      }
    },
    [accent, theme],
  );

  const setAccent = useCallback(
    (next: AccentTone) => {
      setAccentState(next);
      applyAppearanceToDom(theme, surface, next);
      try {
        window.localStorage.setItem(ACCENT_KEY, next);
      } catch {
        // ignore
      }
    },
    [surface, theme],
  );

  const setTheme = useCallback(
    (next: ThemeMode) => {
      setPreference(next);
    },
    [setPreference],
  );

  const toggleTheme = useCallback(() => {
    setPreference(theme === "dark" ? "light" : "dark");
  }, [setPreference, theme]);

  return (
    <ThemeContext.Provider
      value={{
        theme,
        preference,
        surface,
        accent,
        setPreference,
        setSurface,
        setAccent,
        setTheme,
        toggleTheme,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}
