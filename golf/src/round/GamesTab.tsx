import { useMemo, useState } from "react";
import type { RoundData } from "./RoundPage";
import type { GameDb } from "../lib/types";
import { api, errMsg } from "../lib/api";
import {
  matchSegments, segmentText, matchStrokes, matchTotalStrokes, splitByNine, skinsResult, potStandings, gameFlows, gamePlayers,
  type MatchConfig, type SkinsConfig, type PotConfig,
} from "../engine";

const money = (v: number) => "$" + (Math.round(v * 100) / 100).toLocaleString();

export default function GamesTab({ d }: { d: RoundData }) {
  const [adding, setAdding] = useState(false);
  const [mine, setMine] = useState(false);
  const games = d.games.filter((g) => !mine || !d.meId || gamePlayers(g).includes(d.meId));

  return (
    <div className="stack">
      <div className="row between">
        <div className="seg" role="group" aria-label="Filter">
          <button aria-pressed={!mine} onClick={() => setMine(false)}>All ({d.games.length})</button>
          <button aria-pressed={mine} disabled={!d.meId} onClick={() => setMine(true)}>Mine</button>
        </div>
        {d.live && <button className={adding ? "" : "primary"} onClick={() => setAdding(!adding)}>{adding ? "Cancel" : "+ Game"}</button>}
      </div>
      {adding && <AddGame d={d} done={() => setAdding(false)} />}
      {games.length === 0 && !adding && (
        <div className="card muted">No games yet. Tap “+ Game” to add a match between two players, a skins game, or a Stableford or net medal pot.</div>
      )}
      {games.map((g) => <GameCard key={g.id} g={g} d={d} />)}
    </div>
  );
}

/* ---------------------------------------------------------------- display */

function GameCard({ g, d }: { g: GameDb; d: RoundData }) {
  const [armed, setArmed] = useState(false);
  const canDelete = d.live && (g.created_by === d.uid || d.isOwner);
  async function del() {
    if (!armed) { setArmed(true); setTimeout(() => setArmed(false), 3500); return; }
    try { await api("DELETE", `/games/${g.id}`); d.reload(); } catch (e) { d.toast(errMsg(e)); }
  }
  const myNet = useMemo(() => {
    if (!d.meId || !d.course) return null;
    const f = gameFlows(g, d.lite, d.course, d.scores, d.nameOf);
    let v = 0;
    f.forEach((x) => { if (x.to === d.meId) v += x.amount; if (x.from === d.meId) v -= x.amount; });
    return gamePlayers(g).includes(d.meId) ? v : null;
  }, [g, d]);

  return (
    <div className="card">
      <div className="row between top">
        <div className="min0">
          <div className="gtype">{{ match: "Match play", skins: "Skins", stableford: "Stableford", stroke: "Net medal" }[g.type]}</div>
          <b className="big">{g.type === "match" ? `${d.nameOf(g.config.giver)} v ${d.nameOf(g.config.receiver)}` : `${gamePlayers(g).length} players`}</b>
        </div>
        <div className="row gap-s">
          {myNet != null && myNet !== 0 && <span className={`pill ${myNet > 0 ? "good" : "bad"}`}>{myNet > 0 ? "+" : "−"}{money(Math.abs(myNet))}</span>}
          {canDelete && <button className={`x ${armed ? "armed" : ""}`} onClick={del} aria-label="Delete game">{armed ? "Delete?" : "✕"}</button>}
        </div>
      </div>
      {g.type === "match" && <MatchBody cfg={g.config} d={d} />}
      {g.type === "skins" && <SkinsBody cfg={g.config} d={d} />}
      {(g.type === "stableford" || g.type === "stroke") && <PotBody kind={g.type} cfg={g.config} d={d} />}
    </div>
  );
}

