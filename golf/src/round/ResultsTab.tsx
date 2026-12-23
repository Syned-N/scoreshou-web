import { useState } from "react";
import { Link } from "react-router-dom";
import { gameFlows, gamePlayers, gross, matchSegments, playOrder, segmentText, skinsResult, vegasResult, type GameRow } from "../engine";
import { api } from "../lib/api";
import { Keeper } from "../lib/brand";
import { carries, names, opponentRows, pointGame, signed } from "./points";
import type { RoundData } from "./RoundPage";

function Points({ n }: { n: number }) {
  return <b className={n > 0 ? "pos" : n < 0 ? "neg" : ""}>{signed(n)}</b>;
}

function GameResult({ d, game }: { d: RoundData; game: GameRow }) {
  const { lite, scores, nameOf } = d;
  const course = d.course!;
  if (game.type === "match") {
    const a = nameOf(game.config.giver), b = nameOf(game.config.receiver);
    return <><strong>{a} v {b}</strong>{matchSegments(game.config, course, scores).map(s =>
      <div className="linerow" key={s.key}>{s.label}<b>{segmentText(s, a, b)}</b></div>)}</>;
  }
  if (game.type === "skins") {
    const { won } = skinsResult(game.config, lite, course, scores);
    return <>{game.config.players.map(id => <div key={id}>{nameOf(id)} · {won[id] || 0} won</div>)}
      <b>{carries(d, game.config)} carried</b></>;
  }
  if (game.type === "vegas") {
    const { total, byPlayer } = vegasResult(game.config, lite, course, scores);
    return <>{game.config.mode === "free" ? Object.entries(byPlayer).map(([id, n]) =>
      <div key={id}>{nameOf(id)} <Points n={n} /></div>) :
      [game.config.teamA, game.config.teamB].map((ids, i) =>
        <div key={i}>{ids.map(nameOf).join(" & ")} <Points n={i ? -total : total} /></div>)}</>;
  }
  const flows = gameFlows(pointGame(game), lite, course, scores, nameOf);
  return <>{gamePlayers(game).map(id => <div key={id}>{nameOf(id)} <Points n={flows.reduce((n, f) =>
    n + (f.to === id ? f.amount : f.from === id ? -f.amount : 0), 0)} /></div>)}</>;
}

export default function ResultsTab({ d }: { d: RoundData }) {
  const [byGame, setByGame] = useState(false);
  const [finishing, setFinishing] = useState(false);
  async function finish() {
    if (!d.isOwner || !d.live || d.saving || finishing) return;
    if (!window.confirm("Finish this round for everyone? Check all scores first.")) return;
    setFinishing(true);
    try {
      await api("POST", `/rounds/${d.round!.id}/finalize`, {});
      d.toast("Round finished");
    } catch {
      d.toast("Could not finish the round. Check the scores and try again.");
    } finally {
      await d.reload();
      setFinishing(false);
    }
  }
  const rows = opponentRows(d);
  const holes = playOrder(d.course!).map(i => {
    const score = d.meId ? gross(d.scores, d.meId, i) : null;
    return { score, diff: score == null ? null : score - d.course!.par[i], number: i + 1 };
  });
  const played = holes.filter(h => h.score != null);
  const total = played.length ? played.reduce((sum, h) => sum + h.score!, 0) : "–";
  const bounce = holes.find((h, i) => h.diff === 0 && holes[i - 1]?.diff === 2);
  const best = played.slice().sort((a,b) => a.diff! - b.diff!)[0];
  const moments = [
    bounce && "Bounce Back · Par after a double on hole " + bounce.number,
    best && "Best hole · " + best.score + " on hole " + best.number,
    played.length > 0 && played.filter(h => h.diff === 0).length + " pars through " + played.length,
  ].filter(Boolean);
  async function share() {
    const text = [d.round!.course_name + " · Round results", ...rows.map(r => r.label + " " + signed(r.total) + " points")].join("\n");
    try {
      if (navigator.share) await navigator.share({ text });
      else { await navigator.clipboard.writeText(text); d.toast("Results copied"); }
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) d.toast("Could not share results");
    }
  }
  return <div className="stack results">
    <section className="card">
      <h2>Round results</h2>
      {d.meId && <div><strong className="gross-total">{total}</strong> · Your gross</div>}
      <div>Points: 1 per hole or unit won</div>
      <small>Player confirmation unavailable</small>
    </section>
    <div className="result-switch">
      {["By opponent", "By game"].map((label, i) =>
        <button key={label} aria-pressed={byGame === Boolean(i)} onClick={() => setByGame(Boolean(i))}>{label}</button>)}
    </div>
    {byGame ? d.games.map(g => <section key={g.id} className="card"><h2>{names[g.type]}</h2>
      <GameResult d={d} game={g} /></section>) :
      <section className="card">{rows.map(row => <div className="pair" key={row.id}>
        <div className="linerow"><strong>{row.label}</strong><Points n={row.total} /></div>
        <small>{row.parts.map((part, i) => <span key={i}>{i > 0 && " · "}{part.name} <Points n={part.value} /></span>)}</small>
      </div>)}{!rows.length && "Add another player to compare scores."}</section>}
    {byGame && !d.games.length && <div className="card">No games yet.</div>}
    {!!moments.length && <section className="card">
      <Keeper mood="celebrating" size={88} /><h2>Shou Moments</h2>
      {moments.map(m => <div key={String(m)}>{m}</div>)}
    </section>}
    {d.live && d.isOwner && (
      <button className="ghost big" disabled={!!d.saving || finishing} onClick={finish}>
        {finishing ? "Finishing…" : "Finish round"}
      </button>
    )}
    <button className="ghost big" onClick={share}>Share result</button>
    <Link className="btn primary big" to={`/new?again=${d.round!.id}`}>Rematch</Link>
  </div>;
}
