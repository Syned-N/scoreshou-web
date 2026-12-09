import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useSData } from "./SessionPage";
import { TopBar } from "../App";
import { api, ApiError, errMsg } from "../lib/api";
import { replay, padelPointLabel, rulesText, scoreLine, outcomeOf, type Side } from "../engine/rally";
import { ResultForm } from "./MatchesTab";

/** Live scoring for one match. Tap the side that won the rally. */
export default function MatchPage() {
  const { id = "", mid = "" } = useParams();
  const d = useSData(id);
  const nav = useNavigate();
  const m = d.matches.find((x) => x.id === mid);

  // Rallies tapped on this phone but not yet confirmed by the server: shown straight away, sent one at a time in order.
  const [local, setLocal] = useState<Side[] | null>(null);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const pendingN = useRef(0);
  const [typing, setTyping] = useState(false);
  const { reload, toast } = d;

  const send = useCallback((path: string, body: object) => {
    pendingN.current++;
    queue.current = queue.current.then(async () => {
      try { await api("POST", path, body); }
      catch (e) {
        pendingN.current = 0;
        setLocal(null);
        toast(e instanceof ApiError && e.status === 409 ? `${e.message} Showing the latest score.` : errMsg(e));
        reload();
        throw e;
      } finally { if (pendingN.current > 0) pendingN.current--; }
      if (pendingN.current === 0) { setLocal(null); reload(); }
    }).catch(() => { /* already handled; keep the queue alive */ });
  }, [reload, toast]);

  useEffect(() => { setLocal(null); pendingN.current = 0; }, [mid]);

  if (!d.loaded) return <><TopBar title="Match" back={`/s/${id}`} /><div className="center muted">Loading…</div></>;
  if (!m) return <><TopBar title="Match" back={`/s/${id}`} /><div className="page"><div className="card">This match was deleted.</div></div></>;

  const log = local ?? m.log;
  const typed = !!m.result && m.log.length === 0;
  const st = replay(m.rules, log, m.first_server);
  const out = typed ? m.result : outcomeOf(m.rules, st);
  const live = d.live && !typed;

  function tap(w: Side) {
    if (!live || st.done || !m) return;
    if (navigator.vibrate) navigator.vibrate(15);
    const base = local ?? m.log;
    setLocal([...base, w]);
    send(`/matches/${m.id}/rally`, { winner: w, n: base.length });
  }
  function undo() {
    if (!m) return;
    const base = local ?? m.log;
    if (!base.length) return;
    setLocal(base.slice(0, -1));
    send(`/matches/${m.id}/undo`, { n: base.length });
  }
  async function setFirst(s: Side) {
    try { await api("PATCH", `/matches/${m!.id}`, { first_server: s }); reload(); } catch (e) { toast(errMsg(e)); }
  }
  async function reset() {
    try { await api("POST", `/matches/${m!.id}/reset`); setTyping(false); reload(); } catch (e) { toast(errMsg(e)); }
  }

  const next = d.matches.find((x) => x.id !== m.id && x.status !== "done");
  const pickle = m.rules.sport === "pickleball";
  const unitName = pickle ? "Games" : "Sets";
  const big = (k: Side) => {
    if (pickle) return k === "A" ? st.cur.a : st.cur.b;
    if (st.tiebreak) return k === "A" ? st.pts!.a : st.pts!.b;
    return padelPointLabel(m.rules as never, k === "A" ? st.pts!.a : st.pts!.b, k === "A" ? st.pts!.b : st.pts!.a);
  };
  const side = (k: Side) => {
    const ids = k === "A" ? m.team_a : m.team_b;
    const serving = !st.done && st.serving === k && !typed;
    return (
      <button className={`team team-${k} ${serving ? "serving" : ""} ${out ? (out.winner === k ? "won" : "lost") : ""}`} onClick={() => tap(k)} disabled={!live || st.done}
        aria-label={`Point to ${d.team(ids)}`}>
        <span className="tnames">{ids.map((p) => <span key={p} className="ellipsis">{d.nameOf(p)}</span>)}</span>
        <span className="tscore">{typed ? (k === "A" ? m.result!.won.A : m.result!.won.B) : big(k)}</span>
        <span className="tmeta">
          {!typed && <span>{unitName} <b>{k === "A" ? st.won.A : st.won.B}</b></span>}
          {!pickle && !typed && <span>Games <b>{k === "A" ? st.cur.a : st.cur.b}</b></span>}
          {serving && <span className="serve"><i className="ballicon" aria-hidden="true" /> Serving{st.serverNum ? ` · server ${st.serverNum}` : ""}</span>}
        </span>
      </button>
    );
  };

  return (
    <>
      <TopBar title={`Court ${m.court}${m.round_no ? ` · Round ${m.round_no}` : ""}`} back={`/s/${id}?tab=matches`} />
      <main className="page scoring">
        <p className="small muted center-t">{rulesText(m.rules)}</p>

        {!typed && !st.done && (
          <div className="callbox" aria-live="polite">
            <span className="small muted">{pickle ? "Call" : "Score"}</span>
            <b>{st.call}</b>
          </div>
        )}

        {side("A")}
        {side("B")}

        {log.length === 0 && live && !typed && (
          <div className="card stack-s">
            <span className="lbl">Who serves first?</span>
            <div className="seg" role="group" aria-label="First server">
              <button aria-pressed={m.first_server === "A"} onClick={() => setFirst("A")}>{d.team(m.team_a)}</button>
              <button aria-pressed={m.first_server === "B"} onClick={() => setFirst("B")}>{d.team(m.team_b)}</button>
            </div>
          </div>
        )}

        {live && <p className="small muted center-t">{st.done ? "Match over." : "Tap the side that won the rally."}</p>}

        {live && log.length > 0 && (
          <button className="undo" onClick={undo}>↶ Undo last rally</button>
        )}

        {(st.done_units.length > 0 || typed) && (
          <div className="card stack-s">
            <b>{typed ? "Final score (typed in)" : `${unitName} so far`}</b>
            <span className="num big">{typed ? scoreLine(m.rules, m.result!.units) : scoreLine(m.rules, st.done_units)}</span>
          </div>
        )}

        {out && (
          <div className="card stack winbox">
            <b className="big">{d.team(out.winner === "A" ? m.team_a : m.team_b)} win</b>
            {m.stake > 0 && <span className="small muted">${m.stake} from each player on the other side.</span>}
            {next && <button className="primary" onClick={() => nav(`/s/${id}/m/${next.id}`)}>Next: {d.team(next.team_a)} v {d.team(next.team_b)}</button>}
            <Link className="btn" to={`/s/${id}?tab=matches`}>Back to matches</Link>
          </div>
        )}

        {d.live && (
          <div className="row gap-s wrap center-row">
            {!typing && <button className="ghost small" onClick={() => setTyping(true)}>Type the final score instead</button>}
            {(log.length > 0 || typed) && <button className="ghost small danger" onClick={reset}>Reset this match</button>}
          </div>
        )}
        {typing && <div className="card"><ResultForm m={m} d={d} done={() => setTyping(false)} /></div>}
      </main>
    </>
  );
}