function MatchBody({ cfg, d }: { cfg: MatchConfig; d: RoundData }) {
  const segs = matchSegments(cfg, d.course!, d.scores);
  const shots = matchStrokes(cfg, d.course!.si);
  const holes = shots.map((s, i) => (s ? `${i + 1}${s > 1 ? "×" + s : ""}` : "")).filter(Boolean);
  const n = matchTotalStrokes(cfg);
  const giverName = d.nameOf(cfg.giver), recvName = d.nameOf(cfg.receiver);
  return (
    <>
      <div className="small muted">
        {n ? `${giverName} gives ${n}${cfg.split ? ` (${cfg.front} front, ${cfg.back} back)` : ""}` : "Level"} · {money(cfg.stakes.front)} / {money(cfg.stakes.back)} / {money(cfg.stakes.overall)}
      </div>
      <div className="segs">
        {segs.map((s) => {
          const lead = s.diff > 0 ? cfg.giver : s.diff < 0 ? cfg.receiver : null;
          const mood = d.meId && lead && (d.meId === cfg.giver || d.meId === cfg.receiver) ? (lead === d.meId ? "good" : "bad") : "";
          return (
            <div key={s.key} className={`sg ${mood} ${s.done && s.played ? "done" : ""}`}>
              <div className="k"><span>{s.label}</span><span>{money(s.stake)}</span></div>
              <div className="v">{segmentText(s, giverName, recvName)}</div>
            </div>
          );
        })}
      </div>
      {holes.length > 0 && <div className="small muted">{recvName} gets a shot on {holes.join(", ")}</div>}
    </>
  );
}

function SkinsBody({ cfg, d }: { cfg: SkinsConfig; d: RoundData }) {
  const r = skinsResult(cfg, d.lite, d.course!, d.scores);
  const initials = (id: string) => d.nameOf(id).slice(0, 2);
  const last = r.holes.filter((h) => h.status !== "pending").pop();
  return (
    <>
      <div className="small muted">
        {money(cfg.stake)} a skin from each player · {cfg.net ? `net, ${cfg.allowance}%${cfg.basis === "low" ? " off the low man" : ""}` : "gross"} · {cfg.carryover ? "carryovers" : "no carryovers"}
      </div>
      <div className="strip" aria-label="Skins by hole">
        {r.holes.map((h) => (
          <span key={h.hole} className={`sk ${h.status}`} title={`Hole ${h.hole}`}>
            <i>{h.hole}</i>{h.status === "won" ? initials(h.winner!) + (h.value > 1 ? h.value : "") : h.status === "carry" ? "→" : h.status === "dead" ? "×" : ""}
          </span>
        ))}
      </div>
      {last?.status === "carry" && <div className="small"><b>{last.value + 1} skins</b> riding on hole {Math.min(18, last.hole + 1)}</div>}
      <div className="tbl">
        {cfg.players.map((id) => (
          <div key={id} className="tr"><span className="ellipsis">{d.nameOf(id)}</span><span className="num">{r.won[id] ?? 0} skins</span></div>
        ))}
      </div>
    </>
  );
}

function PotBody({ kind, cfg, d }: { kind: "stableford" | "stroke"; cfg: PotConfig; d: RoundData }) {
  const r = potStandings(kind, cfg, d.lite, d.course!, d.scores);
  return (
    <>
      <div className="small muted">{money(cfg.stake)} each, winner takes {money(cfg.stake * cfg.players.length)} · {cfg.allowance}% handicap{cfg.basis === "low" ? " off the low man" : ""}</div>
      <div className="tbl">
        <div className="tr th"><span>Player</span><span className="num">Shots</span><span className="num">Thru</span><span className="num">{kind === "stableford" ? "Points" : "Net"}</span></div>
        {r.rows.map((x) => (
          <div key={x.id} className={`tr ${r.leaders.includes(x.id) ? "lead" : ""}`}>
            <span className="ellipsis">{d.nameOf(x.id)}</span><span className="num">{x.strokes}</span><span className="num">{x.thru}</span><span className="num b">{x.thru ? x.total : "–"}</span>
          </div>
        ))}
      </div>
      {!r.complete && r.commonHoles > 0 && <div className="small muted">Leader is judged on the {r.commonHoles} holes everyone has played.</div>}
    </>
  );
}

