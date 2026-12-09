import { useMemo } from "react";
import type { SData } from "./SessionPage";
import { standings } from "../engine/session";
import { finished } from "./util";

export default function StandingsTab({ d }: { d: SData }) {
  const fin = useMemo(() => d.matches.map(finished).filter(Boolean) as NonNullable<ReturnType<typeof finished>>[], [d.matches]);
  const rows = useMemo(() => standings(d.players.map((p) => p.id), fin), [d.players, fin]);
  const unit = d.session!.sport === "padel" ? "Sets" : "Games";
  return (
    <div className="stack">
      {!fin.length && <div className="card muted">No finished matches yet. Standings fill in as matches end.</div>}
      <div className="card flush">
        <table className="stand">
          <thead><tr><th>#</th><th className="l">Player</th><th>W</th><th>L</th><th title={`${unit} won minus lost`}>{unit} ±</th><th title="Points won minus lost">{d.session!.sport === "padel" ? "Games ±" : "Pts ±"}</th></tr></thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.id} className={r.id === d.meId ? "me" : ""}>
                <td>{r.played ? i + 1 : "–"}</td>
                <td className="l ellipsis">{d.nameOf(r.id)}</td>
                <td className="b">{r.won}</td><td>{r.lost}</td>
                <td>{r.unitDiff > 0 ? "+" : ""}{r.unitDiff}</td>
                <td>{r.pointDiff > 0 ? "+" : ""}{r.pointDiff}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="small muted">Ranked by wins, then win rate, then {unit.toLowerCase()} difference, then {d.session!.sport === "padel" ? "games" : "points"} difference. In doubles, each player gets the result of their team.</p>
    </div>
  );
}
