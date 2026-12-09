import type { ThemeMode } from "./types";

export function applyThemeMode(theme: ThemeMode = "system"): void {
  if (typeof document === "undefined") return;

  const preference = theme || "system";
  const systemDark =
    typeof matchMedia !== "undefined" && matchMedia("(prefers-color-scheme: dark)").matches;
  const resolved = preference === "system" ? (systemDark ? "dark" : "light") : preference;

  document.documentElement.dataset.themePreference = preference;
  document.documentElement.dataset.theme = resolved;
}