/* ---------------------------------------------------------------- add */

type Kind = "match" | "skins" | "stableford" | "stroke";

function AddGame({ d, done }: { d: RoundData; done: () => void }) {
  const [kind, setKind] = useState<Kind>("match");
  return (
    <div className="card stack">
      <div className="seg wrap" role="group" aria-label="Game type">
        {([["match", "Match play"], ["skins", "Skins"], ["stableford", "Stableford"], ["stroke", "Net medal"]] as const).map(([k, l]) => (
          <button key={k} aria-pressed={kind === k} onClick={() => setKind(k)}>{l}</button>
        ))}
      </div>
      {kind === "match" ? <MatchForm d={d} done={done} /> : kind === "skins" ? <SkinsForm d={d} done={done} /> : <PotForm d={d} kind={kind} done={done} />}
    </div>
  );
}

async function insertGames(d: RoundData, rows: { type: Kind; config: object }[]) {
  try { await api("POST", `/rounds/${d.round!.id}/games`, { games: rows }); }
  catch (e) { d.toast(errMsg(e)); return false; }
  d.reload();
  return true;
}

const num = (v: string) => (v.trim() === "" || isNaN(Number(v)) ? 0 : Number(v));

function MatchForm({ d, done }: { d: RoundData; done: () => void }) {
  const [a, setA] = useState(d.meId || "");
  const [b, setB] = useState("");
  const [swap, setSwap] = useState(false);
  const [strokes, setStrokes] = useState<string | null>(null);
  const [split, setSplit] = useState(false);
  const [front, setFront] = useState("0");
  const [back, setBack] = useState("0");
  const [sf, setSf] = useState("50"), [sb, setSb] = useState("50"), [so, setSo] = useState("100");
  const [bulkScope, setBulkScope] = useState("all");

  const A = d.players.find((p) => p.id === a), B = d.players.find((p) => p.id === b);
  const ready = A && B && A.id !== B.id;
  let giver = "", receiver = "", auto = 0;
  if (ready) {
    [giver, receiver] = A!.handicap <= B!.handicap ? [A!.id, B!.id] : [B!.id, A!.id];
    if (swap) [giver, receiver] = [receiver, giver];
    auto = Math.round(Math.abs(A!.handicap - B!.handicap));
  }
  const n = strokes == null ? auto : num(strokes);
  const [nf, nb] = splitByNine(n, d.course!.si);
  const stakes = { front: num(sf), back: num(sb), overall: num(so) };
  const exists = ready && d.games.some((g) => g.type === "match" && [g.config.giver, g.config.receiver].sort().join() === [giver, receiver].sort().join());

  async function save() {
    const cfg: MatchConfig = { giver, receiver, strokes: n, split, front: split ? num(front) : nf, back: split ? num(back) : nb, stakes };
    if (await insertGames(d, [{ type: "match", config: cfg }])) done();
  }

  async function bulk() {
    const ps = d.players.filter((p) => bulkScope === "all" || String(p.flight) === bulkScope);
    const have = new Set(d.games.filter((g) => g.type === "match").map((g) => [g.config.giver, g.config.receiver].sort().join()));
    const rows: { type: Kind; config: MatchConfig }[] = [];
    for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) {
      const [g, r] = ps[i].handicap <= ps[j].handicap ? [ps[i], ps[j]] : [ps[j], ps[i]];
      if (have.has([g.id, r.id].sort().join())) continue;
      const k = Math.round(r.handicap - g.handicap);
      const [f, bk] = splitByNine(k, d.course!.si);
      rows.push({ type: "match", config: { giver: g.id, receiver: r.id, strokes: k, split: false, front: f, back: bk, stakes } });
    }
    if (!rows.length) { d.toast("Every pair already has a match."); return; }
    if (await insertGames(d, rows)) { d.toast(`Added ${rows.length} matches`); done(); }
  }

  const flights = [...new Set(d.players.map((p) => p.flight))].sort((x, y) => x - y);
  const opts = d.players.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.handicap})</option>);

  return (
    <>
      <div className="row gap">
        <select id="m_a" className="grow" value={a} onChange={(e) => { setA(e.target.value); setStrokes(null); setSwap(false); }} aria-label="Player one"><option value="">Player</option>{opts}</select>
        <span className="muted">v</span>
        <select id="m_b" className="grow" value={b} onChange={(e) => { setB(e.target.value); setStrokes(null); setSwap(false); }} aria-label="Player two"><option value="">Player</option>{opts}</select>
      </div>
      {ready && (
        <>
          <div className="row between">
            <span><b>{d.nameOf(giver)}</b> gives <b>{d.nameOf(receiver)}</b></span>
            <button className="ghost small" onClick={() => setSwap(!swap)}>Swap</button>
          </div>
          <div className="seg" role="group" aria-label="How strokes are placed">
            <button aria-pressed={!split} onClick={() => setSplit(false)}>By stroke index</button>
            <button aria-pressed={split} onClick={() => { setSplit(true); setFront(String(nf)); setBack(String(nb)); }}>Set front / back</button>
          </div>
          {split ? (
            <div className="row gap">
              <label className="small">Front <input id="m_f" className="w70" inputMode="numeric" value={front} onChange={(e) => setFront(e.target.value)} /></label>
              <label className="small">Back <input id="m_bk" className="w70" inputMode="numeric" value={back} onChange={(e) => setBack(e.target.value)} /></label>
            </div>
          ) : (
            <>
              <label className="small">Strokes over 18 <input id="m_n" className="w70" inputMode="numeric" value={strokes ?? String(auto)} onChange={(e) => setStrokes(e.target.value)} /></label>
              <span className="small muted">{nf} on the front, {nb} on the back. Pre-filled from the declared handicap gap; change it to what you agreed.</span>
            </>
          )}
        </>
      )}
      <div className="row gap wrap">
        <label className="small">Front $ <input id="m_sf" className="w70" inputMode="decimal" value={sf} onChange={(e) => setSf(e.target.value)} /></label>
        <label className="small">Back $ <input id="m_sb" className="w70" inputMode="decimal" value={sb} onChange={(e) => setSb(e.target.value)} /></label>
        <label className="small">Overall $ <input id="m_so" className="w70" inputMode="decimal" value={so} onChange={(e) => setSo(e.target.value)} /></label>
      </div>
      {exists && <p className="notice">These two already have a match. Saving adds a second one.</p>}
      <button className="primary" disabled={!ready} onClick={save}>Add match</button>
      <hr />
      <div className="row gap wrap">
        <span className="small">Or add a match for every pair in</span>
        <select id="m_scope" value={bulkScope} onChange={(e) => setBulkScope(e.target.value)} aria-label="Which players">
          <option value="all">the whole group</option>
          {flights.map((f) => <option key={f} value={String(f)}>flight {f}</option>)}
        </select>
        <button onClick={bulk}>Add all pairs</button>
      </div>
      <span className="small muted">Strokes from handicap gaps, stakes as above. Delete any pair that isn't playing.</span>
    </>
  );
}

