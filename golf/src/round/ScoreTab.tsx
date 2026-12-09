import { useEffect, useMemo, useState } from "react";
import type { RoundData } from "./RoundPage";
import { gross, gameShots, playOrder } from "../engine";
import Avatar from "../lib/Avatar";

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
  const [hole, setHole] = useState<number>(() => Math.min(18, Math.max(1, Number(store.get(`gs_h_${round!.id}`)) || startHole)));
  useEffect(() => { store.set(`gs_fl_${round!.id}`, String(flight)); }, [flight, round]);
  useEffect(() => { store.set(`gs_h_${round!.id}`, String(hole)); }, [hole, round]);
  const fl = flights.includes(flight) ? flight : flights[0] ?? 1;
  const shots = useShots(d);

  if (!players.length) return <div className="card muted">No players yet. Add them in Players.</div>;

  const i = hole - 1, par = round!.par[i], si = round!.si[i];
  const group = players.filter((p) => p.flight === fl);
  const prev = () => setHole(hole === 1 ? 18 : hole - 1);
  const next = () => setHole(hole === 18 ? 1 : hole + 1);
  const nextOpen = () => {
    const order = playOrder(d.course!);
    for (const h of order) if (group.some((p) => gross(scores, p.id, h) == null)) return h + 1;
    return order[17] + 1;
  };
  const cls = (v: number | null) => (v == null ? "empty" : v - par <= -2 ? "eagle" : v - par === -1 ? "birdie" : v - par === 1 ? "bogey" : v - par >= 2 ? "double" : "par");
  const done = group.filter((p) => gross(scores, p.id, i) != null).length;

  return (
    <div className="stack score-v2">
      {flights.length > 1 && (
        <div className="seg" role="group" aria-label="Flight">
          {flights.map((f) => <button key={f} aria-pressed={f === fl} onClick={() => setFlight(f)}>Flight {f}</button>)}
        </div>
      )}

      <section className="holehead hv-b" aria-label={`Hole ${hole}, par ${par}, stroke index ${si}`}>
        <button className="hnav" aria-label="Previous hole" onClick={prev}>‹</button>
        <button className="hmain" onClick={() => setHole(nextOpen())} aria-label="Jump to the next unfinished hole">
          <PinFlag />
          <span className="hlabel">Hole</span>
          <span className="hnum">{hole}</span>
          <span className="hmeta"><span>Par <b>{par}</b></span><span>SI <b>{si}</b></span></span>
        </button>
        <button className="hnav" aria-label="Next hole" onClick={next}>›</button>
      </section>
      <p className="hint">{live ? (done === group.length ? "Hole complete. Tap › for the next hole." : "Tap + to enter par, then adjust. Gross scores only.") : "This round is finished. The organiser can reopen it from Settle."}</p>

      <div className="entry">
        {group.map((p) => {
          const v = gross(scores, p.id, i);
          const line = shotLine(shots[p.id], i);
          return (
            <div className="erow" key={p.id}>
              <div className="who">
                <Avatar name={p.name} />
                <div className="min0">
                  <b className="ename">{p.name}{p.id === meId && <span className="you">you</span>}</b>
                  {line && <span className="shotline">{line}</span>}
                </div>
              </div>
              <div className="stepper">
                <button aria-label={`${p.name} one fewer`} disabled={!live} onClick={() => setScore(p.id, hole, v == null ? par : Math.max(1, v - 1))}>−</button>
                <div className={`sc ${cls(v)}`} aria-live="polite">{v ?? "–"}</div>
                <button className="plus" aria-label={`${p.name} one more`} disabled={!live} onClick={() => setScore(p.id, hole, v == null ? par : Math.min(20, v + 1))}>+</button>
              </div>
            </div>
          );
        })}
        {live && done > 0 && (
          <button className="ghost small clearhole" onClick={() => group.forEach((p) => gross(scores, p.id, i) != null && setScore(p.id, hole, null))}>Clear this hole</button>
        )}
      </div>

      <Card d={d} hole={hole} onPick={setHole} shots={shots} group={group} />
    </div>
  );
}

/** A putting green seen at a low angle: fringe, green, cup, pin and flag. */
function PinFlag() {
  return (
    <svg className="pin" viewBox="0 0 96 80" aria-hidden="true">
      <ellipse cx="48" cy="64" rx="46" ry="14" fill="#0f5c3b" />
      <ellipse cx="48" cy="63" rx="40" ry="11" fill="#2fa865" />
      <ellipse cx="44" cy="61" rx="24" ry="5" fill="#45c07c" opacity=".55" />
      <ellipse cx="52" cy="64" rx="5" ry="2" fill="#06140c" />
      <line x1="52" y1="8" x2="52" y2="64" stroke="#f2f5f6" strokeWidth="2.6" strokeLinecap="round" />
      <path d="M53.5 8 Q66 10 78 15 Q66 20 53.5 23 Z" fill="var(--acc)" />
    </svg>
  );
}

type ShotMap = Record<string, { label: string; holes: number[] }[]>;

/** For each player, the shots they get per hole in each game they're in. */
function useShots(d: RoundData): ShotMap {
  return useMemo(() => {
    const out: ShotMap = {};
    if (!d.course) return out;
    d.games.forEach((g) => {
      const label = g.type === "match" ? `v ${d.nameOf(g.config.giver)}` : { skins: "Skins", stableford: "Stableford", stroke: "Net medal", bonus: "", target: "", match: "", vegas: "Vegas" }[g.type];
      Object.entries(gameShots(g, d.lite, d.course!)).forEach(([pid, holes]) => {
        if (!holes.some((h) => h > 0)) return;
        (out[pid] ||= []).push({ label, holes });
      });
    });
    return out;
  }, [d.games, d.lite, d.course, d.nameOf]);
}

const maxShots = (list: ShotMap[string] | undefined, i: number) => Math.max(0, ...(list || []).map((x) => x.holes[i]));

function shotLine(list: ShotMap[string] | undefined, i: number): string {
  const here = (list || []).filter((x) => x.holes[i] > 0);
  if (!here.length) return "";
  return `● ${here.map((x) => (x.holes[i] > 1 ? `${x.label} ×${x.holes[i]}` : x.label)).join(" · ")}`;
}

/** Holes down the side, players across: one nine at a time, fits a phone without sideways scrolling. */
function Card({ d, hole, onPick, shots, group }: { d: RoundData; hole: number; onPick: (h: number) => void; shots: ShotMap; group: RoundData["players"] }) {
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
                  <td key={p.id} className={`sv ${v == null ? "" : rel <= -1 ? "u" : rel >= 2 ? "o2" : rel === 1 ? "o1" : ""}`}>
                    {v ?? ""}{n > 0 && <span className="dots" aria-label={`${n} shot${n > 1 ? "s" : ""}`}>{"●".repeat(Math.min(n, 3))}</span>}
                  </td>
                );
              })}
            </tr>
          ))}
          <tr className="sub"><td>{nine ? "In" : "Out"}</td><td>{sumPar(nine * 9, nine * 9 + 9)}</td><td />{group.map((p) => <td key={p.id}>{tot(p.id, nine * 9, nine * 9 + 9)}</td>)}</tr>
          <tr className="sub total"><td>Tot</td><td>{sumPar(0, 18)}</td><td />{group.map((p) => <td key={p.id}>{tot(p.id, 0, 18)}</td>)}</tr>
        </tbody>
      </table>
      <p className="hint pad">Tap a hole to go to it. ● = a shot on that hole in at least one game. SI 1 is the hardest hole.</p>
    </div>
  );
}
