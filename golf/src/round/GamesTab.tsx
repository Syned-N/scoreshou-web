import Avatar from "../lib/Avatar";
import SetupHeader from "../lib/SetupHeader";
import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { currencyOr, fmtMoney } from "../engine/money";
import GameTag, { tagLabel } from "../lib/GameTag";
import type { RoundData } from "./RoundPage";
import type { GameDb, Round, RoundPlayer } from "../lib/types";
import { api, errMsg } from "../lib/api";
import {
  matchSegments, segmentText, matchStrokes, matchTotalStrokes, splitByNine, skinsResult, potStandings, gameFlows, gamePlayers, prizeResult,
  skinsPlayerStrokes, bonusEvents, targetSegments, vegasResult, vegasFour, sixesResult, splitResult, sum, remapGame, gameLabel,
  type MatchConfig, type SkinsConfig, type PotConfig, type BonusConfig, type TargetConfig, type VegasConfig, type SixesConfig, type SplitConfig, type PrizeOpt,
} from "../engine";

/** Amounts in the round's currency, e.g. "SGD 5" or "VND 50,000". */
const money = (d: RoundData, v: number) => fmtMoney(v, d.round?.currency);
const cur = (d: RoundData) => currencyOr(d.round?.currency);

export default function GamesTab({ d }: { d: RoundData }) {
  const [adding, setAdding] = useState(() => d.live && new URLSearchParams(location.search).get("add") === "1");
  const setup = adding && !d.games.length && new URLSearchParams(location.search).get("add") === "1";
  const [mine, setMine] = useState(false);
  const games = d.games.filter((g) => !mine || !d.meId || gamePlayers(g).includes(d.meId));

  return (
    <div className={setup ? "stack heritage-form" : "stack live-games"}>
      {setup && <SetupHeader flow="round" step={3} title="Choose games" />}
      <div className="row between">
        <div className="seg" role="group" aria-label="Filter">
          <button aria-pressed={!mine} onClick={() => setMine(false)}>All ({d.games.length})</button>
          <button aria-pressed={mine} disabled={!d.meId} onClick={() => setMine(true)}>Mine</button>
        </div>
        <span className="row gap-s">
          {d.live && <button className={adding ? "ghost" : "primary"} onClick={() => setAdding(!adding)}>{adding ? "Cancel" : "Add a game"}</button>}
        </span>
      </div>
      {adding && <AddGame d={d} done={() => setAdding(false)} />}
      {games.length === 0 && !adding && (
        <div className="card muted">No games yet. Tap “Add a game” to set up match play, skins, buggy skins, Vegas, Sixes, 6-Point Split, birdies or a points pot.</div>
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
    <div className="card game-result">
      <div className="row between top">
        <div className="min0">
          <GameTag g={g} label={tagLabel(g)} />
          <b className="big">{g.type === "match" ? `${d.nameOf(g.config.giver)} v ${d.nameOf(g.config.receiver)}` : g.type === "skins" && g.config.teams && g.config.teams.length >= 2 ? g.config.teams.map((t) => t.map(d.nameOf).join(" & ")).join(" v ") : g.type === "target" ? `${d.nameOf(g.config.a)} v ${d.nameOf(g.config.b)}` : g.type === "vegas" ? (g.config.mode === "free" ? `Free pick: ${vegasFour(g.config).map(d.nameOf).join(", ")}` : `${d.nameOf(g.config.teamA[0])} & ${d.nameOf(g.config.teamA[1])} v ${d.nameOf(g.config.teamB[0])} & ${d.nameOf(g.config.teamB[1])}`) : `${gamePlayers(g).length} players`}</b>
        </div>
        <div className="row gap-s">
          {myNet != null && myNet !== 0 && <span className={`pill ${myNet > 0 ? "good result-gain" : "bad result-loss"}`}>{myNet > 0 ? "+" : "−"}{money(d, Math.abs(myNet))}</span>}
          {canDelete && <button className={`x ${armed ? "armed" : ""}`} onClick={del} aria-label="Delete game">{armed ? "Delete?" : "✕"}</button>}
        </div>
      </div>
      {g.type === "match" && <MatchBody cfg={g.config} d={d} />}
      {g.type === "skins" && <SkinsBody cfg={g.config} d={d} />}
      {(g.type === "stableford" || g.type === "stroke") && <PotBody kind={g.type} cfg={g.config} d={d} />}
      {g.type === "bonus" && <BonusBody cfg={g.config} d={d} />}
      {g.type === "target" && <TargetBody cfg={g.config} d={d} />}
      {g.type === "vegas" && <VegasBody cfg={g.config} d={d} />}
      {g.type === "sixes" && <SixesBody cfg={g.config} d={d} />}
      {g.type === "split" && <SplitBody cfg={g.config} d={d} />}
      {g.config.prize && <div className="prizenote top-s">{prizeLine(g, d)} Not counted in the money.</div>}
    </div>
  );
}

/** "Marcus is buying lunch so far." for a game played for a prize. */
export function prizeLine(g: GameDb, d: RoundData): string {
  const r = d.course ? prizeResult(g, d.lite, d.course, d.scores, d.nameOf) : null;
  if (!r) return "";
  const what = r.prize.toLowerCase();
  if (!r.started || !r.buyers.length) return r.open ? `Playing for ${what}. Level so far.` : `Tied for ${what}: split it.`;
  const who = r.buyers.map(d.nameOf).join(" and ");
  const forWhom = r.winners.length ? ` for ${r.winners.map(d.nameOf).join(" and ")}` : "";
  return r.open ? `${who} ${r.buyers.length > 1 ? "are" : "is"} buying ${what} so far.` : `${who} ${r.buyers.length > 1 ? "buy" : "buys"} ${what}${forWhom}.`;
}
const stakeTxt = (cfg: PrizeOpt, t: string) => (cfg.prize ? `Playing for ${cfg.prize.toLowerCase()}` : t);

function MatchBody({ cfg, d }: { cfg: MatchConfig; d: RoundData }) {
  const segs = matchSegments(cfg, d.course!, d.scores);
  const shots = matchStrokes(cfg, d.course!.si);
  const holes = shots.map((s, i) => (s ? `${i + 1}${s > 1 ? "×" + s : ""}` : "")).filter(Boolean);
  const n = matchTotalStrokes(cfg);
  const giverName = d.nameOf(cfg.giver), recvName = d.nameOf(cfg.receiver);
  return (
    <>
      <div className="small muted">
        {n ? `${giverName} gives ${n}${cfg.split ? ` (${cfg.front} front, ${cfg.back} back)` : ""}` : "Level"} · {stakeTxt(cfg, `${money(d, cfg.stakes.front)} / ${money(d, cfg.stakes.back)} / ${money(d, cfg.stakes.overall)}`)}
      </div>
      <div className="segs">
        {segs.map((s) => {
          const lead = s.diff > 0 ? cfg.giver : s.diff < 0 ? cfg.receiver : null;
          const mood = d.meId && lead && (d.meId === cfg.giver || d.meId === cfg.receiver) ? (lead === d.meId ? "good" : "bad") : "";
          return (
            <div key={s.key} className={`sg ${mood} ${s.done && s.played ? "done" : ""}`}>
              <div className="k"><span>{s.label}</span>{!cfg.prize && <span>{money(d, s.stake)}</span>}</div>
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
  const teams = cfg.teams && cfg.teams.length >= 2 ? cfg.teams : null;
  const mark = (h: { winner: string | null; team: number | null }) => (h.team != null ? `B${h.team + 1}` : initials(h.winner!));
  const last = r.seq.filter((h) => h.status !== "pending").pop();
  const nextHole = last ? r.seq[r.seq.indexOf(last) + 1]?.hole : undefined;
  return (
    <>
      <div className="small muted">
        {stakeTxt(cfg, `${money(d, cfg.stake)} a skin from each player${teams ? " in a losing buggy" : ""}`)}{teams ? " · best ball per buggy" : ""}{cfg.boost ? ` · birdie ×${cfg.boost.birdie}, eagle ×${cfg.boost.eagle}${cfg.carryover ? (cfg.boost.scope === "pot" ? " (whole pot)" : " (this hole only)") : ""}` : ""} · {cfg.net ? (cfg.custom ? "net, strokes set by the group" : `net, ${cfg.allowance}%${cfg.basis === "low" ? " off the low man" : ""}`) : "gross"} · {cfg.carryover ? "carryovers" : "no carryovers"}
      </div>
      <div className="strip" aria-label="Skins by hole">
        {r.holes.map((h) => (
          <span key={h.hole} className={`sk ${h.status}`} title={`Hole ${h.hole}`}>
            <i>{h.hole}</i>{h.status === "won" ? mark(h) + (h.value > 1 ? h.value : "") + (h.boost ? "★" : "") : h.status === "carry" ? "→" : h.status === "dead" ? "×" : ""}
          </span>
        ))}
      </div>
      {last?.status === "carry" && nextHole && <div className="small"><b>{last.value + 1} skins</b> riding on hole {nextHole}</div>}
      {last?.status === "carry" && !nextHole && <div className="small muted">Last hole tied: {last.value} skin{last.value > 1 ? "s" : ""} go unclaimed.</div>}
      <div className="tbl">
        {teams ? teams.map((t, k) => (
          <div key={k} className="tr">
            <span className="ellipsis"><b>B{k + 1}</b> {t.map(d.nameOf).join(" & ")}{cfg.net && <span className="small muted"> · {t.map((id) => `${sum(r.strokes[id] || [])}`).join(" & ")} shots</span>}</span>
            <span className={r.won[t[0]] ? "num pos" : "num"}>{r.won[t[0]] ?? 0} skins</span>
          </div>
        )) : cfg.players.map((id) => (
          <div key={id} className="tr">
            <span className="ellipsis">{d.nameOf(id)}{cfg.net && r.strokes[id] && <span className="small muted"> · {strokeText(r.strokes[id])}</span>}</span>
            <span className={r.won[id] ? "num pos" : "num"}>{r.won[id] ?? 0} skins</span>
          </div>
        ))}
      </div>
    </>
  );
}

/** "6 shots: 3 front, 3 back" from a per-hole allocation. */
function strokeText(a: number[]) {
  const t = sum(a);
  if (!t) return "no shots";
  return `${t} shot${t === 1 ? "" : "s"}: ${sum(a.slice(0, 9))} front, ${sum(a.slice(9))} back`;
}

function VegasBody({ cfg, d }: { cfg: VegasConfig; d: RoundData }) {
  if (cfg.mode === "free") return <VegasFreeBody cfg={cfg} d={d} />;
  const r = vegasResult(cfg, d.lite, d.course!, d.scores);
  const team = (t: [string, string]) => `${d.nameOf(t[0])} & ${d.nameOf(t[1])}`;
  const lead = r.total > 0 ? team(cfg.teamA) : r.total < 0 ? team(cfg.teamB) : null;
  const mine = d.meId ? (cfg.teamA.includes(d.meId) ? 1 : cfg.teamB.includes(d.meId) ? -1 : 0) : 0;
  const mood = mine && r.total ? (Math.sign(r.total) === mine ? "good" : "bad") : "";
  return (
    <>
      <div className="small muted">{stakeTxt(cfg, `${money(d, cfg.stake)} a point`)} · {cfg.net ? (cfg.custom ? "net, strokes set by the group" : `net, ${cfg.allowance}%${cfg.basis === "low" ? " off the low man" : ""}`) : "gross"}{cfg.flip ? " · birdie flips" : ""}</div>
      <div className={`sg ${mood}`} style={{ marginTop: 8 }}>
        <div className="k"><span>Thru {r.played}</span>{!cfg.prize && <span>{money(d, Math.abs(r.total) * cfg.stake)} each</span>}</div>
        <div className="v">{r.played === 0 ? "Not started" : lead ? `${lead} +${Math.abs(r.total)}` : "All square"}</div>
      </div>
      <div className="tbl">
        <div className="tr th vrow"><span>Hole</span><span className="num">{d.nameOf(cfg.teamA[0]).slice(0, 5)}/{d.nameOf(cfg.teamA[1]).slice(0, 5)}</span><span className="num">{d.nameOf(cfg.teamB[0]).slice(0, 5)}/{d.nameOf(cfg.teamB[1]).slice(0, 5)}</span><span className="num">Pts</span></div>
        {r.holes.filter((h) => h.done).slice(-6).map((h) => (
          <div key={h.hole} className="tr vrow">
            <span>{h.hole}</span>
            <span className="num">{h.a}{h.flipped === "A" ? " ↺" : ""}</span>
            <span className="num">{h.b}{h.flipped === "B" ? " ↺" : ""}</span>
            <span className={`num b ${h.points > 0 ? "pos" : h.points < 0 ? "neg" : "muted"}`}>{h.points > 0 ? "+" : ""}{h.points}</span>
          </div>
        ))}
      </div>
      <div className="small muted">Pts are from {team(cfg.teamA)}'s side; showing the last 6 holes. ↺ = number flipped by the other team's birdie.</div>
    </>
  );
}

/** Free pick: pairs change hole to hole, so the standing is per player. */
function VegasFreeBody({ cfg, d }: { cfg: VegasConfig; d: RoundData }) {
  const r = vegasResult(cfg, d.lite, d.course!, d.scores);
  const ids = vegasFour(cfg).slice().sort((x, y) => r.byPlayer[y] - r.byPlayer[x]);
  const pair = (t: [string, string] | null) => (t ? t.map((id) => d.nameOf(id).slice(0, 6)).join(" & ") : "");
  return (
    <>
      <div className="small muted">Pairs picked each hole · {stakeTxt(cfg, `${money(d, cfg.stake)} a point`)} · {cfg.net ? (cfg.custom ? "net, strokes set by the group" : `net, ${cfg.allowance}%${cfg.basis === "low" ? " off the low man" : ""}`) : "gross"}{cfg.flip ? " · birdie flips" : ""}</div>
      {r.missing.length > 0 && <p className="notice" style={{ marginTop: 8 }}>Pairs not recorded for hole{r.missing.length > 1 ? "s" : ""} {r.missing.join(", ")}, so {r.missing.length > 1 ? "they don't" : "it doesn't"} count yet. Set them on the Score screen.</p>}
      <div className="tbl" style={{ marginTop: 8 }}>
        <div className="tr th vrow2"><span>Player</span><span className="num">Points</span>{!cfg.prize && <span className="num">Money</span>}</div>
        {ids.map((id) => {
          const v = r.byPlayer[id];
          return (
            <div key={id} className="tr vrow2">
              <span className="ellipsis">{d.nameOf(id)}{id === d.meId && <span className="muted small"> · you</span>}</span>
              <span className={`num b ${v > 0 ? "pos" : v < 0 ? "neg" : "muted"}`}>{v > 0 ? "+" : ""}{v}</span>
              {!cfg.prize && <span className={`num ${v > 0 ? "pos" : v < 0 ? "neg" : ""}`}>{v ? `${v > 0 ? "+" : "−"}${money(d, Math.abs(v) * cfg.stake)}` : "–"}</span>}
            </div>
          );
        })}
      </div>
      <div className="tbl">
        <div className="tr th vrow"><span>Hole</span><span>Pair</span><span className="num">Other</span><span className="num">Pts</span></div>
        {r.holes.filter((h) => h.done).slice(-6).map((h) => (
          <div key={h.hole} className="tr vrow">
            <span>{h.hole}</span>
            <span className="ellipsis small">{pair(h.pairA)} {h.a}{h.flipped === "A" ? " ↺" : ""}</span>
            <span className="num small">{h.b}{h.flipped === "B" ? " ↺" : ""}</span>
            <span className={`num b ${h.points > 0 ? "pos" : h.points < 0 ? "neg" : "muted"}`}>{h.points > 0 ? "+" : ""}{h.points}</span>
          </div>
        ))}
      </div>
      <div className="small muted">Pts are from the pair named on each line; showing the last 6 holes. Each hole, each player on the losing pair pays one on the winning pair.</div>
    </>
  );
}

function BonusBody({ cfg, d }: { cfg: BonusConfig; d: RoundData }) {
  const ev = bonusEvents(cfg, d.course!, d.scores);
  const others = cfg.players.length - 1;
  return (
    <>
      <div className="small muted">Gross · {stakeTxt(cfg, `${money(d, cfg.birdie)} a birdie, ${money(d, cfg.eagle)} an eagle or better, from each other player`)}</div>
      <div className="tbl">
        {cfg.players.map((id) => {
          const mine = ev.filter((e) => e.pid === id);
          const b = mine.filter((e) => e.kind === "birdie"), e = mine.filter((x) => x.kind === "eagle");
          return (
            <div key={id} className="tr">
              <span className="ellipsis">{d.nameOf(id)}{mine.length > 0 && <span className="small muted"> · {mine.map((x) => `${x.kind === "eagle" ? "E" : "B"}${x.hole}`).join(" ")}</span>}</span>
              <span className={mine.length ? "num pos" : "num"}>{b.length}B {e.length}E{!cfg.prize && ` · ${money(d, sum(mine.map((x) => x.amount)) * others)}`}</span>
            </div>
          );
        })}
      </div>
    </>
  );
}

function TargetBody({ cfg, d }: { cfg: TargetConfig; d: RoundData }) {
  const segs = targetSegments(cfg, d.scores);
  const t = (id: string) => cfg.targets[id] || { front: 0, back: 0 };
  const fmt = (v: number) => (v > 0 ? "+" : v < 0 ? "−" : "±") + (Math.abs(v) % 1 ? Math.abs(v).toFixed(1) : Math.abs(v));
  return (
    <>
      <div className="small muted">
        Targets: {d.nameOf(cfg.a)} {t(cfg.a).front}/{t(cfg.a).back} · {d.nameOf(cfg.b)} {t(cfg.b).front}/{t(cfg.b).back} · {stakeTxt(cfg, `${money(d, cfg.stakes.front)} / ${money(d, cfg.stakes.back)} / ${money(d, cfg.stakes.overall)}`)}
      </div>
      <div className="segs">
        {segs.map((s) => {
          const mood = d.meId && s.leader && (d.meId === cfg.a || d.meId === cfg.b) ? (s.leader === d.meId ? "good" : "bad") : "";
          return (
            <div key={s.key} className={`sg ${mood} ${s.done ? "done" : ""}`}>
              <div className="k"><span>{s.label}</span>{!cfg.prize && <span>{money(d, s.stake)}</span>}</div>
              <div className="v">
                {s.played === 0 ? "Not started" : (
                  <>
                    {s.leader ? `${d.nameOf(s.leader)}${s.done ? " wins" : " ahead"}` : s.done ? "Push" : "Level"}
                    <span className="small muted" style={{ display: "block", fontWeight: 400 }}>
                      {[cfg.a, cfg.b].map((id, i) => (
                        <span key={id}>{i > 0 && " · "}{d.nameOf(id).slice(0, 8)} {s.done && `${s.gross[id]} (`}
                          <span className={s.rel[id] > 0 ? "neg" : s.rel[id] < 0 ? "pos" : ""}>{fmt(s.rel[id])}</span>{s.done && ")"}
                        </span>
                      ))}
                    </span>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>
      <div className="small muted">Gross score against your own target. Further under (or less over) wins. While a nine is in progress, targets count pro rata for the holes played.</div>
    </>
  );
}

function PotBody({ kind, cfg, d }: { kind: "stableford" | "stroke"; cfg: PotConfig; d: RoundData }) {
  const r = potStandings(kind, cfg, d.lite, d.course!, d.scores);
  return (
    <>
      <div className="small muted">{stakeTxt(cfg, `${money(d, cfg.stake)} each, winner takes ${money(d, cfg.stake * cfg.players.length)}`)} · {cfg.allowance}% handicap{cfg.basis === "low" ? " off the low man" : ""}</div>
      <h3 className="standings-title">Leaderboard</h3>
      <div className="tbl standings">
        <div className="tr th"><span>Player</span><span className="num">Shots</span><span className="num">Thru</span><span className="num">{kind === "stableford" ? "Points" : "Net"}</span></div>
        {r.rows.map((x) => (
          <div key={x.id} className={`tr ${r.leaders.includes(x.id) ? "lead" : ""}`}>
            <span className="standing-player"><Avatar name={d.nameOf(x.id)} /><span className="ellipsis">{d.nameOf(x.id)}</span></span><span className="num">{x.strokes}</span><span className="num">{x.thru}</span><span className="num b">{x.thru ? x.total : "–"}</span>
          </div>
        ))}
      </div>
      {!r.complete && r.commonHoles > 0 && <div className="small muted">Leader is judged on the {r.commonHoles} holes everyone has played.</div>}
    </>
  );
}

/* ---------------------------------------------------------------- add */

type Kind = "match" | "skins" | "buggy" | "vegas" | "sixes" | "split" | "target" | "bonus" | "stableford" | "stroke";

/** Settings a game keeps as numbers rather than working out from handicaps on the day. */
const fixedStrokes = (g: GameDb) => g.type === "match" || g.type === "target" || !!(g.config as { custom?: unknown }).custom;

/**
 * Same games as last time: copies an earlier round's games onto today's players (matched by account, then name),
 * shows what was left out and why, and adds only the ones ticked after review.
 * With `from` (Play again) it opens on that round; otherwise on the latest earlier round with games.
 */
function LastGames({ d, done }: { d: RoundData; done: () => void }) {
  type Row = { type: GameDb["type"]; config: object; label: string; check: string | null; on: boolean };
  type Found = { round: Round; rows: Row[]; skipped: string[]; hcps: string[]; course: string | null; noGames: boolean };
  const from = useMemo(() => new URLSearchParams(location.search).get("from"), []);
  const [state, setState] = useState<"idle" | "loading" | "none" | Found>(from ? "loading" : "idle");
  useEffect(() => { if (from) find(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  function review(old: { round: Round; players: RoundPlayer[]; games: GameDb[] }): Found {
    const map: Record<string, string> = {};
    old.players.forEach((op) => {
      const np = d.players.find((p) => op.user_id && p.user_id === op.user_id) || d.players.find((p) => p.name.trim().toLowerCase() === op.name.trim().toLowerCase());
      if (np) map[op.id] = np.id;
    });
    const oldIds = new Set(old.players.map((p) => p.id));
    const oldName = (id: string) => old.players.find((p) => p.id === id)?.name || "someone";
    const moved = new Set<string>(), hcps: string[] = [];
    old.players.forEach((op) => {
      const np = d.players.find((p) => p.id === map[op.id]);
      if (np && Number(np.handicap) !== Number(op.handicap)) { moved.add(op.id); hcps.push(`${np.name} ${Number(op.handicap)} → ${Number(np.handicap)}`); }
    });
    const rows: Row[] = [], skipped: string[] = [];
    old.games.forEach((g) => {
      const cfg = remapGame(g, oldIds, map);
      if (!cfg) {
        const gone = gamePlayers(g).filter((id) => !map[id]).map(oldName);
        skipped.push(`${gameLabel(g, oldName)} (${gone.join(" and ")} not in this round)`);
        return;
      }
      const check = fixedStrokes(g) && gamePlayers(g).some((id) => moved.has(id))
        ? "Strokes are last time's numbers and a handicap has changed. Untick it and set it up again if they should change." : null;
      rows.push({ type: g.type, config: cfg, label: gameLabel({ ...g, config: cfg } as GameDb, d.nameOf) + (g.config.prize ? ` · ${g.config.prize}` : ""), check, on: true });
    });
    const course = d.round && old.round.course_name.trim().toLowerCase() !== d.round.course_name.trim().toLowerCase() ? old.round.course_name : null;
    return { round: old.round, rows, skipped, hcps, course, noGames: !old.games.length };
  }

  async function find() {
    setState("loading");
    try {
      if (from) { setState(review(await api("GET", `/rounds/${from}`))); return; }
      const list = (await api<Round[]>("GET", "/rounds")).filter((r) => r.id !== d.round!.id).slice(0, 6);
      for (const r of list) {
        const old = await api<{ round: Round; players: RoundPlayer[]; games: GameDb[] }>("GET", `/rounds/${r.id}`);
        if (old.games.length) { setState(review(old)); return; }
      }
      setState("none");
    } catch (e) { d.toast(errMsg(e)); setState(from ? "none" : "idle"); }
  }
  async function add(f: Found) {
    const pick = f.rows.filter((r) => r.on);
    if (await insertGames(d, pick.map((r) => ({ type: r.type as Kind, config: r.config })))) { d.toast(`Added ${pick.length} game${pick.length === 1 ? "" : "s"}`); done(); }
  }

  if (state === "idle" || state === "loading")
    return <button className="solid big" disabled={state === "loading"} onClick={find}>{state === "loading" ? "Looking…" : "Same games as last time"}</button>;
  if (state === "none") return <div className="card muted">No earlier round with games to copy. Pick a game below.</div>;
  const when = new Date(state.round.played_on + "T00:00").toLocaleDateString(undefined, { day: "numeric", month: "short" });
  const picked = state.rows.filter((r) => r.on).length;
  const toggle = (k: number) => setState({ ...state, rows: state.rows.map((r, i) => (i === k ? { ...r, on: !r.on } : r)) });
  return (
    <div className="card stack">
      <div><b className="big">Games from {state.round.name}</b><div className="small muted">{state.round.course_name} · {when}. Same strokes and amounts as that day. Tick the ones to play again.</div></div>
      {state.noGames && <span className="small muted">That round had no games. Pick a game below.</span>}
      {state.rows.length > 0 && (
        <fieldset className="review">
          <legend className="sr">Games to add</legend>
          {state.rows.map((r, k) => (
            <label key={k} className={`revrow${r.check ? " revflag" : ""}`}>
              <input type="checkbox" checked={r.on} onChange={() => toggle(k)} />
              <span className="min0"><span className="revlabel">{r.label}</span>{r.check && <span className="small revcheck">{r.check}</span>}</span>
            </label>
          ))}
        </fieldset>
      )}
      {state.hcps.length > 0 && <p className="small">Handicaps changed since then: {state.hcps.join("; ")}. Games worked out from handicaps use today's.</p>}
      {state.course && <p className="notice">Last time was at {state.course}. Check any target scores against today's course.</p>}
      {state.skipped.length > 0 && <p className="notice">Left out: {state.skipped.join("; ")}.</p>}
      {state.rows.length > 0
        ? <button className="primary big" disabled={!picked} onClick={() => add(state)}>{picked ? `Add ${picked === 1 ? "this game" : `these ${picked} games`}` : "Tick a game to add"}</button>
        : !state.noGames && <span className="small muted">None of those games fit today's players. Pick a game below.</span>}
    </div>
  );
}

const TILES: [Kind, string, string][] = [
  ["match", "Match play", "One v one. Front, back and overall."],
  ["skins", "Skins", "Win the hole outright, win the skin."],
  ["buggy", "Buggy skins", "Best ball in each buggy plays."],
  ["vegas", "Vegas", "2 v 2. Your two scores make a number."],
  ["sixes", "Sixes (Partners)", "4 players. New partner every 6 holes."],
  ["split", "6-Point Split", "3 players. 6 points a hole: 4-2-0."],
  ["bonus", "Birdies", "Paid for every real birdie and eagle."],
  ["target", "Target score", "Beat your own target for each nine."],
  ["stableford", "Stableford", "Most points takes the pot."],
  ["stroke", "Net medal", "Lowest net score takes the pot."],
];

/** What the game being set up is played for: money, or something like lunch that stays out of settlement. */
interface Prize { money: boolean; cfg: PrizeOpt; rule: "last" | "losers"; setRule: (r: "last" | "losers") => void }
const PrizeCtx = createContext<Prize>({ money: true, cfg: {}, rule: "last", setRule: () => {} });
const usePrize = () => useContext(PrizeCtx);

/** Shown under More options when a prize game has more than two sides. */
function WhoBuys() {
  const pz = usePrize();
  if (pz.money) return null;
  return (
    <div className="row between gap wrap">
      <span className="small b">Who buys</span>
      <div className="seg" role="group" aria-label="Who buys">
        <button aria-pressed={pz.rule === "last"} onClick={() => pz.setRule("last")}>Last place</button>
        <button aria-pressed={pz.rule === "losers"} onClick={() => pz.setRule("losers")}>Everyone behind the winner</button>
      </div>
    </div>
  );
}

/** Folds the less-used settings away, with a one-line summary of what's set. */
function More({ summary, children }: { summary: string; children: React.ReactNode }) {
  return (
    <details className="more">
      <summary><span className="min0"><b>More options</b><span className="sum">{summary}</span></span><span className="chg" /></summary>
      <div className="stack">{children}</div>
    </details>
  );
}

/** A text setting that remembers the last value used on this phone. */
function useSaved(key: string, init: string): [string, (v: string) => void] {
  const k = `gs_set_${key}`;
  const [v, setV] = useState<string>(() => { try { return localStorage.getItem(k) ?? init; } catch { return init; } });
  return [v, (x: string) => { setV(x); try { localStorage.setItem(k, x); } catch { /* storage blocked */ } }];
}
function useSavedFlag(key: string, init: boolean): [boolean, (v: boolean) => void] {
  const [v, setV] = useSaved(key, init ? "1" : "0");
  return [v === "1", (x: boolean) => setV(x ? "1" : "0")];
}

function AddGame({ d, done }: { d: RoundData; done: () => void }) {
  const [kind, setKind] = useState<Kind | null>(null);
  const [money, setMoney] = useState(true);
  const [what, setWhat] = useState("Lunch");
  const [rule, setRule] = useState<"last" | "losers">("last");
  if (!kind) {
    return (
      <>
        <LastGames d={d} done={done} />
        <div className="tiles">
          {TILES.filter(([k]) => (k === "sixes" ? group(d).length === 4 : k === "split" ? group(d).length === 3 : true)).map(([k, name, desc]) => (
            <button key={k} className="tile" onClick={() => setKind(k)}><GameTag kind={k} size="icon" /><b>{name}</b><span>{desc}</span></button>
          ))}
        </div>
      </>
    );
  }
  const prize: Prize = { money, rule, setRule, cfg: money ? {} : { prize: what.trim() || "Lunch", prizeRule: rule } };
  return (
    <div className="card stack">
      <div className="row between">
        <b className="big">{TILES.find((t) => t[0] === kind)![1]}</b>
        <button className="ghost small" onClick={() => setKind(null)}>‹ All games</button>
      </div>
      <span className="lbl">Playing for</span>
      <div className="seg" role="group" aria-label="Playing for">
        <button aria-pressed={money} onClick={() => setMoney(true)}>Money</button>
        <button aria-pressed={!money} onClick={() => setMoney(false)}>Something else</button>
      </div>
      {!money && (
        <>
          <label className="fld"><span className="lbl">What are you playing for?</span>
            <input id="pz_what" value={what} maxLength={24} onChange={(e) => setWhat(e.target.value)} placeholder="Lunch" /></label>
          <div className="prizenote">Scored like any other game, but kept out of the money and PayNow.</div>
        </>
      )}
      <PrizeCtx.Provider value={prize}>
        {kind === "match" ? <MatchForm d={d} done={done} />
          : kind === "skins" ? <SkinsForm key="skins" d={d} done={done} />
          : kind === "buggy" ? <SkinsForm key="buggy" d={d} done={done} buggies />
          : kind === "vegas" ? <VegasForm d={d} done={done} />
          : kind === "sixes" ? <GroupForm d={d} done={done} kind="sixes" />
          : kind === "split" ? <GroupForm d={d} done={done} kind="split" />
          : kind === "target" ? <TargetForm d={d} done={done} />
          : kind === "bonus" ? <BonusForm d={d} done={done} />
          : <PotForm d={d} kind={kind} done={done} />}
      </PrizeCtx.Provider>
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
/** Keep only a whole number (optionally negative), at most 2 digits. */
const cleanInt = (v: string, neg = true) => { const m = v.replace(neg ? /[^\d-]/g : /\D/g, "").replace(/(?!^)-/g, ""); return m.startsWith("-") ? "-" + m.slice(1, 3) : m.slice(0, 2); };
const strokesOk = (v: string | undefined) => v == null || v.trim() === "" || (/^-?\d{1,2}$/.test(v) && Number(v) >= -10 && Number(v) <= 54);

function MatchForm({ d, done }: { d: RoundData; done: () => void }) {
  const [a, setA] = useState(d.meId || "");
  const [b, setB] = useState("");
  const [swap, setSwap] = useState(false);
  const [strokes, setStrokes] = useState<string | null>(null);
  const [split, setSplit] = useState(false);
  const [front, setFront] = useState("0");
  const [back, setBack] = useState("0");
  const [sf, setSf] = useSaved("m_sf", "50"), [sb, setSb] = useSaved("m_sb", "50"), [so, setSo] = useSaved("m_so", "100");
  const pz = usePrize();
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
  const stakes = pz.money ? { front: num(sf), back: num(sb), overall: num(so) } : { front: 0, back: 0, overall: 1 };
  const exists = ready && d.games.some((g) => g.type === "match" && [g.config.giver, g.config.receiver].sort().join() === [giver, receiver].sort().join());

  async function save() {
    const cfg: MatchConfig = { giver, receiver, strokes: n, split, front: split ? num(front) : nf, back: split ? num(back) : nb, stakes, ...pz.cfg };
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
      rows.push({ type: "match", config: { giver: g.id, receiver: r.id, strokes: k, split: false, front: f, back: bk, stakes, ...pz.cfg } });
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
        <div className="row between">
          <span><b>{d.nameOf(giver)}</b> gives <b>{d.nameOf(receiver)}</b> {split ? num(front) + num(back) : n} shot{(split ? num(front) + num(back) : n) === 1 ? "" : "s"}</span>
          <button className="ghost small" onClick={() => setSwap(!swap)}>Swap</button>
        </div>
      )}
      {pz.money ? (
        <div className="row gap wrap">
          <label className="small">Front {cur(d)} <input id="m_sf" className="w70" inputMode="decimal" value={sf} onChange={(e) => setSf(e.target.value)} /></label>
          <label className="small">Back {cur(d)} <input id="m_sb" className="w70" inputMode="decimal" value={sb} onChange={(e) => setSb(e.target.value)} /></label>
          <label className="small">Overall {cur(d)} <input id="m_so" className="w70" inputMode="decimal" value={so} onChange={(e) => setSo(e.target.value)} /></label>
        </div>
      ) : <span className="small muted">Whoever loses the overall match buys.</span>}
      {exists && <p className="notice">These two already have a match. Saving adds a second one.</p>}
      <button className="primary big" disabled={!ready} onClick={save}>Add match</button>
      <More summary={ready ? (split ? `${front} shots on the front, ${back} on the back` : `${n} shots placed by stroke index`) : "Strokes, and a match for every pair"}>
      {ready && (
        <>
          <div className="seg" role="group" aria-label="How strokes are placed">
            <button aria-pressed={!split} onClick={() => setSplit(false)}>By stroke index</button>
            <button aria-pressed={split} onClick={() => { setSplit(true); setFront(String(nf)); setBack(String(nb)); }}>Set front / back</button>
          </div>
          {split ? (
            <div className="row gap">
              <label className="small">Front <input id="m_f" className="w70" inputMode="numeric" value={front} onChange={(e) => setFront(cleanInt(e.target.value, false))} /></label>
              <label className="small">Back <input id="m_bk" className="w70" inputMode="numeric" value={back} onChange={(e) => setBack(cleanInt(e.target.value, false))} /></label>
            </div>
          ) : (
            <>
              <label className="small">Strokes over 18 <input id="m_n" className="w70" inputMode="numeric" value={strokes ?? String(auto)} onChange={(e) => setStrokes(cleanInt(e.target.value, false))} /></label>
              <span className="small muted">{nf} on the front, {nb} on the back. Pre-filled from the declared handicap gap; change it to what you agreed.</span>
            </>
          )}
        </>
      )}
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
      </More>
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

function SkinsForm({ d, done, buggies = false }: { d: RoundData; done: () => void; buggies?: boolean }) {
  const [sel, setSel] = useState<string[]>(() => defaultSel(d));
  const [buggy, setBuggy] = useState(buggies);
  const [teamOf, setTeamOf] = useState<Record<string, number>>({});
  // Birdie money: paid separately by default (its own Birdies game), unless the round already has one.
  const hasBirdies = d.games.some((g) => g.type === "bonus");
  const [sideBirdies, setSideBirdies] = useState(!hasBirdies);
  const [bBirdie, setBBirdie] = useSaved("s_bb", "10"), [bEagle, setBEagle] = useSaved("s_be", "50");
  const pz = usePrize();
  const [boost, setBoost] = useState(false);
  const [xBirdie, setXBirdie] = useState("2"), [xEagle, setXEagle] = useState("3");
  const [scope, setScope] = useState<"pot" | "hole">("pot");
  const [stake, setStake] = useSaved("s_stake", "10");
  const [net, setNet] = useSavedFlag("s_net", true);
  const [allow, setAllow] = useSaved("s_allow", "100");
  const [basisRaw, setBasis] = useSaved("s_basis", "low");
  const basis = basisRaw === "full" ? "full" : "low";
  const [carry, setCarry] = useSavedFlag("s_carry", true);
  const [own, setOwn] = useState(false);
  const [custom, setCustom] = useState<Record<string, string>>({});

  const chosen = d.players.filter((p) => sel.includes(p.id));
  const low = Math.min(...chosen.map((p) => p.handicap));
  // Buggies: two players each by default, in the order they're listed; tap to move someone.
  const nBuggies = Math.max(2, Math.ceil(chosen.length / 2));
  const buggyOf = (pid: string) => teamOf[pid] ?? Math.min(nBuggies - 1, Math.floor(chosen.findIndex((p) => p.id === pid) / 2));
  const teams = [...Array(nBuggies).keys()].map((k) => chosen.filter((p) => buggyOf(p.id) === k).map((p) => p.id)).filter((t) => t.length);
  const teamsOk = !buggy || teams.length >= 2;
  const boostOk = !boost || (num(xBirdie) >= 1 && num(xEagle) >= 1 && num(xBirdie) <= 10 && num(xEagle) <= 10);
  const base: SkinsConfig = {
    players: sel, stake: pz.money ? num(stake) : 1, net, allowance: num(allow), basis, carryover: carry, teams: buggy ? teams : null,
    boost: boost ? { birdie: num(xBirdie), eagle: num(xEagle), scope } : null, ...pz.cfg,
  };
  const birdiesOn = pz.money && sideBirdies && (num(bBirdie) > 0 || num(bEagle) > 0);
  const summary = [net ? (own ? "Net, strokes set by the group" : "Net") : "Gross", carry ? "ties carry over" : "no carryovers",
    birdiesOn ? `birdies ${money(d, num(bBirdie))}, eagles ${money(d, num(bEagle))}` : "", boost ? `birdie skin ×${xBirdie}` : "", !pz.money && !buggy ? (pz.rule === "last" ? "last place buys" : "everyone behind buys") : ""].filter(Boolean).join(" · ");
  const fromHcp = (pid: string) => skinsPlayerStrokes(base, d.lite.find((p) => p.id === pid)!, low);
  const strokesOf = (pid: string) => (own && custom[pid] != null && custom[pid].trim() !== "" && custom[pid] !== "-" ? num(custom[pid]) : fromHcp(pid));
  const bad = (pid: string) => own && !strokesOk(custom[pid]);

  function useOwn() {
    setOwn(true);
    setCustom(Object.fromEntries(chosen.map((p) => [p.id, String(fromHcp(p.id))])));
  }
  async function save() {
    const cfg: SkinsConfig = { ...base, custom: net && own ? Object.fromEntries(sel.map((pid) => [pid, strokesOf(pid)])) : null };
    const rows: { type: Kind; config: object }[] = [{ type: "skins", config: cfg }];
    if (birdiesOn) rows.push({ type: "bonus", config: { players: sel, birdie: num(bBirdie), eagle: num(bEagle) } satisfies BonusConfig });
    if (await insertGames(d, rows)) { if (rows.length > 1) d.toast("Added skins and birdies"); done(); }
  }
  return (
    <>
      <PlayerPicker d={d} sel={sel} setSel={setSel} />
      {buggy && (
        <div className="stack-s">
          <div className="tbl">
            {chosen.map((p) => (
              <div key={p.id} className="tr frow">
                <span className="ellipsis">{p.name}</span>
                <div className="seg" role="group" aria-label={`${p.name}'s buggy`}>
                  {[...Array(nBuggies).keys()].map((k) => (
                    <button key={k} aria-pressed={buggyOf(p.id) === k} onClick={() => setTeamOf({ ...Object.fromEntries(chosen.map((c) => [c.id, buggyOf(c.id)])), [p.id]: k })}>Buggy {k + 1}</button>
                  ))}
                </div>
              </div>
            ))}
          </div>
          <span className="small muted">Each buggy's best net score on the hole plays for the skin. Ties carry over if that's on.</span>
          {!teamsOk && <p className="err">Put players in at least two buggies.</p>}
        </div>
      )}
      {pz.money && <label className="bigstake">{buggy ? `${cur(d)} per skin, from each player in a losing buggy` : `${cur(d)} per skin, from each player`} <input id="s_stake" inputMode="decimal" value={stake} onChange={(e) => setStake(e.target.value)} /></label>}
      <button className="primary big" disabled={sel.length < 2 || !teamsOk || !boostOk || (net && chosen.some((p) => bad(p.id)))} onClick={save}>{buggy ? "Add buggy skins" : "Add skins"}</button>
      <More summary={summary}>
      <div className="seg" role="group" aria-label="Who plays for skins">
        <button aria-pressed={!buggy} onClick={() => setBuggy(false)}>Every player</button>
        <button aria-pressed={buggy} onClick={() => setBuggy(true)}>Buggy v buggy</button>
      </div>
      {!buggy && <WhoBuys />}
      <div className="seg" role="group" aria-label="Gross or net">
        <button aria-pressed={net} onClick={() => setNet(true)}>Net</button>
        <button aria-pressed={!net} onClick={() => setNet(false)}>Gross</button>
      </div>
      {net && (
        <>
          <div className="seg" role="group" aria-label="Where strokes come from">
            <button aria-pressed={!own} onClick={() => setOwn(false)}>From handicaps</button>
            <button aria-pressed={own} onClick={useOwn}>Set strokes ourselves</button>
          </div>
          {!own && <HcpOptions allow={allow} setAllow={setAllow} basis={basis} setBasis={setBasis} />}
          <div className="tbl">
            {chosen.map((p) => {
              const n = strokesOf(p.id);
              const [f, b] = splitByNine(n, d.course!.si);
              return (
                <div key={p.id} className="tr frow">
                  <span className="ellipsis">{p.name} <span className="small muted">hcp {p.handicap}</span></span>
                  {own ? (
                    <input id={`sc_${p.id}`} aria-label={`${p.name} strokes`} className={`w70 ${bad(p.id) ? "invalid" : ""}`} inputMode="numeric" value={custom[p.id] ?? ""} onChange={(e) => setCustom({ ...custom, [p.id]: cleanInt(e.target.value) })} />
                  ) : <span className="num">{n} shot{n === 1 ? "" : "s"}</span>}
                  <span className="small muted split">{bad(p.id) ? "−10 to 54" : n > 0 ? `${f} front · ${b} back` : "no shots"}</span>
                </div>
              );
            })}
          </div>
          <span className="small muted">Strokes over 18 holes, placed on the hardest holes by stroke index. A player gets a shot on every hole whose index is at or below their number.</span>
        </>
      )}
      <label className="check"><input id="s_carry" type="checkbox" checked={carry} onChange={(e) => setCarry(e.target.checked)} /> Ties carry over to the next hole</label>

      {pz.money && <label className="check"><input id="s_side" type="checkbox" checked={sideBirdies} onChange={(e) => setSideBirdies(e.target.checked)} /> Birdies &amp; eagles paid separately</label>}
      {pz.money && sideBirdies && (
        <div className="stack-s">
          <div className="row gap wrap">
            <label className="small">{cur(d)} per birdie <input id="s_bb" className="w70" inputMode="decimal" value={bBirdie} onChange={(e) => setBBirdie(e.target.value)} /></label>
            <label className="small">{cur(d)} per eagle <input id="s_be" className="w70" inputMode="decimal" value={bEagle} onChange={(e) => setBEagle(e.target.value)} /></label>
          </div>
          <span className="small muted">Real (gross) birdies only. Everyone else in the game pays whoever made it, whether or not the skin is won{buggy ? ", and it goes to that player, not the buggy" : ""}. Shows as its own Birdies game.{hasBirdies ? " This round already has a Birdies game, so leave this off unless it's a different group." : ""}</span>
        </div>
      )}

      <label className="check"><input id="s_boost" type="checkbox" checked={boost} onChange={(e) => setBoost(e.target.checked)} /> Birdie skin worth more</label>
      {boost && (
        <div className="stack-s">
          <div className="row gap wrap">
            <label className="small">Birdie × <input id="s_xb" className="w70" inputMode="decimal" value={xBirdie} onChange={(e) => setXBirdie(e.target.value)} /></label>
            <label className="small">Eagle × <input id="s_xe" className="w70" inputMode="decimal" value={xEagle} onChange={(e) => setXEagle(e.target.value)} /></label>
          </div>
          {carry && (
            <div className="seg" role="group" aria-label="What gets multiplied">
              <button aria-pressed={scope === "pot"} onClick={() => setScope("pot")}>Whole pot</button>
              <button aria-pressed={scope === "hole"} onClick={() => setScope("hole")}>This hole only</button>
            </div>
          )}
          <span className="small muted">
            Only when a real (gross) birdie or eagle wins the skin outright.{carry ? (scope === "pot" ? ` With 2 skins carried, a birdie win at ×${xBirdie || 2} is worth ${3 * (num(xBirdie) || 2)} skins.` : ` With 2 skins carried, a birdie win at ×${xBirdie || 2} is worth ${2 + (num(xBirdie) || 2)} skins.`) : ""}
          </span>
          {!boostOk && <p className="err">Multipliers go from 1 to 10.</p>}
        </div>
      )}
      </More>
    </>
  );
}

function VegasForm({ d, done }: { d: RoundData; done: () => void }) {
  const pool = (() => { const f = d.players.find((p) => p.id === d.meId)?.flight; const fp = d.players.filter((p) => f == null || p.flight === f); return fp.length >= 4 ? fp : d.players; })();
  const [slots, setSlots] = useState<string[]>(() => pool.slice(0, 4).map((p) => p.id).concat(["", "", "", ""]).slice(0, 4));
  const [stake, setStake] = useSaved("v_stake", "1");
  const pz = usePrize();
  const [net, setNet] = useSavedFlag("v_net", true);
  const [allow, setAllow] = useState("100");
  const [basis, setBasis] = useState<"full" | "low">("low");
  const [flip, setFlip] = useSavedFlag("v_flip", true);
  const [free, setFree] = useSavedFlag("v_free", false);
  const four = slots.filter(Boolean);
  const ready = four.length === 4 && new Set(four).size === 4;
  const hcp = (id: string) => d.players.find((p) => p.id === id)?.handicap ?? 0;
  const setSlot = (k: number, v: string) => setSlots(slots.map((x, j) => (j === k ? v : x)));
  function shuffle() {
    const ids = (four.length === 4 ? four : pool.slice(0, 4).map((p) => p.id)).slice();
    for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; }
    setSlots(ids);
  }
  function balance() {
    const ids = (four.length === 4 ? four : pool.slice(0, 4).map((p) => p.id)).slice().sort((a, b) => hcp(a) - hcp(b));
    setSlots([ids[0], ids[3], ids[1], ids[2]]);   // best + worst v the middle two
  }
  async function save() {
    const cfg: VegasConfig = { teamA: [slots[0], slots[1]], teamB: [slots[2], slots[3]], stake: pz.money ? num(stake) : 1, net, allowance: num(allow), basis, flip, ...pz.cfg,
      ...(free ? { mode: "free" as const, picks: Array(18).fill(null) } : {}) };
    if (await insertGames(d, [{ type: "vegas", config: cfg }])) done();
  }
  const opts = d.players.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.handicap})</option>);
  const pick = (k: number) => (
    <select id={`v_${k}`} className="grow" value={slots[k]} onChange={(e) => setSlot(k, e.target.value)} aria-label={free ? `Player ${k + 1}` : `Team ${k < 2 ? 1 : 2} player ${(k % 2) + 1}`}>
      <option value="">Player</option>{opts}
    </select>
  );
  return (
    <>
      <p className="small muted">Two v two. Each hole your two scores make a number, low score first: a 4 and a 5 is 45. The lower number wins the difference in points. A 10 or more goes first (4 and 10 is 104).</p>
      <span className="lbl">Pairs</span>
      <div className="seg" role="group" aria-label="Pairs">
        <button aria-pressed={!free} onClick={() => setFree(false)}>Same all round</button>
        <button aria-pressed={free} onClick={() => setFree(true)}>Free pick each hole</button>
      </div>
      {free ? (
        <>
          <span className="small muted">Pairs can change every hole, e.g. after the drives: left two, right two or the middle two. Whoever is scoring taps who is paired on each hole. Who calls it is up to you.</span>
          <span className="lbl">The four players</span>
          <div className="row gap">{pick(0)}{pick(1)}</div>
          <div className="row gap">{pick(2)}{pick(3)}</div>
        </>
      ) : (
        <>
          <span className="lbl">Team 1</span>
          <div className="row gap">{pick(0)}{pick(1)}</div>
          <span className="lbl">Team 2</span>
          <div className="row gap">{pick(2)}{pick(3)}</div>
          <div className="row gap wrap">
            <button className="ghost small" onClick={shuffle}>Shuffle teams</button>
            <button className="ghost small" onClick={balance}>Balance: best + worst v middle two</button>
          </div>
          <span className="small muted">Picked on the tee (drivers together, balls thrown left and right)? Just set the teams to match.</span>
        </>
      )}
      {four.length === 4 && !ready && <p className="err">Pick four different players.</p>}
      {pz.money && <label className="bigstake">{cur(d)} per point <input id="v_stake" inputMode="decimal" value={stake} onChange={(e) => setStake(e.target.value)} /></label>}
      {pz.money && <span className="small muted">Each player on the losing side pays one player on the winning side: 20 points at {money(d, 1)} a point is {money(d, 20)} each.</span>}
      <button className="primary big" disabled={!ready} onClick={save}>{free ? "Add Vegas (free pick)" : "Add Vegas"}</button>
      <More summary={`${net ? "Net" : "Gross"} · ${flip ? "birdie flips" : "no birdie flip"}`}>
      <div className="seg" role="group" aria-label="Gross or net">
        <button aria-pressed={net} onClick={() => setNet(true)}>Net</button>
        <button aria-pressed={!net} onClick={() => setNet(false)}>Gross</button>
      </div>
      {net && <HcpOptions allow={allow} setAllow={setAllow} basis={basis} setBasis={setBasis} />}
      <label className="check"><input id="v_flip" type="checkbox" checked={flip} onChange={(e) => setFlip(e.target.checked)} /> Birdie flips the other team's number (45 becomes 54)</label>
      </More>
    </>
  );
}

/** The players a group game is for: your flight, or everyone if there's one flight. */
function group(d: RoundData) {
  const f = d.players.find((p) => p.id === d.meId)?.flight;
  const fp = d.players.filter((p) => f == null || p.flight === f);
  const flights = new Set(d.players.map((p) => p.flight)).size;
  return flights > 1 ? fp : d.players;
}

/** Sixes (4 players) and 6-Point Split (3 players): the players are whoever is in the group. */
function GroupForm({ d, done, kind }: { d: RoundData; done: () => void; kind: "sixes" | "split" }) {
  const n = kind === "sixes" ? 4 : 3;
  const [order, setOrder] = useState<string[]>(() => group(d).slice(0, n).map((p) => p.id));
  const [stake, setStake] = useSaved(`${kind}_stake`, kind === "sixes" ? "10" : "1");
  const pz = usePrize();
  const [net, setNet] = useSavedFlag(`${kind}_net`, true);
  const [allow, setAllow] = useState("100");
  const [basis, setBasis] = useState<"full" | "low">("low");
  const ready = order.length === n && new Set(order).size === n;
  const nm = (id: string) => d.nameOf(id);
  function shuffle() {
    const ids = order.slice();
    for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; }
    setOrder(ids);
  }
  async function save() {
    const base = { stake: pz.money ? num(stake) : 1, net, allowance: num(allow), basis, ...pz.cfg };
    const cfg = kind === "sixes" ? ({ ...base, players: order as SixesConfig["players"] } as SixesConfig) : ({ ...base, players: order as SplitConfig["players"] } as SplitConfig);
    if (await insertGames(d, [{ type: kind, config: cfg }])) done();
  }
  const [a, b, c, e] = order;
  return (
    <>
      {kind === "sixes" ? (
        <>
          <p className="small muted">Four players, partners change every 6 holes so everyone partners everyone once. Each hole goes to the pair with the better ball. Each 6 holes is a match: the pair that wins more holes wins it.</p>
          {ready && (
            <div className="tbl">
              <div className="tr"><span className="b">Holes 1–6</span><span>{nm(a)} & {nm(b)} v {nm(c)} & {nm(e)}</span></div>
              <div className="tr"><span className="b">Holes 7–12</span><span>{nm(a)} & {nm(c)} v {nm(b)} & {nm(e)}</span></div>
              <div className="tr"><span className="b">Holes 13–18</span><span>{nm(a)} & {nm(e)} v {nm(b)} & {nm(c)}</span></div>
            </div>
          )}
          {d.round!.start_hole === 10 && <span className="small muted">You start on 10, so the first six are holes 10–15, and so on in the order you play.</span>}
        </>
      ) : (
        <>
          <p className="small muted">Three players share 6 points on every hole: best score 4, next 2, last 0. Ties split the points: two tied best get 3 each, two tied last get 1 each, all three tied get 2 each.</p>
          {ready && <div className="small b">{order.map(nm).join(", ")}</div>}
        </>
      )}
      {ready && kind === "sixes" && <button className="ghost small" onClick={shuffle}>Shuffle the order</button>}
      {!ready && <p className="err">{kind === "sixes" ? "Sixes needs exactly 4 players in the group." : "6-Point Split needs exactly 3 players in the group."}</p>}
      {pz.money && <label className="bigstake">{kind === "sixes" ? "$ per six holes" : "$ per point"} <input id={`${kind}_stake`} inputMode="decimal" value={stake} onChange={(ev) => setStake(ev.target.value)} /></label>}
      {pz.money && <span className="small muted">{kind === "sixes"
        ? `Each player on the losing pair pays one player on the winning pair: ${money(d, num(stake))} each per six holes. A halved six pays nothing.`
        : `At the end, each pair settles the difference in points: 10 points apart at ${money(d, num(stake))} is ${money(d, 10 * num(stake))}.`}</span>}
      <button className="primary big" disabled={!ready} onClick={save}>Add {kind === "sixes" ? "Sixes" : "6-Point Split"}</button>
      <More summary={net ? "Net" : "Gross"}>
        <div className="seg" role="group" aria-label="Gross or net">
          <button aria-pressed={net} onClick={() => setNet(true)}>Net</button>
          <button aria-pressed={!net} onClick={() => setNet(false)}>Gross</button>
        </div>
        {net && <HcpOptions allow={allow} setAllow={setAllow} basis={basis} setBasis={setBasis} />}
      </More>
    </>
  );
}

function SixesBody({ cfg, d }: { cfg: SixesConfig; d: RoundData }) {
  const legs = sixesResult(cfg, d.lite, d.course!, d.scores);
  const pair = (p: [string, string]) => `${d.nameOf(p[0])} & ${d.nameOf(p[1])}`;
  const resultClass = (l: (typeof legs)[number]) => {
    if (!l.played || !l.diff || !d.meId) return "";
    const side = l.pairs.findIndex(pair => pair.includes(d.meId!));
    return side < 0 ? "" : side === (l.diff > 0 ? 0 : 1) ? "pos" : "neg";
  };
  const status = (l: (typeof legs)[number]) => {
    if (!l.played) return "Not started";
    const a = Math.abs(l.diff), who = l.diff > 0 ? pair(l.pairs[0]) : pair(l.pairs[1]);
    if (l.done) return l.diff ? `${who} won${l.remaining ? ` ${a}&${l.remaining}` : ` ${a} up`}` : "Halved";
    return l.diff ? `${who} ${a} up thru ${l.played}` : `All square thru ${l.played}`;
  };
  return (
    <>
      <div className="small muted">{stakeTxt(cfg, `${money(d, cfg.stake)} each per six holes`)} · {cfg.net ? `net, ${cfg.allowance}%${cfg.basis === "low" ? " off the low man" : ""}` : "gross"} · best ball</div>
      <div className="tbl">
        {legs.map((l) => (
          <div key={l.leg} className="tr sixrow">
            <span className="b">Holes {l.holes[0] + 1}–{l.holes[5] + 1}</span>
            <span className="min0"><span className="ellipsis">{pair(l.pairs[0])} v {pair(l.pairs[1])}</span><span className={`small ${l.done ? "b" : ""} ${resultClass(l)}`}>{status(l)}</span></span>
          </div>
        ))}
      </div>
    </>
  );
}

function SplitBody({ cfg, d }: { cfg: SplitConfig; d: RoundData }) {
  const r = splitResult(cfg, d.lite, d.course!, d.scores);
  const rows = cfg.players.map((id) => ({ id, pts: r.totals[id] })).sort((x, y) => y.pts - x.pts);
  const total = sum(cfg.players.map((id) => r.totals[id]));
  const last = r.holes.filter((h) => h.points).slice(-1)[0];
  return (
    <>
      <div className="small muted">{stakeTxt(cfg, `${money(d, cfg.stake)} a point`)} · {cfg.net ? `net, ${cfg.allowance}%${cfg.basis === "low" ? " off the low man" : ""}` : "gross"} · 4-2-0</div>
      <div className="tbl">
        <div className="tr th srow"><span>Player</span><span className="num">Points</span>{!cfg.prize && <span className="num">Money</span>}</div>
        {rows.map((x) => {
          const m = (3 * x.pts - total) * cfg.stake;
          return (
            <div key={x.id} className="tr srow">
              <span>{d.nameOf(x.id)}</span><span className="num b">{x.pts}</span>
              {!cfg.prize && <span className={`num ${m > 0 ? "pos" : m < 0 ? "neg" : "muted"}`}>{m > 0 ? "+" : m < 0 ? "−" : ""}{money(d, Math.abs(m))}</span>}
            </div>
          );
        })}
      </div>
      <div className="small muted">Thru {r.played}.{last?.points ? ` Hole ${last.hole}: ${cfg.players.map((id, k) => `${d.nameOf(id)} ${last.points![k]}`).join(", ")}.` : ""}</div>
    </>
  );
}

function TargetForm({ d, done }: { d: RoundData; done: () => void }) {
  const par = d.course!.par;
  const pf = sum(par.slice(0, 9)), pb = sum(par.slice(9));
  const guess = (pid: string, n: 0 | 1) => { const h = d.players.find((p) => p.id === pid)?.handicap ?? 0; return String((n ? pb : pf) + Math.round(h / 2)); };
  const [a, setA] = useState(d.meId || "");
  const [b, setB] = useState("");
  const [t, setT] = useState<Record<string, { front: string; back: string }>>({});
  const [sf, setSf] = useSaved("t_sf", "10"), [sb, setSb] = useSaved("t_sb", "10"), [so, setSo] = useSaved("t_so", "20");
  const pz = usePrize();
  const tv = (pid: string, k: "front" | "back") => t[pid]?.[k] ?? guess(pid, k === "front" ? 0 : 1);
  const setTv = (pid: string, k: "front" | "back", v: string) => setT({ ...t, [pid]: { front: tv(pid, "front"), back: tv(pid, "back"), [k]: v } });
  const tOk = (pid: string) => (["front", "back"] as const).every((k) => { const v = Number(tv(pid, k)); return v >= 27 && v <= 99; });
  const ready = a && b && a !== b && tOk(a) && tOk(b);
  async function save() {
    const cfg: TargetConfig = {
      a, b,
      targets: Object.fromEntries([a, b].map((pid) => [pid, { front: num(tv(pid, "front")), back: num(tv(pid, "back")) }])),
      stakes: pz.money ? { front: num(sf), back: num(sb), overall: num(so) } : { front: 0, back: 0, overall: 1 }, ...pz.cfg,
    };
    if (await insertGames(d, [{ type: "target", config: cfg }])) done();
  }
  const opts = d.players.map((p) => <option key={p.id} value={p.id}>{p.name}</option>);
  return (
    <>
      <p className="small muted">Each player sets a gross target per nine. Whoever finishes further under their target (or less over it) wins the nine; same for the overall. Equal is a push.</p>
      <div className="row gap">
        <select id="t_a" className="grow" value={a} onChange={(e) => setA(e.target.value)} aria-label="Player one"><option value="">Player</option>{opts}</select>
        <span className="muted">v</span>
        <select id="t_b" className="grow" value={b} onChange={(e) => setB(e.target.value)} aria-label="Player two"><option value="">Player</option>{opts}</select>
      </div>
      {a && b && a !== b && (
        <div className="tbl">
          {[a, b].map((pid) => (
            <div key={pid} className="tr frow">
              <span className="ellipsis">{d.nameOf(pid)}</span>
              <label className="small row gap-s">Front <input id={`tf_${pid}`} className="w70" inputMode="numeric" value={tv(pid, "front")} onChange={(e) => setTv(pid, "front", cleanInt(e.target.value, false))} /></label>
              <label className="small row gap-s">Back <input id={`tb_${pid}`} className="w70" inputMode="numeric" value={tv(pid, "back")} onChange={(e) => setTv(pid, "back", cleanInt(e.target.value, false))} /></label>
            </div>
          ))}
        </div>
      )}
      {pz.money && <div className="row gap wrap">
        <label className="small">Front {cur(d)} <input id="t_sf" className="w70" inputMode="decimal" value={sf} onChange={(e) => setSf(e.target.value)} /></label>
        <label className="small">Back {cur(d)} <input id="t_sb" className="w70" inputMode="decimal" value={sb} onChange={(e) => setSb(e.target.value)} /></label>
        <label className="small">Overall {cur(d)} <input id="t_so" className="w70" inputMode="decimal" value={so} onChange={(e) => setSo(e.target.value)} /></label>
      </div>}
      {a && b && a !== b && !(tOk(a) && tOk(b)) && <p className="err">Targets are gross scores for nine holes, between 27 and 99.</p>}
      <button className="primary big" disabled={!ready} onClick={save}>Add target bet</button>
    </>
  );
}

function BonusForm({ d, done }: { d: RoundData; done: () => void }) {
  const [sel, setSel] = useState<string[]>(() => defaultSel(d));
  const [birdie, setBirdie] = useSaved("b_b", "10");
  const [eagle, setEagle] = useSaved("b_e", "50");
  const pz = usePrize();
  async function save() {
    const cfg: BonusConfig = pz.money ? { players: sel, birdie: num(birdie), eagle: num(eagle) } : { players: sel, birdie: 1, eagle: 2, ...pz.cfg };
    if (await insertGames(d, [{ type: "bonus", config: cfg }])) done();
  }
  return (
    <>
      <PlayerPicker d={d} sel={sel} setSel={setSel} />
      {pz.money ? (
        <div className="row gap wrap">
          <label className="small">{cur(d)} per birdie <input id="b_b" className="w70" inputMode="decimal" value={birdie} onChange={(e) => setBirdie(e.target.value)} /></label>
          <label className="small">{cur(d)} per eagle <input id="b_e" className="w70" inputMode="decimal" value={eagle} onChange={(e) => setEagle(e.target.value)} /></label>
        </div>
      ) : <span className="small muted">Most birdies wins; an eagle counts as two.</span>}
      <span className="small muted">Gross scores{pz.money ? ". Every other player in this game pays the amount to whoever makes it" : ""}. A hole-in-one or albatross counts as an eagle.</span>
      <button className="primary big" disabled={sel.length < 2} onClick={save}>Add birdies</button>
      {!pz.money && <More summary={pz.rule === "last" ? "Last place buys" : "Everyone behind the winner buys"}><WhoBuys /></More>}
    </>
  );
}

function HcpOptions({ allow, setAllow, basis, setBasis }: { allow: string; setAllow: (v: string) => void; basis: "full" | "low"; setBasis: (v: "full" | "low") => void }) {
  return (
    <div className="row gap wrap">
      <label className="small" title="Share of each handicap used. 80 means a 20 handicap plays off 16.">Handicap % <input id="h_allow" className="w70" inputMode="numeric" value={allow} onChange={(e) => setAllow(e.target.value)} /></label>
      <select id="h_basis" value={basis} onChange={(e) => setBasis(e.target.value as "full" | "low")} aria-label="Strokes basis">
        <option value="low">Off the lowest handicap</option>
        <option value="full">Full handicaps</option>
      </select>
    </div>
  );
}

function PotForm({ d, kind, done }: { d: RoundData; kind: "stableford" | "stroke"; done: () => void }) {
  const [sel, setSel] = useState<string[]>(() => defaultSel(d));
  const [stake, setStake] = useSaved("p_stake", "20");
  const pz = usePrize();
  const [allow, setAllow] = useState("100");
  const [basis, setBasis] = useState<"full" | "low">("full");
  async function save() {
    const cfg: PotConfig = { players: sel, stake: pz.money ? num(stake) : 1, allowance: num(allow), basis, ...pz.cfg };
    if (await insertGames(d, [{ type: kind, config: cfg }])) done();
  }
  return (
    <>
      <PlayerPicker d={d} sel={sel} setSel={setSel} />
      {pz.money && <label className="bigstake">Entry {cur(d)} each <input id="p_stake" inputMode="decimal" value={stake} onChange={(e) => setStake(e.target.value)} /></label>}
      <span className="small muted">{kind === "stableford" ? "Most points" : "Lowest net score"} {pz.money ? "takes the pot. Ties split it." : "wins."}</span>
      <button className="primary big" disabled={sel.length < 2} onClick={save}>Add {kind === "stableford" ? "Stableford" : "net medal"}</button>
      <More summary={`${allow}% handicap${basis === "low" ? " off the lowest" : ""}${pz.money ? "" : pz.rule === "last" ? " · last place buys" : " · everyone behind buys"}`}>
        <HcpOptions allow={allow} setAllow={setAllow} basis={basis} setBasis={setBasis} />
        <WhoBuys />
      </More>
    </>
  );
}
