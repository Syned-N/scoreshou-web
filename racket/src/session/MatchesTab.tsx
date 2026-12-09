import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import type { SData } from "./SessionPage";
import type { Match } from "../lib/types";
import { api, errMsg } from "../lib/api";
import { resultOf, statusLine } from "./util";
import { checkResult, rulesText, type Rules } from "../engine/rally";
import { rotation, fixedRoundRobin, historyOf, type RoundPlan } from "../engine/session";
import RulesForm from "./RulesForm";

export default function MatchesTab({ d }: { d: SData }) {
  const [mode, setMode] = useState<"" | "match" | "rotation">("");
  const s = d.session!;
  const rounds = useMemo(() => {
    const by = new Map<number, Match[]>();
    d.matches.forEach((m) => { const k = m.round_no; by.set(k, [...(by.get(k) || []), m]); });
    return [...by.entries()].sort((a, b) => a[0] - b[0]);
  }, [d.matches]);
  const nextUp = d.matches.find((m) => m.status !== "done");

  return (
    <div className="stack">
      {d.live && (
        <div className="row gap">
          <button className={mode === "match" ? "" : "primary"} onClick={() => setMode(mode === "match" ? "" : "match")}>{mode === "match" ? "Cancel" : "+ Match"}</button>
          <button className={mode === "rotation" ? "" : "primary"} onClick={() => setMode(mode === "rotation" ? "" : "rotation")}>{mode === "rotation" ? "Cancel" : "Plan rounds"}</button>
        </div>
      )}
      {mode === "match" && <AddMatch d={d} done={() => setMode("")} />}
      {mode === "rotation" && <PlanRounds d={d} done={() => setMode("")} />}
      <p className="small muted">{rulesText(s.rules)}{s.stake ? ` · $${s.stake} a match` : ""}</p>

      {!d.matches.length && !mode && (
        <div className="card muted">No matches yet. Tap “Plan rounds” to mix partners across your courts, or “+ Match” for one game.</div>
      )}
      {nextUp && <Link className="btn primary block big" to={`/s/${s.id}/m/${nextUp.id}`}>{nextUp.status === "live" ? "Continue" : "Score"}: {d.team(nextUp.team_a)} v {d.team(nextUp.team_b)}</Link>}

      {rounds.map(([no, ms]) => {
        const playing = new Set(ms.flatMap((m) => [...m.team_a, ...m.team_b]));
        const sitting = d.players.filter((p) => !playing.has(p.id));
        return (
          <section key={no} className="stack-s">
            <h2>{no ? `Round ${no}` : "Matches"}</h2>
            {ms.map((m) => <MatchCard key={m.id} m={m} d={d} />)}
            {no > 0 && sitting.length > 0 && <p className="small muted">Sitting out: {sitting.map((p) => p.name).join(", ")}</p>}
          </section>
        );
      })}
    </div>
  );
}

function MatchCard({ m, d }: { m: Match; d: SData }) {
  const [entering, setEntering] = useState(false);
  const [armed, setArmed] = useState(false);
  const r = m.status === "done" ? resultOf(m) : null;
  const mine = d.meId && [...m.team_a, ...m.team_b].includes(d.meId);
  async function del() {
    if (!armed) { setArmed(true); setTimeout(() => setArmed(false), 3500); return; }
    try { await api("DELETE", `/matches/${m.id}`); d.reload(); } catch (e) { d.toast(errMsg(e)); }
  }
  const side = (ids: string[], k: "A" | "B") => (
    <div className={`mside ${r ? (r.winner === k ? "won" : "lost") : ""}`}>
      <span className="ellipsis">{d.team(ids)}</span>
      {r && <b className="num">{k === "A" ? r.won.A : r.won.B}</b>}
    </div>
  );
  return (
    <div className={`card mcard ${m.status} ${mine ? "mine" : ""}`}>
      <div className="row between">
        <span className="small muted">Court {m.court}{m.stake ? ` · $${m.stake}` : ""}</span>
        <span className={`pill ${m.status === "done" ? "finished" : m.status === "live" ? "live" : ""}`}>{m.status === "done" ? "Final" : m.status === "live" ? "Live" : "Next"}</span>
      </div>
      {side(m.team_a, "A")}
      <span className="vs">v</span>
      {side(m.team_b, "B")}
      <div className="small muted">{statusLine(m)}</div>
      {d.live && (
        <div className="row gap-s wrap">
          {m.status !== "done" && <Link className="btn small primary" to={`/s/${d.session!.id}/m/${m.id}`}>{m.status === "live" ? "Continue scoring" : "Score live"}</Link>}
          {m.status !== "live" && <button className="small" onClick={() => setEntering(!entering)}>{m.status === "done" ? "Edit score" : "Enter final score"}</button>}
          {(m.status !== "done" || d.isOwner) && <button className={`small ${armed ? "armed" : "ghost danger"}`} onClick={del}>{armed ? "Delete?" : "Delete"}</button>}
        </div>
      )}
      {entering && <ResultForm m={m} d={d} done={() => setEntering(false)} />}
    </div>
  );
}

