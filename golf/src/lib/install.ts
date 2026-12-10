/**
 * iPhone Home Screen apps keep their own storage, separate from Safari, so they can't see the
 * sign-in Safari saved. Safari puts a one-time code in the address (?install=CODE) before the
 * person adds the page to the Home Screen; the Home Screen app trades it for its own sign-in.
 */
export const INSTALL_PARAM = "install";

export function isStandalone(): boolean {
  return (typeof matchMedia === "function" && matchMedia("(display-mode: standalone)").matches)
    || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

export function isIOS(): boolean {
  const ua = navigator.userAgent;
  return /iPhone|iPad|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

/** Pulls the token out of a pasted phone link (https://golfshou.com/device#TOKEN) or a bare token. */
export function tokenFromLink(text: string): string | null {
  const t = text.trim();
  const m = t.match(/#([A-Za-z0-9]{20,})/);
  if (m) return m[1];
  return /^[A-Za-z0-9]{20,}$/.test(t) ? t : null;
}
