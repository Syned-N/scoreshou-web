/** Auto / Light / Night, saved on this phone. Auto follows the phone's own setting, live. */
export type ThemeChoice = "auto" | "light" | "night";
const KEY = "gs_theme";
const dark = () => typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches;

export function getTheme(): ThemeChoice {
  try { const v = localStorage.getItem(KEY); return v === "light" || v === "night" ? v : "auto"; } catch { return "auto"; }
}

/** Sets data-theme on <html> (styles.css keys the night colours off it) and the browser bar colour. */
export function applyTheme(choice: ThemeChoice = getTheme()) {
  const night = choice === "night" || (choice === "auto" && dark());
  document.documentElement.dataset.theme = night ? "night" : "light";
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", night ? "#121A16" : "#F4ECE1");
}

export function setTheme(choice: ThemeChoice) {
  try { if (choice === "auto") localStorage.removeItem(KEY); else localStorage.setItem(KEY, choice); } catch { /* storage blocked */ }
  applyTheme(choice);
}

/** Keeps Auto in step when the phone switches between light and dark. */
export function watchTheme() {
  if (typeof matchMedia !== "function") return;
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => { if (getTheme() === "auto") applyTheme("auto"); });
}
