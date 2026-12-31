import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, ApiError, errMsg } from "./api";
import type { GameDb, Payment, Round, RoundPlayer } from "./types";
import type { Course, PlayerLite, Scores } from "../engine";

interface State {
  round: Round | null;
  players: RoundPlayer[];
  games: GameDb[];
  payments: Payment[];
  scores: Scores;
  loaded: boolean;
  error: string | null;
}

interface Snapshot {
  rev: number; same?: boolean;
  round: Round; players: RoundPlayer[]; games: GameDb[]; payments: Payment[];
  scores: { player_id: string; hole: number; strokes: number }[];
}

const empty: State = { round: null, players: [], games: [], payments: [], scores: {}, loaded: false, error: null };
const POLL_MS = 3000;

/** Loads one round and keeps it live by polling every few seconds; score edits save optimistically. */
export function useRound(id: string, onError: (m: string) => void) {
  const [s, setS] = useState<State>(empty);
  const pending = useRef(new Map<string, number | null>()); // "pid:hole" -> value awaiting save
  const timers = useRef(new Map<string, number>());
  const rev = useRef<number | null>(null);
  const busy = useRef(false);
  // Scores typed on this phone that the server hasn't confirmed yet: shown as "Saving…".
  const [saving, setSaving] = useState(0);
  const synced = () => setSaving(pending.current.size);

  const load = useCallback(async (force = true) => {
    if (busy.current && !force) return;
    busy.current = true;
    try {
      const q = !force && rev.current != null ? `?rev=${rev.current}` : "";
      const d = await api<Snapshot>("GET", `/rounds/${id}${q}`);
      if (d.same) return;
      rev.current = d.rev;
      const scores: Scores = {};
      d.players.forEach((pl) => { scores[pl.id] = Array(18).fill(null); });
      d.scores.forEach((row) => { if (scores[row.player_id]) scores[row.player_id][row.hole - 1] = row.strokes; });
      pending.current.forEach((v, k) => {
        const [pid, hole] = k.split(":");
        if (scores[pid]) scores[pid][+hole - 1] = v;
      });
      setS({
        round: { ...d.round, par: d.round.par.map(Number), si: d.round.si.map(Number) },
        players: d.players.map((x) => ({ ...x, handicap: Number(x.handicap) })),
        games: d.games,
        payments: (d.payments ?? []).map((x) => ({ ...x, amount: Number(x.amount) })),  // money-free server (D-031) sends none
        scores,
        loaded: true,
        error: null,
      });
    } catch (e) {
      if (e instanceof ApiError && e.offline) { setS((x) => (x.loaded ? x : { ...x, loaded: true, error: e.message })); return; }
      setS((x) => ({ ...x, loaded: true, error: errMsg(e) }));
    } finally { busy.current = false; }
  }, [id]);

  useEffect(() => {
    setS(empty);
    rev.current = null;
    load();
    const tick = window.setInterval(() => { if (document.visibilityState === "visible") load(false); }, POLL_MS);
    const onVis = () => { if (document.visibilityState === "visible") load(false); };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("online", onVis);
    return () => {
      window.clearInterval(tick);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("online", onVis);
    };
  }, [id, load]);

  const setScore = useCallback((pid: string, hole: number, value: number | null) => {
    const key = `${pid}:${hole}`;
    pending.current.set(key, value);
    synced();
    setS((x) => {
      const arr = (x.scores[pid] || Array(18).fill(null)).slice();
      arr[hole - 1] = value;
      return { ...x, scores: { ...x.scores, [pid]: arr } };
    });
    window.clearTimeout(timers.current.get(key));
    timers.current.set(key, window.setTimeout(async function save() {
      const v = pending.current.get(key);
      try {
        await api("PUT", `/rounds/${id}/scores`, { player_id: pid, hole, strokes: v });
        if (pending.current.get(key) === v) pending.current.delete(key);
        synced();
      } catch (e) {
        if (e instanceof ApiError && e.offline) { timers.current.set(key, window.setTimeout(save, 4000)); return; }
        onError(errMsg(e));
        pending.current.delete(key);
        synced();
        load();
      }
    }, 400));
  }, [id, onError, load]);

  const course: Course | null = useMemo(() => (s.round ? { par: s.round.par, si: s.round.si, start: s.round.start_hole === 10 ? 10 : 1 } : null), [s.round]);
  const lite: PlayerLite[] = useMemo(() => s.players.map((p) => ({ id: p.id, name: p.name, handicap: p.handicap })), [s.players]);
  const reload = useCallback(() => load(true), [load]);

  return { ...s, course, lite, reload, setScore, saving };
}
