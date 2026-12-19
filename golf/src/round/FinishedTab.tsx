import type { RoundData } from "./RoundPage";
import { gameFlows, gameLabel, gross, playOrder } from "../engine";
import { prizeLine } from "./GamesTab";
import Avatar from "../lib/Avatar";
import GameTag from "../lib/GameTag";
import { Keeper } from "../lib/brand";

/**
 * After the last hole, before settle-up: final scores and who won each game. No money on this screen,
 * so the Keeper (celebrating) never sits next to an amount. Settle-up is one tap away.
 */
export default function FinishedTab({ d, onSettle }: { d: RoundData; onSettle: () => void }) {
  const r = d.round!;
  const par = r.par.reduce((a, b) => a + b, 0);
  const order = d.course ? playOrder(d.course) : [];
  const rows = d.players.map((p) => {
    let g = 0, n = 0, pp = 0;
    order.forEach((h) => { const v = gross(d.scores, p.id, h); if (v != null) { g += v; n++; pp += r.par[h]; } });
    return { p, gross: g, thru: n, toPar: g - pp, net: Math.round(g - (n === 18 ? p.handicap : (p.handicap * n) / 18)) };
  }).sort((a, b) => a.net - b.net || a.gross - b.gross);
  const allIn = rows.every((x) => x.thru === 18);
  const toPar = (v: number) => (v === 0 ? "E" : v > 0 ? `+${v}` : `${v}`);

  // Each money game's winner(s): whoever comes out ahead in it. Amounts are left for Settle-up.
  const results = d.course ? d.games.map((g) => {
    if (g.config.prize) return { g, text: prizeLine(g, d) };
    const by: Record<string, number> = {};
    gameFlows(g, d.lite, d.course!, d.scores, d.nameOf).forEach((f) => { by[f.to] = (by[f.to] || 0) + f.amount; by[f.from] = (by[f.from] || 0) - f.amount; });
    const top = Math.max(0, ...Object.values(by));
    const won = Object.keys(by).filter((id) => top > 0 && Math.abs(by[id] - top) < 0.005);
    return { g, gain: won.length > 0, text: won.length ? `${won.map(d.nameOf).join(" & ")} ${won.length > 1 ? "share it" : "wins"}` : "All square" };
  }) : [];

  return (
    <div className="stack">
      <section className="card finishhead">
        <Keeper mood="celebrating" size={120} />
        <div className="min0 stack-s">
          <span className="kicker">{allIn ? "Round finished" : "Nearly there"}</span>
          <h2 className="ftitle">{allIn ? "That's the round." : `${rows.filter((x) => x.thru < 18).map((x) => x.p.name).join(", ")} still to finish`}</h2>
          {allIn && <span className="small muted">Shou up again tomorrow.</span>}
          <span className="small muted">{r.course_name}{r.tee_name ? ` · ${r.tee_name} tees` : ""} · Par {par}</span>
        </div>
      </section>

      <h2>Final scores</h2>
      <div className="card flush">
        <table className="finaltbl">
          <thead><tr><th scope="col">Player</th><th scope="col">Gross</th><th scope="col">To par</th><th scope="col">Net</th></tr></thead>
          <tbody>
            {rows.map((x, i) => (
              <tr key={x.p.id} className={i === 0 ? "lead" : ""}>
                <th scope="row"><span className="who"><Avatar name={x.p.name} /><span className="ellipsis">{x.p.name}{x.p.id === d.meId && <span className="you">you</span>}</span></span></th>
                <td className="num">{x.thru ? x.gross : "–"}{x.thru < 18 && x.thru > 0 && <span className="small muted"> ({x.thru})</span>}</td>
                <td className={`num ${x.toPar > 0 ? "neg" : x.toPar < 0 ? "pos" : ""}`}>{x.thru ? toPar(x.toPar) : "–"}</td>
                <td className="num b">{x.thru ? x.net : "–"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <span className="small muted">Net uses each player's full handicap.</span>

      {results.length > 0 && (
        <>
          <h2>Game results</h2>
          <div className="card">
            {results.map(({ g, text, gain }) => (
              <div className="linerow" key={g.id}>
                <span className="glabel"><GameTag g={g} size="icon" /><span className="min0 ellipsis">{gameLabel(g, d.nameOf)}</span></span>
                <span className={gain ? "small b pos" : "small b"}>{text}</span>
              </div>
            ))}
          </div>
        </>
      )}

      <button className="primary big" onClick={onSettle}>Settle up</button>
      {d.live && d.isOwner && <span className="small muted">Settle-up shows who pays whom. Finish the round there to lock the transfers.</span>}
    </div>
  );
}
