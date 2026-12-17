import { useEffect, useMemo, useRef, useState } from "react";
import type { RoundData } from "./RoundPage";
import { gross, gameShots, playOrder, skinsResult } from "../engine";
import Avatar from "../lib/Avatar";
import GameTag, { gameKind, type GameKind } from "../lib/GameTag";
import ShouMoment, { type Moment } from "../lib/ShouMoment";

const store = {
  get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } },
};


export default function ScoreTab({ d }: { d: RoundData }) {
  const { round, players, scores, setScore, live, meId } = d;
  const flights = useMemo(() => [...new Set(players.map((p) => p.flight))].sort((a, b) => a - b), [players]);
  const myFlight = players.find((p) => p.id === meId)?.flight;
  const [flight, setFlight] = useState<number>(() => Number(store.get(`gs_fl_${round!.id}`)) || myFlight || 1);
  const startHole = round!.start_hole === 10 ? 10 : 1;
  // Open on the hole last viewed on this phone, or else the first hole someone still has to score.
  const [hole, setHoleRaw] = useState<number>(() => {
    const saved = Number(store.get(`gs_h_${round!.id}`));
    if (saved >= 1 && saved <= 18) return saved;
    const mine = players.filter((p) => p.flight === (myFlight || 1));
    const open = d.course ? playOrder(d.course).find((h) => mine.some((p) => gross(scores, p.id, h) == null)) : undefined;
    return open != null ? open + 1 : startHole;
  });
  const [sel, setSel] = useState<string | null>(null);   // player whose score picker is open
  const [mode, setMode] = useState<"auto" | "low" | "high">("auto"); // which scores the picker shows
  const advance = useRef<number | undefined>(undefined);
  // A correction to a hole everyone had finished: highlighted, with a short "Hole N updated" line. No auto-advance.
  const [fix, setFix] = useState<{ hole: number; pid: string; text: string } | null>(null);
  const fixTimer = useRef<number | undefined>(undefined);
  const [moment, setMoment] = useState<Moment | null>(null);
  useEffect(() => () => window.clearTimeout(fixTimer.current), []);
  useEffect(() => { store.set(`gs_fl_${round!.id}`, String(flight)); }, [flight, round]);
  useEffect(() => { store.set(`gs_h_${round!.id}`, String(hole)); }, [hole, round]);
  useEffect(() => () => window.clearTimeout(advance.current), []);
  const fl = flights.includes(flight) ? flight : flights[0] ?? 1;
  const shots = useShots(d);
  const group = players.filter((p) => p.flight === fl);
  const order = useMemo(() => (d.course ? playOrder(d.course) : []), [d.course]);

  const firstOpen = (h: number, sc = scores) => group.find((p) => gross(sc, p.id, h - 1) == null)?.id ?? null;
  function setHole(h: number) {
    window.clearTimeout(advance.current);
    setHoleRaw(h); setMode("auto"); setFix(null);
    setSel(live ? firstOpen(h) : null);
  }
  // Open the first empty score on arrival, and when the flight changes.
  useEffect(() => { if (live) setSel(firstOpen(hole)); }, [fl, players.length]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!players.length) return <div className="card muted">No players yet. Add them in Players.</div>;

  const i = hole - 1, par = round!.par[i], si = round!.si[i];
  const holeDone = (h: number) => group.length > 0 && group.every((p) => gross(scores, p.id, h) != null);
  const nextOpen = () => { for (const h of order) if (!holeDone(h)) return h + 1; return (order[17] ?? 17) + 1; };
  const after = (h: number) => order[(order.indexOf(h - 1) + 1) % 18] + 1;
  const before = (h: number) => order[(order.indexOf(h - 1) + 17) % 18] + 1;
  const cls = (v: number | null) => (v == null ? "empty" : v - par <= -2 ? "eagle" : v - par === -1 ? "birdie" : v - par === 1 ? "bogey" : v - par >= 2 ? "double" : "par");
  const word = (v: number | null) => (v == null ? "" : v === 1 ? "Hole in one" : v - par <= -2 ? "Eagle" : v - par === -1 ? "Birdie" : v - par === 0 ? "Par" : v - par === 1 ? "Bogey" : v - par === 2 ? "Double bogey" : `${v - par} over`);
  const doneCount = order.filter((h) => holeDone(h)).length;

  function pick(pid: string, v: number) {
    const wasDone = holeDone(i);
    const prev = gross(scores, pid, i);
    setScore(pid, hole, v);
    if (wasDone && prev != null && prev !== v) {
      setFix({ hole, pid, text: `Hole ${hole} updated: ${d.nameOf(pid)} ${prev} → ${v}` });
      window.clearTimeout(fixTimer.current);
      fixTimer.current = window.setTimeout(() => setFix(null), 6000);
    }
    setMode("auto");
    // Shou moments: a birdie or better straight away; a won skin once the hole is complete. Never blocks the next tap.
    const next = { ...scores, [pid]: (scores[pid] || Array(18).fill(null)).map((x, k) => (k === i ? v : x)) };
    const msgs: string[] = [];
    if (v < par && prev !== v) msgs.push(`${d.nameOf(pid)}: ${v === 1 ? "hole in one" : v <= par - 2 ? "eagle" : "birdie"} on ${hole}`);
    const complete = group.every((p) => gross(next, p.id, i) != null);
    if (complete && !wasDone && d.course) d.games.forEach((g) => {
      if (g.type !== "skins" || g.config.prize || !g.config.players.some((id) => group.some((p) => p.id === id))) return;
      const h = skinsResult(g.config, d.lite, d.course!, next).holes[i];
      const teams = g.config.teams && g.config.teams.length >= 2 ? g.config.teams : null;
      if (h && h.status === "won" && h.winner) msgs.push(`${teams && h.team != null ? teams[h.team].map(d.nameOf).join(" & ") : d.nameOf(h.winner)} take${teams ? "" : "s"} ${h.value} skin${h.value === 1 ? "" : "s"}`);
    });
    if (msgs.length) setMoment({ id: Date.now(), title: v <= par - 2 ? "Shou! Eagle!" : v < par ? "Shou! Birdie!" : "Skin won!", line: msgs.join(" · ") });
    const left = group.filter((p) => p.id !== pid && gross(scores, p.id, i) == null);
    if (left.length) { setSel(left[0].id); return; }
    setSel(null);
    // Everyone's in: move on by itself, unless this was a correction to a finished hole.
    if (!wasDone && hole !== (order[17] ?? 17) + 1) {
      window.clearTimeout(advance.current);
      advance.current = window.setTimeout(() => setHole(after(hole)), 900);
    }
  }

  // What this hole is worth in each skins game this group is in.
  const stakes = d.course ? d.games.flatMap((g) => {
    if (g.type !== "skins" || !g.config.players.some((id) => group.some((p) => p.id === id))) return [];
    const h = skinsResult(g.config, d.lite, d.course!, scores).holes[i];
    if (!h || h.status !== "pending" || h.value < 2) return [];
    const name = g.config.teams && g.config.teams.length >= 2 ? "Buggy skins" : "Skins";
    return [`${name}: ${h.value - 1} carried over. This hole is worth ${h.value}.`];
  }) : [];

  // What happened on the last hole this group finished: birdies and who took the skin.
  const lastDone = [...order].reverse().find((h) => holeDone(h));
  let feed = "", hot = false; // hot: a birdie or better, or a skin won
  if (lastDone != null && d.course) {
    const bits: string[] = [];
    const p0 = round!.par[lastDone];
    const under = group.map((p) => ({ p, g: gross(scores, p.id, lastDone)! })).filter((x) => x.g < p0);
    under.forEach((x) => bits.push(`${x.p.name} ${x.g === 1 ? "hole in one" : x.g <= p0 - 2 ? "eagle" : "birdie"}`));
    d.games.forEach((g) => {
      if (g.type !== "skins" || !g.config.players.some((id) => group.some((p) => p.id === id))) return;
      const h = skinsResult(g.config, d.lite, d.course!, scores).holes[lastDone];
      if (!h) return;
      const teams = g.config.teams && g.config.teams.length >= 2 ? g.config.teams : null;
      if (h.status === "won" && h.winner) bits.push(`${teams && h.team != null ? teams[h.team].map(d.nameOf).join(" & ") : d.nameOf(h.winner)} took ${h.value} skin${h.value === 1 ? "" : "s"}`);
      else if (h.status === "carry") bits.push("skin carried over");
    });
    hot = under.length > 0 || bits.some((t) => t.includes(" took "));
    if (bits.length) feed = `Hole ${lastDone + 1}: ${bits.join(". ")}.`;
  }

  return (
    <div className="stack score-v2">
      {flights.length > 1 && (
        <div className="seg" role="group" aria-label="Flight">
          {flights.map((f) => <button key={f} aria-pressed={f === fl} onClick={() => setFlight(f)}>Flight {f}</button>)}
        </div>
      )}

      <div className="progress">
        <div className="bar" aria-hidden="true">{order.map((h) => <i key={h} className={holeDone(h) ? "done" : h === i ? "cur" : ""} />)}</div>
        <span>{doneCount} of 18 done</span>
      </div>

      <section className="hero holehero" aria-label={`Hole ${hole}, par ${par}, stroke index ${si}`}>
        <button className="hnav" aria-label="Previous hole" onClick={() => setHole(before(hole))}>‹</button>
        <button className="hmain" onClick={() => setHole(nextOpen())} aria-label="Jump to the next unfinished hole">
          <span className="hnum">{hole}</span>
          <span className="hmeta"><span className="l">HOLE</span><b>Par {par}</b><span className="s">Index {si}</span></span>
        </button>
        <button className="hnav" aria-label="Next hole" onClick={() => setHole(after(hole))}>›</button>
      </section>

      {fix && fix.hole === hole ? <div className="fixline" role="status">{fix.text}</div>
        : feed && <div className="feedline" aria-live="polite">{hot && <i aria-hidden="true" />}{feed}</div>}
      {stakes.map((t) => <div key={t} className="stakeline">{t}</div>)}

      <div className="prows">
        {group.map((p) => {
          const v = gross(scores, p.id, i);
          const here = (shots[p.id] || []).filter((x) => x.holes[i] > 0);
          const open = live && sel === p.id;
          const showHigh = open && (mode === "high" || (mode === "auto" && v != null && v > par + 2));
          const nums = showHigh ? [3, 4, 5, 6, 7, 8].map((o) => par + o) : [-2, -1, 0, 1, 2].map((o) => par + o).filter((n) => n >= 1);
          return (
            <div className={`prow2 ${open ? "open" : ""}`} key={p.id}>
              <button className="head" disabled={!live} aria-expanded={open} onClick={() => { setMode("auto"); setSel(open ? null : p.id); }}>
                <Avatar name={p.name} />
                <span className="grow min0">
                  <span className="nm">{p.name}{p.id === meId && <span className="you">you</span>}</span>
                  <span className="sub">{v != null ? word(v) : open ? "Pick a score" : "Not in yet"}{here.length > 0 && <span className="sr">. Gets a shot in: {here.map((x) => x.label).join(", ")}</span>}</span>
                  {here.length > 0 && <span className="gtags" aria-hidden="true">{here.map((x, k) => <GameTag key={k} kind={x.kind} size="mini" label={x.holes[i] > 1 ? `${x.label} ×${x.holes[i]}` : x.label} />)}</span>}
                </span>
                <span className={`sc ${cls(v)} ${fix && fix.hole === hole && fix.pid === p.id ? "changed" : ""}`} aria-live="polite">{v ?? "–"}</span>
              </button>
              {open && (
                <>
                  <div className="picks" role="group" aria-label={`${p.name}'s score`} style={{ gridTemplateColumns: `repeat(${nums.length + 1}, minmax(0, 1fr))` }}>
                    {showHigh && <button className="alt" aria-label="Lower scores" onClick={() => setMode("low")}>‹</button>}
                    {nums.map((n) => <button key={n} className={n === v ? "on" : n === par ? "par" : ""} aria-label={`${n}, ${word(n)}`} onClick={() => pick(p.id, n)}>{n}</button>)}
                    {!showHigh && <button className="alt" aria-label={`${par + 3} or more`} onClick={() => setMode("high")}>{par + 3}+</button>}
                  </div>
                  {v != null && <button className="ghost small clearhole" onClick={() => setScore(p.id, hole, null)}>Clear {p.name}'s score</button>}
                </>
              )}
            </div>
          );
        })}
      </div>
      <p className="hint">{!live ? "This round is finished. The organiser can reopen it from Settle." : holeDone(i) ? "Hole complete. Tap a player to change a score." : "Tap a score. Par is the dark one. It moves on when everyone is in."}</p>

      <Card d={d} hole={hole} onPick={setHole} shots={shots} group={group} fix={fix} />
      <ShouMoment m={moment} />
    </div>
  );
}

type ShotMap = Record<string, { label: string; kind: GameKind; holes: number[] }[]>;

/** For each player, the shots they get per hole in each game they're in. */
function useShots(d: RoundData): ShotMap {
  return useMemo(() => {
    const out: ShotMap = {};
    if (!d.course) return out;
    d.games.forEach((g) => {
      const kind = gameKind(g);
      const label = g.type === "match" ? `v ${d.nameOf(g.config.giver)}` : kind === "lunch" ? g.config.prize! : { skins: kind === "buggy" ? "Buggy skins" : "Skins", stableford: "Stableford", stroke: "Net medal", bonus: "", target: "", match: "", vegas: "Vegas" }[g.type];
      Object.entries(gameShots(g, d.lite, d.course!)).forEach(([pid, holes]) => {
        if (!holes.some((h) => h > 0)) return;
        (out[pid] ||= []).push({ label, kind, holes });
      });
    });
    return out;
  }, [d.games, d.lite, d.course, d.nameOf]);
}

const maxShots = (list: ShotMap[string] | undefined, i: number) => Math.max(0, ...(list || []).map((x) => x.holes[i]));

/** Holes down the side, players across: one nine at a time, fits a phone without sideways scrolling. */
function Card({ d, hole, onPick, shots, group, fix }: { d: RoundData; hole: number; onPick: (h: number) => void; shots: ShotMap; group: RoundData["players"]; fix: { hole: number; pid: string } | null }) {
  const { round, scores } = d;
  const [nine, setNine] = useState<0 | 1>(hole > 9 ? 1 : 0);
  useEffect(() => { setNine(hole > 9 ? 1 : 0); }, [hole]);
  const par = round!.par, si = round!.si;
  const holes = [...Array(9)].map((_, k) => nine * 9 + k);
  const tot = (pid: string, a: number, b: number) => {
    let t = 0, n = 0;
    for (let h = a; h < b; h++) { const v = gross(scores, pid, h); if (v != null) { t += v; n++; } }
    return n ? t : "";
  };
  const sumPar = (a: number, b: number) => par.slice(a, b).reduce((x, y) => x + y, 0);
  const short = (n: string) => (n.length > 7 ? n.slice(0, 6) + "…" : n);
  return (
    <div className="card flush vcard">
      <div className="vhead">
        <b>Scorecard</b>
        <div className="seg" role="group" aria-label="Which nine">
          <button aria-pressed={nine === 0} onClick={() => setNine(0)}>Front 9</button>
          <button aria-pressed={nine === 1} onClick={() => setNine(1)}>Back 9</button>
        </div>
      </div>
      <table className="vgrid">
        <thead>
          <tr><th>Hole</th><th>Par</th><th>SI</th>{group.map((p) => <th key={p.id} className="pn">{short(p.name)}</th>)}</tr>
        </thead>
        <tbody>
          {holes.map((h) => (
            <tr key={h} className={h === hole - 1 ? "cur" : ""} onClick={() => onPick(h + 1)}>
              <td className="hn">{h + 1}</td><td>{par[h]}</td><td className="si">{si[h]}</td>
              {group.map((p) => {
                const v = gross(scores, p.id, h), rel = v == null ? 0 : v - par[h], n = maxShots(shots[p.id], h);
                return (
                  <td key={p.id} className={`sv ${v == null ? "" : rel <= -1 ? "u" : rel >= 2 ? "o2" : rel === 1 ? "o1" : ""} ${fix && fix.hole === h + 1 && fix.pid === p.id ? "changed" : ""}`}>
                    {v ?? ""}{n > 0 && <span className="dots" aria-label={`${n} shot${n > 1 ? "s" : ""}`}>{"●".repeat(Math.min(n, 3))}</span>}
                  </td>
                );
              })}
            </tr>
          ))}
          <tr className="sub"><td>Out</td><td>{sumPar(0, 9)}</td><td />{group.map((p) => <td key={p.id}>{tot(p.id, 0, 9)}</td>)}</tr>
          <tr className="sub"><td>In</td><td>{sumPar(9, 18)}</td><td />{group.map((p) => <td key={p.id}>{tot(p.id, 9, 18)}</td>)}</tr>
          <tr className="sub total"><td>Tot</td><td>{sumPar(0, 18)}</td><td />{group.map((p) => <td key={p.id}>{tot(p.id, 0, 18)}</td>)}</tr>
        </tbody>
      </table>
      <p className="hint pad">Tap a hole to go to it. Out is the front nine, In is the back nine. ● = a shot on that hole in at least one game.</p>
    </div>
  );
}