/** Type in a final score: one row per game (pickleball) or set (padel). */
export function ResultForm({ m, d, done }: { m: Match; d: SData; done: () => void }) {
  const max = m.rules.sport === "pickleball" ? m.rules.games : m.rules.sets;
  const [rows, setRows] = useState<{ a: string; b: string }[]>(() => {
    const r = m.status === "done" ? resultOf(m) : null;
    return r ? r.units.map((u) => ({ a: String(u.a), b: String(u.b) })) : [{ a: "", b: "" }];
  });
  const units = rows.filter((x) => x.a !== "" || x.b !== "").map((x) => ({ a: Number(x.a), b: Number(x.b) }));
  const check = units.length ? checkResult(m.rules, units) : null;
  const unit = m.rules.sport === "padel" ? "Set" : "Game";
  async function save() {
    try { await api("PUT", `/matches/${m.id}/result`, { units }); d.reload(); done(); } catch (e) { d.toast(errMsg(e)); }
  }
  const setCell = (i: number, k: "a" | "b", v: string) => setRows(rows.map((r, j) => (j === i ? { ...r, [k]: v.replace(/\D/g, "").slice(0, 2) } : r)));
  return (
    <div className="stack-s result-form">
      <div className="rf-head"><span /><span className="ellipsis">{d.team(m.team_a)}</span><span className="ellipsis">{d.team(m.team_b)}</span></div>
      {rows.map((r, i) => (
        <div key={i} className="rf-row">
          <span className="small muted">{unit} {i + 1}</span>
          <input aria-label={`${unit} ${i + 1} ${d.team(m.team_a)}`} inputMode="numeric" value={r.a} onChange={(e) => setCell(i, "a", e.target.value)} />
          <input aria-label={`${unit} ${i + 1} ${d.team(m.team_b)}`} inputMode="numeric" value={r.b} onChange={(e) => setCell(i, "b", e.target.value)} />
        </div>
      ))}
      {rows.length < max && <button className="ghost small" onClick={() => setRows([...rows, { a: "", b: "" }])}>+ {unit}</button>}
      {typeof check === "string" && <p className="err">{check}</p>}
      {check && typeof check !== "string" && <p className="small">{d.team(check.winner === "A" ? m.team_a : m.team_b)} win</p>}
      <button className="primary" disabled={!check || typeof check === "string"} onClick={save}>Save score</button>
    </div>
  );
}

/* ---------------------------------------------------------------- add one match */

