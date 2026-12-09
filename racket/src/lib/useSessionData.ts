import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError, errMsg } from "./api";
import type { Match, Payment, Session, SPlayer } from "./types";

interface State { session: Session | null; players: SPlayer[]; matches: Match[]; payments: Payment[]; loaded: boolean; error: string | null }
const empty: State = { session: null, players: [], matches: [], payments: [], loaded: false, error: null };

/** Loads one session and keeps it live by polling every 2 seconds while the screen is visible. */
export function useSessionData(id: string) {
  const [s, setS] = useState<State>(empty);
  const rev = useRef<number | null>(null);
  const busy = useRef(false);

  const load = useCallback(async (force = true) => {
    if (busy.current && !force) return;
    busy.current = true;
    try {
      const q = !force && rev.current != null ? `?rev=${rev.current}` : "";
      const d = await api<{ rev: number; same?: boolean } & Omit<State, "loaded" | "error">>("GET", `/sessions/${id}${q}`);
      if (d.same) return;
      rev.current = d.rev;
      setS({
        session: { ...d.session!, stake: Number(d.session!.stake) },
        players: d.players, matches: d.matches.map((m) => ({ ...m, stake: Number(m.stake) })),
        payments: d.payments.map((p) => ({ ...p, amount: Number(p.amount) })), loaded: true, error: null,
      });
    } catch (e) {
      if (e instanceof ApiError && e.offline) { setS((x) => (x.loaded ? x : { ...x, loaded: true, error: e.message })); return; }
      setS((x) => ({ ...x, loaded: true, error: errMsg(e) }));
    } finally { busy.current = false; }
  }, [id]);

  useEffect(() => {
    setS(empty); rev.current = null; load();
    const t = window.setInterval(() => { if (document.visibilityState === "visible") load(false); }, 2000);
    const onVis = () => { if (document.visibilityState === "visible") load(false); };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("online", onVis);
    return () => { window.clearInterval(t); document.removeEventListener("visibilitychange", onVis); window.removeEventListener("online", onVis); };
  }, [id, load]);

  /** Apply a change locally right away (used by live scoring), before the next poll confirms it. */
  const patchMatch = useCallback((mid: string, f: (m: Match) => Match) => setS((x) => ({ ...x, matches: x.matches.map((m) => (m.id === mid ? f(m) : m)) })), []);

  return { ...s, reload: () => load(true), patchMatch };
}
