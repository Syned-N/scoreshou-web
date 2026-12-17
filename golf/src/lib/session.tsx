import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { api, ApiError, getToken, setToken } from "./api";
import type { Profile } from "./types";
import { INSTALL_PARAM, isStandalone } from "./install";

interface Ctx {
  profile: Profile | null;
  loading: boolean;
  signUp: (name: string) => Promise<void>;
  signInWithToken: (token: string) => Promise<boolean>;
  adopt: (token: string, profile: Profile) => void;
  notice: string | null;
  refreshProfile: () => Promise<void>;
  signOut: () => void;
  toast: (msg: string) => void;
}

const SessionCtx = createContext<Ctx>(null as unknown as Ctx);
export const useSession = () => useContext(SessionCtx);

const num = (p: Profile): Profile => ({ ...p, handicap: p.handicap == null ? null : Number(p.handicap) });

export function SessionProvider({ children }: { children: ReactNode }) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const refreshProfile = useCallback(async () => {
    if (!getToken()) { setProfile(null); return; }
    try { setProfile(num(await api<Profile>("GET", "/me"))); }
    catch (e) { if (e instanceof ApiError && e.status === 401) { setToken(null); setProfile(null); } else throw e; }
  }, []);

  useEffect(() => {
    // A "use on another phone" link carries the token in the hash: /device#<token>
    if (location.pathname === "/device" && location.hash.length > 20) {
      setToken(decodeURIComponent(location.hash.slice(1)));
      history.replaceState(null, "", "/");
    }
    // Home Screen app opened from a bookmark that carries a one-time code: swap it for this app's own sign-in.
    const params = new URLSearchParams(location.search);
    const install = params.get(INSTALL_PARAM);
    let claim: Promise<unknown> = Promise.resolve();
    if (install && isStandalone()) {
      params.delete(INSTALL_PARAM);
      const rest = params.toString();
      history.replaceState(null, "", location.pathname + (rest ? `?${rest}` : "") + location.hash);
      if (!getToken()) {
        claim = api<{ token: string }>("POST", "/install-claim", { code: install })
          .then((r) => setToken(r.token))
          .catch((e) => setNotice(e instanceof Error ? e.message : String(e)));
      }
    }
    let tries = 0;
    const go = () => claim.then(refreshProfile).then(() => setLoading(false)).catch(() => {
      // Offline at launch: keep retrying rather than signing the phone out.
      if (++tries < 30) setTimeout(go, 2000); else setLoading(false);
    });
    go();
  }, [refreshProfile]);

  const signUp = useCallback(async (name: string) => {
    const r = await api<{ token: string; profile: Profile }>("POST", "/me", { name });
    setToken(r.token);
    setProfile(num(r.profile));
  }, []);

  const signInWithToken = useCallback(async (token: string) => {
    const before = getToken();
    setToken(token);
    try { setProfile(num(await api<Profile>("GET", "/me"))); setNotice(null); return true; }
    catch { setToken(before); return false; }
  }, []);

  /** A sign-in that came back with its own token (Google, Apple, Facebook). */
  const adopt = useCallback((token: string, p: Profile) => { setToken(token); setProfile(num(p)); setNotice(null); }, []);

  const signOut = useCallback(() => { setToken(null); setProfile(null); }, []);

  const toast = useCallback((m: string) => {
    setMsg(m);
    window.clearTimeout((toast as unknown as { t?: number }).t);
    (toast as unknown as { t?: number }).t = window.setTimeout(() => setMsg(null), 3200);
  }, []);

  return (
    <SessionCtx.Provider value={{ profile, loading, signUp, signInWithToken, adopt, notice, refreshProfile, signOut, toast }}>
      {children}
      {msg && <div className="toast" role="status">{msg}</div>}
    </SessionCtx.Provider>
  );
}