function PlayerPicker({ d, sel, setSel }: { d: RoundData; sel: string[]; setSel: (v: string[]) => void }) {
  const flights = [...new Set(d.players.map((p) => p.flight))].sort((a, b) => a - b);
  return (
    <div className="stack-s">
      <div className="row gap-s wrap">
        <button className="ghost small" onClick={() => setSel(d.players.map((p) => p.id))}>Everyone</button>
        {flights.length > 1 && flights.map((f) => <button key={f} className="ghost small" onClick={() => setSel(d.players.filter((p) => p.flight === f).map((p) => p.id))}>Flight {f}</button>)}
      </div>
      <div className="checks">
        {d.players.map((p) => (
          <label key={p.id} className="check">
            <input type="checkbox" id={`pk_${p.id}`} checked={sel.includes(p.id)} onChange={(e) => setSel(e.target.checked ? [...sel, p.id] : sel.filter((x) => x !== p.id))} />
            <span className="ellipsis">{p.name}</span>
          </label>
        ))}
      </div>
    </div>
  );
}

function defaultSel(d: RoundData) {
  const f = d.players.find((p) => p.id === d.meId)?.flight;
  return d.players.filter((p) => f == null || p.flight === f).map((p) => p.id);
}

function SkinsForm({ d, done }: { d: RoundData; done: () => void }) {
  const [sel, setSel] = useState<string[]>(() => defaultSel(d));
  const [stake, setStake] = useState("10");
  const [net, setNet] = useState(true);
  const [allow, setAllow] = useState("100");
  const [basis, setBasis] = useState<"full" | "low">("low");
  const [carry, setCarry] = useState(true);
  async function save() {
    const cfg: SkinsConfig = { players: sel, stake: num(stake), net, allowance: num(allow), basis, carryover: carry };
    if (await insertGames(d, [{ type: "skins", config: cfg }])) done();
  }
  return (
    <>
      <PlayerPicker d={d} sel={sel} setSel={setSel} />
      <label className="small">$ per skin, from each player <input id="s_stake" className="w70" inputMode="decimal" value={stake} onChange={(e) => setStake(e.target.value)} /></label>
      <div className="seg" role="group" aria-label="Gross or net">
        <button aria-pressed={net} onClick={() => setNet(true)}>Net</button>
        <button aria-pressed={!net} onClick={() => setNet(false)}>Gross</button>
      </div>
      {net && <HcpOptions allow={allow} setAllow={setAllow} basis={basis} setBasis={setBasis} />}
      <label className="check"><input id="s_carry" type="checkbox" checked={carry} onChange={(e) => setCarry(e.target.checked)} /> Ties carry over to the next hole</label>
      <button className="primary" disabled={sel.length < 2} onClick={save}>Add skins</button>
    </>
  );
}