function PlayerSelect({ d, value, set, label }: { d: SData; value: string; set: (v: string) => void; label: string }) {
  return (
    <select className="grow" value={value} onChange={(e) => set(e.target.value)} aria-label={label}>
      <option value="">{label}</option>
      {d.players.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
    </select>
  );
}

function AddMatch({ d, done }: { d: SData; done: () => void }) {
  const s = d.session!;
  const [rules, setRules] = useState<Rules>(s.rules);
  const doubles = rules.sport === "padel" || rules.doubles;
  const [p, setP] = useState<string[]>(["", "", "", ""]);
  const [court, setCourt] = useState(1);
  const [own, setOwn] = useState(false);
  const set = (k: number) => (v: string) => setP(p.map((x, j) => (j === k ? v : x)));
  const a = doubles ? [p[0], p[1]] : [p[0]], b = doubles ? [p[2], p[3]] : [p[2]];
  const all = [...a, ...b];
  const ok = all.every(Boolean) && new Set(all).size === all.length;
  async function save() {
    try {
      const nextRound = Math.max(0, ...d.matches.map((m) => m.round_no));
      await api("POST", `/sessions/${s.id}/matches`, { matches: [{ a, b, court, rules, round_no: nextRound }] });
      d.reload(); done();
    } catch (e) { d.toast(errMsg(e)); }
  }
  return (
    <div className="card stack">
      <span className="lbl">Side 1</span>
      <div className="row gap"><PlayerSelect d={d} value={p[0]} set={set(0)} label="Player" />{doubles && <PlayerSelect d={d} value={p[1]} set={set(1)} label="Partner" />}</div>
      <span className="lbl">Side 2</span>
      <div className="row gap"><PlayerSelect d={d} value={p[2]} set={set(2)} label="Player" />{doubles && <PlayerSelect d={d} value={p[3]} set={set(3)} label="Partner" />}</div>
      {all.every(Boolean) && !ok && <p className="err">Pick different players.</p>}
      <span className="lbl">Court</span>
      <div className="seg" role="group" aria-label="Court">{[...Array(Math.max(1, s.courts))].map((_, i) => <button key={i} aria-pressed={court === i + 1} onClick={() => setCourt(i + 1)}>{i + 1}</button>)}</div>
      {own ? <RulesForm rules={rules} set={setRules} /> : (
        <button className="ghost small" onClick={() => setOwn(true)}>Different rules for this match ({rulesText(rules)})</button>
      )}
      <button className="primary" disabled={!ok} onClick={save}>Add match</button>
    </div>
  );
}

/* ---------------------------------------------------------------- plan rounds */

function PlanRounds({ d, done }: { d: SData; done: () => void }) {
  const s = d.session!;
  const canSingles = s.rules.sport === "pickleball";
  const [kind, setKind] = useState<"mixed" | "fixed">("mixed");
  const [doubles, setDoubles] = useState(s.rules.sport === "padel" || s.rules.doubles);
  const [sel, setSel] = useState<string[]>(() => d.players.map((p) => p.id));
  const [courts, setCourts] = useState(Math.max(1, s.courts));
  const per = doubles ? 4 : 2;
  const suggested = Math.max(1, sel.length - 1);
  const [rounds, setRounds] = useState(String(Math.min(8, suggested)));
  const [seed, setSeed] = useState(1);
  const [pairs, setPairs] = useState<string[][]>([]);

  const plan: RoundPlan[] = useMemo(() => {
    if (sel.length < per) return [];
    const startRound = Math.max(0, ...d.matches.map((m) => m.round_no)) + 1;
    if (kind === "mixed") {
      const hist = historyOf(d.matches.map((m) => ({ a: m.team_a, b: m.team_b })));
      return rotation(sel, courts, Math.max(1, Math.min(30, Number(rounds) || 1)), doubles, seed, hist, startRound);
    }
    const teams = doubles ? pairs.filter((t) => t[0] && t[1] && t[0] !== t[1]) : sel.map((x) => [x]);
    if (teams.length < 2) return [];
    return fixedRoundRobin(teams, courts).map((r) => ({ ...r, round: r.round + startRound - 1 }));
  }, [sel, courts, rounds, doubles, seed, kind, pairs, d.matches, per]);

  function startPairs() {
    const ps: string[][] = [];
    for (let i = 0; i + 1 < sel.length; i += 2) ps.push([sel[i], sel[i + 1]]);
    setPairs(ps);
  }
  async function save() {
    const rules = { ...s.rules, ...(s.rules.sport === "pickleball" ? { doubles } : {}) };
    const matches = plan.flatMap((r) => r.matches.map((m) => ({ a: m.a, b: m.b, court: m.court, round_no: r.round, rules })));
    try { await api("POST", `/sessions/${s.id}/matches`, { matches }); d.toast(`Added ${matches.length} matches`); d.reload(); done(); }
    catch (e) { d.toast(errMsg(e)); }
  }
  const toggle = (id: string, on: boolean) => setSel(on ? [...sel, id] : sel.filter((x) => x !== id));

  return (
    <div className="card stack">
      <div className="seg" role="group" aria-label="How partners work">
        <button aria-pressed={kind === "mixed"} onClick={() => setKind("mixed")}>Mix partners</button>
        <button aria-pressed={kind === "fixed"} onClick={() => { setKind("fixed"); startPairs(); }}>Fixed {doubles ? "pairs" : "players"}</button>
      </div>
      <p className="small muted">{kind === "mixed"
        ? "New partners and opponents every round, as far as possible. Sit-outs are shared fairly."
        : "Every pair plays every other pair once."}</p>
      {canSingles && (
        <div className="seg" role="group" aria-label="Doubles or singles">
          <button aria-pressed={doubles} onClick={() => setDoubles(true)}>Doubles</button>
          <button aria-pressed={!doubles} onClick={() => setDoubles(false)}>Singles</button>
        </div>
      )}
      <span className="lbl">Who's playing ({sel.length})</span>
      <div className="checks">
        {d.players.map((p) => (
          <label key={p.id} className="check"><input type="checkbox" checked={sel.includes(p.id)} onChange={(e) => toggle(p.id, e.target.checked)} /><span className="ellipsis">{p.name}</span></label>
        ))}
      </div>
      <span className="lbl">Courts</span>
      <div className="seg" role="group" aria-label="Courts">{[1, 2, 3, 4].map((n) => <button key={n} aria-pressed={courts === n} onClick={() => setCourts(n)}>{n}</button>)}</div>
      {kind === "mixed" ? (
        <label className="small">Rounds <input className="w70" inputMode="numeric" value={rounds} onChange={(e) => setRounds(e.target.value.replace(/\D/g, "").slice(0, 2))} /></label>
      ) : doubles && (
        <div className="stack-s">
          <span className="lbl">Pairs</span>
          {pairs.map((t, i) => (
            <div key={i} className="row gap">
              {[0, 1].map((k) => (
                <select key={k} className="grow" value={t[k]} aria-label={`Pair ${i + 1} player ${k + 1}`} onChange={(e) => setPairs(pairs.map((x, j) => (j === i ? x.map((y, q) => (q === k ? e.target.value : y)) : x)))}>
                  {d.players.filter((p) => sel.includes(p.id)).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              ))}
            </div>
          ))}
          <button className="ghost small" onClick={startPairs}>Reset pairs in list order</button>
        </div>
      )}
      {sel.length < per && <p className="err">Pick at least {per} players.</p>}

      {plan.length > 0 && (
        <div className="plan">
          <div className="row between"><b>Preview: {plan.length} round{plan.length > 1 ? "s" : ""}, {plan.reduce((n, r) => n + r.matches.length, 0)} matches</b>
            {kind === "mixed" && <button className="ghost small" onClick={() => setSeed(seed + 1)}>Shuffle</button>}</div>
          {plan.map((r) => (
            <div key={r.round} className="plan-round">
              <span className="small muted">Round {r.round}</span>
              {r.matches.map((m) => <div key={m.court} className="small">Court {m.court}: <b>{d.team(m.a)}</b> v <b>{d.team(m.b)}</b></div>)}
              {r.sitting.length > 0 && <div className="small muted">Sitting out: {r.sitting.map(d.nameOf).join(", ")}</div>}
            </div>
          ))}
        </div>
      )}
      <button className="primary" disabled={!plan.length} onClick={save}>Add these matches</button>
    </div>
  );
}
