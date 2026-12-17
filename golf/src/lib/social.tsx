import { useEffect, useRef, useState } from "react";
import { api } from "./api";

/** Sign in with Google, Apple or Facebook. Each provider shows only once its app id is set on the server. */
export type Provider = "google" | "apple" | "facebook";
export type AuthConfig = Record<Provider, string | null>;
export interface AuthResult { token?: string; profile: unknown; linked?: Provider; created?: boolean }

let cfg: Promise<AuthConfig> | null = null;
export const authConfig = () => (cfg ||= api<AuthConfig>("GET", "/auth/config").catch(() => ({ google: null, apple: null, facebook: null })));

const scripts = new Map<string, Promise<void>>();
function loadScript(src: string): Promise<void> {
  if (!scripts.has(src)) scripts.set(src, new Promise((ok, bad) => {
    const s = document.createElement("script");
    s.src = src; s.async = true; s.onload = () => ok(); s.onerror = () => { scripts.delete(src); bad(new Error("Couldn't load the sign-in button. Check your connection.")); };
    document.head.appendChild(s);
  }));
  return scripts.get(src)!;
}
const nonce = () => api<{ nonce: string }>("POST", "/auth/nonce").then((r) => r.nonce);

/* eslint-disable @typescript-eslint/no-explicit-any */
declare global { interface Window { google?: any; AppleID?: any; FB?: any; fbAsyncInit?: () => void } }

async function apple(clientId: string): Promise<{ id_token: string; name?: string }> {
  await loadScript("https://appleid.cdn-apple.com/appleauth/static/jsapi/appleid/1/en_US/appleid.auth.js");
  window.AppleID.auth.init({ clientId, scope: "name", redirectURI: `${location.origin}/`, usePopup: true, nonce: await nonce() });
  const r = await window.AppleID.auth.signIn();
  const n = r.user?.name ? [r.user.name.firstName, r.user.name.lastName].filter(Boolean).join(" ") : undefined;
  return { id_token: r.authorization.id_token, name: n };
}

async function facebook(appId: string): Promise<{ access_token: string }> {
  await loadScript("https://connect.facebook.net/en_US/sdk.js");
  window.FB.init({ appId, cookie: false, xfbml: false, version: "v21.0" });
  return new Promise((ok, bad) => window.FB.login((r: any) => (r.authResponse?.accessToken ? ok({ access_token: r.authResponse.accessToken }) : bad(new Error("cancelled"))), { scope: "public_profile" }));
}

/**
 * The sign-in buttons. mode "signin" on the welcome screen (makes or finds the player),
 * "link" in Profile (adds the account to the player signed in on this phone).
 */
export function SocialButtons({ mode, only, onDone, onError, onShown }: { mode: "signin" | "link"; only?: Provider[]; onDone: (r: AuthResult) => void; onError: (m: string) => void; onShown?: (any: boolean) => void }) {
  const [c, setC] = useState<AuthConfig | null>(null);
  const [busy, setBusy] = useState<Provider | null>(null);
  const gRef = useRef<HTMLDivElement>(null);
  const show = (p: Provider) => !!c?.[p] && (!only || only.includes(p));
  useEffect(() => { authConfig().then((x) => { setC(x); onShown?.((["google", "apple", "facebook"] as Provider[]).some((p) => !!x[p] && (!only || only.includes(p)))); }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const send = async (p: Provider, body: object) => {
    try { onDone(await api<AuthResult>("POST", `/auth/${p}`, body)); }
    catch (e) { onError(e instanceof Error ? e.message : String(e)); }
  };

  // Google draws its own button; each press uses a fresh one-time nonce.
  useEffect(() => {
    if (!c?.google || !show("google") || !gRef.current) return;
    let live = true;
    const draw = async () => {
      try {
        await loadScript("https://accounts.google.com/gsi/client");
        if (!live || !gRef.current) return;
        window.google.accounts.id.initialize({
          client_id: c.google, nonce: await nonce(), ux_mode: "popup", use_fedcm_for_prompt: true,
          callback: async (r: { credential: string }) => { setBusy("google"); await send("google", { id_token: r.credential }); setBusy(null); if (live) draw(); },
        });
        window.google.accounts.id.renderButton(gRef.current, { theme: "outline", size: "large", shape: "pill", text: mode === "link" ? "continue_with" : "signin_with", width: 300 });
      } catch (e) { onError(e instanceof Error ? e.message : String(e)); }
    };
    draw();
    return () => { live = false; };
  }, [c, mode]); // eslint-disable-line react-hooks/exhaustive-deps

  async function press(p: "apple" | "facebook") {
    setBusy(p);
    try { await send(p, p === "apple" ? await apple(c!.apple!) : await facebook(c!.facebook!)); }
    catch (e) {
      const m = e instanceof Error ? e.message : String((e as { error?: string })?.error || e);
      if (!/cancel|popup_closed/i.test(m)) onError(m);
    } finally { setBusy(null); }
  }

  if (!c || !(["google", "apple", "facebook"] as Provider[]).some(show)) return null;
  return (
    <div className="social">
      {show("google") && <div className="gbtn" ref={gRef} aria-label="Sign in with Google" />}
      {show("apple") && <button type="button" className="sbtn apple" disabled={busy != null} onClick={() => press("apple")}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M16.4 12.6c0-2.4 2-3.5 2-3.6-1.1-1.6-2.8-1.8-3.4-1.8-1.4-.1-2.8.9-3.5.9s-1.9-.9-3.1-.8c-1.6 0-3 .9-3.8 2.3-1.6 2.8-.4 7 1.2 9.3.8 1.1 1.7 2.4 2.9 2.3 1.2 0 1.6-.7 3-.7s1.8.7 3 .7c1.3 0 2.1-1.1 2.8-2.3.9-1.3 1.3-2.6 1.3-2.6s-2.4-1-2.4-3.7zM14.2 5.6c.6-.8 1.1-1.9 1-3-1 0-2.1.6-2.8 1.4-.6.7-1.1 1.8-1 2.9 1 .1 2.1-.5 2.8-1.3z" /></svg>
        {mode === "link" ? "Continue with Apple" : "Sign in with Apple"}</button>}
      {show("facebook") && <button type="button" className="sbtn facebook" disabled={busy != null} onClick={() => press("facebook")}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M24 12a12 12 0 1 0-13.9 11.9v-8.4H7.1V12h3V9.4c0-3 1.8-4.7 4.5-4.7 1.3 0 2.7.2 2.7.2v3h-1.5c-1.5 0-2 .9-2 1.9V12h3.4l-.5 3.5h-2.9v8.4A12 12 0 0 0 24 12z" /></svg>
        Continue with Facebook</button>}
    </div>
  );
}
