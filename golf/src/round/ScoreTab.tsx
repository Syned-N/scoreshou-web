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
  const [flight, setFlight] = useState<number>(() => Number(store.get(`tl_fl_${round!.id}`)) || myFlight || 1);
  const startHole = round!.start_hole === 10 ? 10 : 1;
  const [hole, setHole] = useState<number>(() => Math.min(18, Math.max(1, Number(store.get(`gs_h_${round!.id}`)) || startHole)));
  useEffect(() => { store.set(`tl_fl_${round!.id}`, String(flight)); }, [flight, round]);
  useEffect(() => { store.set(`gs_h_${round!.id}`, String(hole)); }, [hole, round]);
  const fl = flights.includes(flight) ? flight : flights[0] ?? 1;
  const shots = useShots(d);

  if (!players.length) return <div className="card muted">No players yet. Add them in Players.</div>;

  const i = hole - 1, par = round!.par[i];
  const group = players.filter((p) => p.flight === fl);

  // Jump to the first hole this flight hasn't finished.
  const nextOpen = () => {
    const order = playOrder(d.course!);
    for (const h of order) if (group.some((p) => gross(scores, p.id, h) == null)) return h + 1;
    return order[17] + 1;
  };

  const toPar = (pid: string) => {
    let t = 0, n = 0;
    for (let h = 0; h < 18; h++) { const v = gross(scores, pid, h); if (v != null) { t += v - round!.par[h]; n++; } }
    return n ? (t === 0 ? "E" : t > 0 ? `+${t}` : `${t}`) : "–";
  };
  const cls = (v: number | null) => (v == null ? "empty" : v - par <= -1 ? "birdie" : v - par === 1 ? "bogey" : v - par >= 2 ? "double" : "");

  return (
    <div className="stack">
      {flights.length > 1 && (
        <div className="seg" role="group" aria-label="Flight">
          {flights.map((f) => <button key={f} aria-pressed={f === fl} onClick={() => setFlight(f)}>Flight {f}</button>)}
        </div>
      )}

      <section className="green" aria-label={`Hole ${hole}`}>
        <button className="holebig" onClick={() => setHole(nextOpen())} aria-label="Jump to the next unfinished hole">
          <span className="m">Hole</span><span className="n">{hole}</span>
          <span className="pp"><span>PAR {par}</span><span>SI {round!.si[i]}</span></span>
        </button>
        <div className="seats">
          {group.map((p) => {
            const v = gross(scores, p.id, i);
            return (
              <div className="seat" key={p.id}>
                <span style={{ position: "relative" }}>
                  <Avatar name={p.name} size="lg" ring={live && v == null} />
                  {v != null && <span className="tags"><span className={`tag ${cls(v)}`}>{v}</span></span>}
                </span>
                <span className="nm">{p.name}</span>
                <span className="tp">{toPar(p.id)}</span>
              </div>
            );
          })}
        </div>
      </section>

      {live ? (
        <div className="row between">
          <p className="small muted">Gold ring: no score yet on this hole. Enter gross scores; each game applies its own strokes.</p>
          {group.some((p) => gross(scores, p.id, i) != null) && (
            <button className="ghost small" onClick={() => group.forEach((p) => gross(scores, p.id, i) != null && setScore(p.id, hole, null))}>Clear hole</button>
          )}
        </div>
      ) : <p className="small muted">This round is finished. The organiser can reopen it from Settle.</p>}

      <h2>Card</h2>
      <Card d={d} hole={hole} onPick={setHole} shots={shots} />
      <p className="small muted">SI is the stroke index: 1 is the hardest hole. A dot means that player gets a shot on that hole in at least one game; the score panel shows which games.</p>

      <div className="tray" role="region" aria-label="Enter scores">
        <div className="hd">
          <button className="navbtn" aria-label="Previous hole" onClick={() => setHole(hole === 1 ? 18 : hole - 1)}>‹</button>
          <b>Hole {hole} <span>· Par {par} · SI {round!.si[i]}</span></b>
          <button className="navbtn" aria-label="Next hole" onClick={() => setHole(hole === 18 ? 1 : hole + 1)}>›</button>
        </div>
        {group.map((p) => {
          const v = gross(scores, p.id, i);
          return (
            <div className="prow" key={p.id}>
              <Avatar name={p.name} />
              <div className="grow min0">
                <b className="ellipsis">{p.name}{p.id === meId && <span className="you">you</span>}</b>
                {shotLine(shots[p.id], i) && <span className="small shotline">{shotLine(shots[p.id], i)}</span>}
              </div>
              <div className="stepper">
                <button aria-label={`${p.name} one fewer`} disabled={!live} onClick={() => setScore(p.id, hole, v == null ? par : Math.max(1, v - 1))}>−</button>
                <div className={`sc ${cls(v)}`} aria-live="polite">{v ?? "–"}</div>
                <button className="plus" aria-label={`${p.name} one more`} disabled={!live} onClick={() => setScore(p.id, hole, v == null ? par : Math.min(20, v + 1))}>+</button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

type ShotMap = Record<string, { label: string; holes: number[] }[]>;

/** For each player, the shots they get per hole in each game they're in. */
function useShots(d: RoundData): ShotMap {
  return useMemo(() => {
    const out: ShotMap = {};
    if (!d.course) return out;
    d.games.forEach((g) => {
      const label = g.type === "match" ? `v ${d.nameOf(g.config.giver)}` : { skins: "Skins", stableford: "Stableford", stroke: "Net medal", bonus: "", target: "", match: "" }[g.type];
      Object.entries(gameShots(g, d.lite, d.course!)).forEach(([pid, holes]) => {
        if (!holes.some((h) => h > 0)) return;
        (out[pid] ||= []).push({ label, holes });
      });
    });
    return out;
  }, [d.games, d.lite, d.course, d.nameOf]);
}

const maxShots = (list: ShotMap[string] | undefined, i: number) => Math.max(0, ...(list || []).map((x) => x.holes[i]));

/** "Shot here: Skins, v Marcus" or "2 shots: v Marcus". */
function shotLine(list: ShotMap[string] | undefined, i: number): string {
  const here = (list || []).filter((x) => x.holes[i] > 0);
  if (!here.length) return "";
  const parts = here.map((x) => (x.holes[i] > 1 ? `${x.label} ×${x.holes[i]}` : x.label));
  return `● Shot: ${parts.join(" · ")}`;
}

function Card({ d, hole, onPick, shots }: { d: RoundData; hole: number; onPick: (h: number) => void; shots: ShotMap }) {
  const { round, players, scores } = d;
  const par = round!.par;
  const tot = (pid: string, a: number, b: number) => {
    let t = 0, n = 0;
    for (let i = a; i < b; i++) { const v = gross(scores, pid, i); if (v != null) { t += v; n++; } }
    return n ? t : "";
  };
  const sorted = [...players].sort((a, b) => a.flight - b.flight || a.name.localeCompare(b.name));
  const cols = [...Array(18).keys()];
  return (
    <div className="scroll-x card flush">
      <table className="grid">
        <thead>
          <tr><th className="sticky">Hole</th>{cols.map((i) => <th key={i} className={i === hole - 1 ? "cur" : ""}><button className="linkish" onClick={() => onPick(i + 1)}>{i + 1}</button></th>).flatMap((el, i) => i === 8 ? [el, <th key="out">Out</th>] : [el])}<th>In</th><th>Tot</th></tr>
          <tr className="muted"><th className="sticky">Par</th>{cols.map((i) => <th key={i}>{par[i]}</th>).flatMap((el, i) => i === 8 ? [el, <th key="o">{par.slice(0, 9).reduce((a, b) => a + b, 0)}</th>] : [el])}<th>{par.slice(9).reduce((a, b) => a + b, 0)}</th><th>{par.reduce((a, b) => a + b, 0)}</th></tr>
          <tr className="muted si"><th className="sticky">SI</th>{cols.map((i) => <th key={i}>{round!.si[i]}</th>).flatMap((el, i) => i === 8 ? [el, <th key="o" />] : [el])}<th /><th /></tr>
        </thead>
        <tbody>
          {sorted.map((p) => (
            <tr key={p.id}>
              <td className="sticky ellipsis">{p.name}</td>
              {cols.map((i) => {
                const v = gross(scores, p.id, i);
                const rel = v == null ? 0 : v - par[i];
                const n = maxShots(shots[p.id], i);
                return (
                  <td key={i} className={`${i === hole - 1 ? "cur" : ""} ${v != null && rel < 0 ? "u" : v != null && rel > 1 ? "o2" : ""} ${n ? "has-shot" : ""}`}>
                    {v ?? ""}{n > 0 && <span className="dots" aria-label={`${n} shot${n > 1 ? "s" : ""}`}>{"●".repeat(Math.min(n, 3))}</span>}
                  </td>
                );
              }).flatMap((el, i) => i === 8 ? [el, <td key="out" className="tot">{tot(p.id, 0, 9)}</td>] : [el])}
              <td className="tot">{tot(p.id, 9, 18)}</td><td className="tot">{tot(p.id, 0, 18)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