function HcpOptions({ allow, setAllow, basis, setBasis }: { allow: string; setAllow: (v: string) => void; basis: "full" | "low"; setBasis: (v: "full" | "low") => void }) {
  return (
    <div className="row gap wrap">
      <label className="small">Handicap % <input id="h_allow" className="w70" inputMode="numeric" value={allow} onChange={(e) => setAllow(e.target.value)} /></label>
      <select id="h_basis" value={basis} onChange={(e) => setBasis(e.target.value as "full" | "low")} aria-label="Strokes basis">
        <option value="low">Off the lowest handicap</option>
        <option value="full">Full handicaps</option>
      </select>
    </div>
  );
}

function PotForm({ d, kind, done }: { d: RoundData; kind: "stableford" | "stroke"; done: () => void }) {
  const [sel, setSel] = useState<string[]>(() => defaultSel(d));
  const [stake, setStake] = useState("20");
  const [allow, setAllow] = useState(kind === "stableford" ? "100" : "100");
  const [basis, setBasis] = useState<"full" | "low">("full");
  async function save() {
    const cfg: PotConfig = { players: sel, stake: num(stake), allowance: num(allow), basis };
    if (await insertGames(d, [{ type: kind, config: cfg }])) done();
  }
  return (
    <>
      <PlayerPicker d={d} sel={sel} setSel={setSel} />
      <label className="small">Entry $ each <input id="p_stake" className="w70" inputMode="decimal" value={stake} onChange={(e) => setStake(e.target.value)} /></label>
      <HcpOptions allow={allow} setAllow={setAllow} basis={basis} setBasis={setBasis} />
      <span className="small muted">{kind === "stableford" ? "Most points" : "Lowest net score"} takes the pot. Ties split it.</span>
      <button className="primary" disabled={sel.length < 2} onClick={save}>Add {kind === "stableford" ? "Stableford" : "net medal"}</button>
    </>
  );
}
