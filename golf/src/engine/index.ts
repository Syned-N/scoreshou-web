import { settleView } from "./settle";
// GolfShou game engine. Pure functions only: scores in, results and money flows out.
// Every game reads the same gross scores; strokes are applied per game.

export type Scores = Record<string, (number | null)[]>; // playerId -> 18 gross scores (null = not entered)
export interface Course { par: number[]; si: number[]; start?: 1 | 10 }

/** Hole indexes (0-17) in the order they're played: 1..18, or 10..18 then 1..9 for a back-nine start. */
export function playOrder(c: Course): number[] {
  const all = [...Array(18).keys()];
  return c.start === 10 ? [...all.slice(9), ...all.slice(0, 9)] : all;
}
export interface PlayerLite { id: string; name: string; handicap: number }

/** A money movement implied by a game result. `decided` = cannot change any more. */
export interface Flow { from: string; to: string; amount: number; decided: boolean; label: string }

const HOLES = 18;
export const r2 = (v: number) => Math.round(v * 100) / 100;
export const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);

export function gross(scores: Scores, pid: string, i: number): number | null {
  const v = scores[pid]?.[i];
  return typeof v === "number" ? v : null;
}

/* ------------------------------------------------------------ stroke allocation */

/** Strokes received on each hole for a handicap of n over 18 holes, by stroke index.
 *  Negative n (plus handicap) gives strokes back starting from SI 18. */
export function allocate(n: number, si: number[]): number[] {
  n = Math.round(n);
  const base = Math.trunc(n / HOLES);
  const rem = n - base * HOLES;
  return si.map((s) => base + (rem > 0 && s <= rem ? 1 : 0) - (rem < 0 && s > HOLES + rem ? 1 : 0));
}

/** Strokes on one nine only (nine = 0 front, 1 back), placed on that nine's hardest holes. */
export function allocateNine(n: number, si: number[], nine: 0 | 1): number[] {
  n = Math.max(0, Math.round(n));
  const start = nine * 9;
  const order = [...Array(9)].map((_, k) => start + k).sort((a, b) => si[a] - si[b]);
  const out = Array(HOLES).fill(0);
  order.forEach((hole, rank) => { out[hole] = Math.floor(n / 9) + (rank < n % 9 ? 1 : 0); });
  return out;
}

/** How a full-18 allocation splits between the nines. */
export function splitByNine(n: number, si: number[]): [number, number] {
  const a = allocate(Math.max(0, n), si);
  return [sum(a.slice(0, 9)), sum(a.slice(9))];
}

/** Playing handicap under an allowance, optionally relative to the lowest in the game. */
export function playingStrokes(hcp: number, allowance: number, basis: "full" | "low", lowest: number): number {
  const ph = Math.round((hcp * allowance) / 100);
  return basis === "low" ? ph - Math.round((lowest * allowance) / 100) : ph;
}

/**
 * A game can be played for something other than money (lunch, drinks, a sleeve of balls).
 * It is scored exactly the same but produces no money flows; prizeResult says who buys.
 */
export interface PrizeOpt { prize?: string | null; prizeRule?: "last" | "losers" }

/* ------------------------------------------------------------ match play */

export interface MatchConfig extends PrizeOpt {
  giver: string;     // better player, plays off scratch
  receiver: string;  // gets the strokes
  strokes: number;   // over 18 (used when split = false)
  split: boolean;    // true = front/back set separately
  front: number;
  back: number;
  stakes: { front: number; back: number; overall: number };
}

export function matchStrokes(cfg: MatchConfig, si: number[]): number[] {
  if (cfg.split) {
    const f = allocateNine(cfg.front, si, 0), b = allocateNine(cfg.back, si, 1);
    return f.map((v, i) => v + b[i]);
  }
  return allocate(Math.max(0, cfg.strokes), si);
}

export function matchTotalStrokes(cfg: MatchConfig): number {
  return cfg.split ? (cfg.front || 0) + (cfg.back || 0) : cfg.strokes || 0;
}

export type HoleOutcome = "W" | "L" | "H" | null; // from the giver's side

export interface Segment {
  key: "front" | "back" | "overall";
  label: string;
  diff: number;        // + giver up, - receiver up
  played: number;
  remaining: number;
  closed: boolean;     // lead larger than holes left
  done: boolean;
  stake: number;
}

export function matchHoles(cfg: MatchConfig, course: Course, scores: Scores): HoleOutcome[] {
  const shots = matchStrokes(cfg, course.si);
  return [...Array(HOLES)].map((_, i) => {
    const g = gross(scores, cfg.giver, i), r = gross(scores, cfg.receiver, i);
    if (g == null || r == null) return null;
    const net = r - shots[i];
    return g < net ? "W" : net < g ? "L" : "H";
  });
}

export function matchSegments(cfg: MatchConfig, course: Course, scores: Scores): Segment[] {
  const holes = matchHoles(cfg, course, scores);
  const order = playOrder(course);
  const seg = (key: Segment["key"], label: string, from: number, to: number, stake: number): Segment => {
    let diff = 0, played = 0;
    const len = to - from;
    // Holes in playing order; once a side is up by more than the holes left, the match is over and later holes don't count.
    for (const i of order) {
      if (i < from || i >= to) continue;
      const o = holes[i];
      if (!o) continue;
      played++;
      if (o === "W") diff++; else if (o === "L") diff--;
      if (Math.abs(diff) > len - played) break;
    }
    const remaining = len - played;
    const closed = Math.abs(diff) > remaining;
    return { key, label, diff, played, remaining, closed, done: closed || remaining === 0, stake: stake || 0 };
  };
  return [
    seg("front", "Front", 0, 9, cfg.stakes.front),
    seg("back", "Back", 9, 18, cfg.stakes.back),
    seg("overall", "Overall", 0, 18, cfg.stakes.overall),
  ];
}

/** Short status like "Wei 2 up", "AS thru 6", "Denys 3&2", "Halved". */
export function segmentText(s: Segment, giverName: string, receiverName: string): string {
  if (s.played === 0) return "Not started";
  const leader = s.diff > 0 ? giverName : receiverName;
  const a = Math.abs(s.diff);
  if (s.done) {
    if (!s.diff) return "Halved";
    return s.closed && s.remaining > 0 ? `${leader} ${a}&${s.remaining}` : `${leader} ${a} up`;
  }
  if (!s.diff) return `All square thru ${s.played}`;
  return `${leader} ${a} up${a === s.remaining ? ", dormie" : ""}`;
}

export function matchFlows(cfg: MatchConfig, course: Course, scores: Scores, label: string): Flow[] {
  return matchSegments(cfg, course, scores)
    .filter((s) => s.diff !== 0 && s.stake > 0)
    .map((s) => {
      const win = s.diff > 0 ? cfg.giver : cfg.receiver;
      const lose = win === cfg.giver ? cfg.receiver : cfg.giver;
      return { from: lose, to: win, amount: s.stake, decided: s.done, label: `${label} · ${s.label}` };
    });
}

/* ------------------------------------------------------------ skins */

export interface SkinsConfig extends PrizeOpt {
  players: string[];
  stake: number;          // each other player pays this per skin to the winner
  net: boolean;
  allowance: number;      // percent of handicap
  basis: "full" | "low";
  carryover: boolean;
  custom?: Record<string, number> | null; // strokes over 18 agreed by the group, per player (overrides handicaps)
  /** Buggy v buggy: each team's best net ball plays for the skin. null = every player for themselves. */
  teams?: string[][] | null;
  /** Optional: a skin won with a real (gross) birdie or eagle is worth more. pot = multiply carried skins too; hole = only this hole's skin. */
  boost?: { birdie: number; eagle: number; scope: "pot" | "hole" } | null;
}

/** winner = the winning player, or the first player of the winning team; team = its index in cfg.teams. */
export interface SkinHole { hole: number; status: "won" | "carry" | "dead" | "pending"; winner: string | null; team: number | null; value: number; boost?: "birdie" | "eagle" }

/** The sides competing for skins: teams when set (at least two non-empty), otherwise one side per player. */
export function skinsSides(cfg: SkinsConfig, ids: string[] = cfg.players): string[][] {
  const teams = (cfg.teams || []).map((t) => t.filter((id) => ids.includes(id))).filter((t) => t.length);
  return teams.length >= 2 ? teams : ids.map((id) => [id]);
}

export function skinsStrokes(cfg: SkinsConfig, players: PlayerLite[], si: number[]): Record<string, number[]> {
  const ps = cfg.players.map((id) => players.find((p) => p.id === id)).filter(Boolean) as PlayerLite[];
  const low = Math.min(...ps.map((p) => p.handicap));
  const out: Record<string, number[]> = {};
  ps.forEach((p) => {
    out[p.id] = cfg.net ? allocate(skinsPlayerStrokes(cfg, p, low), si) : Array(HOLES).fill(0);
  });
  return out;
}

/** Strokes over 18 one player gets in a skins game: the group's own number if set, else from handicaps. */
export function skinsPlayerStrokes(cfg: SkinsConfig, p: PlayerLite, low: number): number {
  const c = cfg.custom?.[p.id];
  return c != null ? Math.round(c) : playingStrokes(p.handicap, cfg.allowance, cfg.basis, low);
}

export function skinsResult(cfg: SkinsConfig, players: PlayerLite[], course: Course, scores: Scores) {
  const strokes = skinsStrokes(cfg, players, course.si);
  const ids = cfg.players.filter((id) => strokes[id]);
  const sides = skinsSides(cfg, ids);
  const teamMode = sides.some((t) => t.length > 1);
  const seq: SkinHole[] = []; // in playing order
  const won: Record<string, number> = Object.fromEntries(ids.map((id) => [id, 0]));
  let carry = 0, blocked = false;
  const holes = { push: (h: SkinHole) => seq.push(h) };
  for (const i of playOrder(course)) {
    const net = (id: string) => { const g = gross(scores, id, i); return g == null ? null : g - strokes[id][i]; };
    const nets = sides.map((t) => t.map(net));
    if (blocked || sides.length < 2 || nets.some((t) => t.some((n) => n == null))) {
      blocked = true;
      holes.push({ hole: i + 1, status: "pending", winner: null, team: null, value: carry + 1 });
      continue;
    }
    const sideBest = nets.map((t) => Math.min(...(t as number[])));
    const best = Math.min(...sideBest);
    const at = sides.map((_, k) => k).filter((k) => sideBest[k] === best);
    if (at.length === 1) {
      // A boost needs a real birdie or eagle from a player whose ball won the hole.
      const side = sides[at[0]];
      const toPar = Math.min(...side.filter((_, m) => nets[at[0]][m] === best).map((id) => (gross(scores, id, i) as number) - course.par[i]));
      const b = cfg.boost;
      const kind: SkinHole["boost"] = b && toPar <= -2 && b.eagle > 1 ? "eagle" : b && toPar === -1 && b.birdie > 1 ? "birdie" : b && toPar <= -2 && b.birdie > 1 ? "birdie" : undefined;
      const mult = kind ? (kind === "eagle" ? b!.eagle : b!.birdie) : 1;
      const value = !kind ? carry + 1 : b!.scope === "hole" ? carry + mult : (carry + 1) * mult;
      side.forEach((id) => { won[id] += value; });
      holes.push({ hole: i + 1, status: "won", winner: side[0], team: teamMode ? at[0] : null, value, ...(kind ? { boost: kind } : {}) });
      carry = 0;
    } else if (cfg.carryover) {
      carry++;
      holes.push({ hole: i + 1, status: "carry", winner: null, team: null, value: carry });
    } else {
      holes.push({ hole: i + 1, status: "dead", winner: null, team: null, value: 1 });
    }
  }
  const byHole = [...seq].sort((a, b) => a.hole - b.hole);
  return { holes: byHole, seq, won, strokes, unclaimed: blocked ? 0 : carry };
}

export function skinsFlows(cfg: SkinsConfig, players: PlayerLite[], course: Course, scores: Scores, label: string): Flow[] {
  const { holes } = skinsResult(cfg, players, course, scores);
  const sides = skinsSides(cfg);
  const flows: Flow[] = [];
  holes.forEach((h) => {
    if (h.status !== "won" || !h.winner || !cfg.stake) return;
    // Each player on a losing side pays the stake per skin, shared among the winning side's players.
    const winners = sides.find((t) => t.includes(h.winner!)) || [h.winner];
    sides.flat().filter((id) => !winners.includes(id)).forEach((id) => {
      winners.forEach((w) => flows.push({ from: id, to: w, amount: (cfg.stake * h.value) / winners.length, decided: true, label: `${label} · hole ${h.hole}` }));
    });
  });
  return flows;
}

/* ------------------------------------------------------------ Stableford and net medal (pot games) */

export interface PotConfig extends PrizeOpt {
  players: string[];
  stake: number;          // each player's entry; winners split the pot
  allowance: number;
  basis: "full" | "low";
}

export interface PotStanding { id: string; total: number; thru: number; strokes: number }

export function potStandings(kind: "stableford" | "stroke", cfg: PotConfig, players: PlayerLite[], course: Course, scores: Scores) {
  const ps = cfg.players.map((id) => players.find((p) => p.id === id)).filter(Boolean) as PlayerLite[];
  const low = Math.min(...ps.map((p) => p.handicap));
  const allPlayed = (i: number) => ps.every((p) => gross(scores, p.id, i) != null);
  const common = [...Array(HOLES).keys()].filter(allPlayed);
  const rows: PotStanding[] = ps.map((p) => {
    const ph = playingStrokes(p.handicap, cfg.allowance, cfg.basis, low);
    const shots = allocate(ph, course.si);
    let total = 0, thru = 0;
    for (let i = 0; i < HOLES; i++) {
      const g = gross(scores, p.id, i);
      if (g == null) continue;
      thru++;
      const net = g - shots[i];
      total += kind === "stableford" ? Math.max(0, 2 + course.par[i] - net) : net;
    }
    return { id: p.id, total, thru, strokes: ph };
  });
  // For live comparison use only holes everyone has played, so a player who is ahead on holes isn't penalised.
  const compare: Record<string, number> = {};
  ps.forEach((p) => {
    const ph = playingStrokes(p.handicap, cfg.allowance, cfg.basis, low);
    const shots = allocate(ph, course.si);
    compare[p.id] = sum(common.map((i) => {
      const net = (gross(scores, p.id, i) as number) - shots[i];
      return kind === "stableford" ? Math.max(0, 2 + course.par[i] - net) : net;
    }));
  });
  const complete = ps.length > 1 && common.length === HOLES;
  const better = (a: number, b: number) => (kind === "stableford" ? a > b : a < b);
  let leaders: string[] = [];
  if (common.length) {
    let best: number | null = null;
    ps.forEach((p) => {
      const v = compare[p.id];
      if (best == null || better(v, best)) { best = v; leaders = [p.id]; }
      else if (v === best) leaders.push(p.id);
    });
  }
  rows.sort((a, b) => (kind === "stableford" ? b.total - a.total : a.total - b.total));
  return { rows, leaders, complete, commonHoles: common.length };
}

export function potFlows(kind: "stableford" | "stroke", cfg: PotConfig, players: PlayerLite[], course: Course, scores: Scores, label: string): Flow[] {
  const { leaders, complete } = potStandings(kind, cfg, players, course, scores);
  if (!leaders.length || !cfg.stake || leaders.length === cfg.players.length) return [];
  const flows: Flow[] = [];
  cfg.players.filter((id) => !leaders.includes(id)).forEach((loser) => {
    leaders.forEach((w) => flows.push({ from: loser, to: w, amount: cfg.stake / leaders.length, decided: complete, label }));
  });
  return flows;
}

/* ------------------------------------------------------------ birdies and eagles */

export interface BonusConfig extends PrizeOpt {
  players: string[];
  birdie: number;  // each other player pays this per gross birdie
  eagle: number;   // per gross eagle or better (a hole-in-one on a par 3 counts as an eagle)
}

export interface BonusEvent { hole: number; pid: string; kind: "birdie" | "eagle"; amount: number }

export function bonusEvents(cfg: BonusConfig, course: Course, scores: Scores): BonusEvent[] {
  const out: BonusEvent[] = [];
  for (let i = 0; i < HOLES; i++) {
    cfg.players.forEach((pid) => {
      const g = gross(scores, pid, i);
      if (g == null) return;
      const toPar = g - course.par[i];
      if (toPar <= -2 && cfg.eagle) out.push({ hole: i + 1, pid, kind: "eagle", amount: cfg.eagle });
      else if (toPar === -1 && cfg.birdie) out.push({ hole: i + 1, pid, kind: "birdie", amount: cfg.birdie });
    });
  }
  return out;
}

export function bonusFlows(cfg: BonusConfig, course: Course, scores: Scores, label: string): Flow[] {
  const flows: Flow[] = [];
  bonusEvents(cfg, course, scores).forEach((e) => {
    cfg.players.forEach((id) => {
      if (id !== e.pid) flows.push({ from: id, to: e.pid, amount: e.amount, decided: true, label: `${label} · ${e.kind} on ${e.hole}` });
    });
  });
  return flows;
}

/* ------------------------------------------------------------ target scores (each player against their own target) */

export interface TargetConfig extends PrizeOpt {
  a: string;
  b: string;
  targets: Record<string, { front: number; back: number }>; // gross target per nine
  stakes: { front: number; back: number; overall: number };
}

export interface TargetSeg {
  key: "front" | "back" | "overall";
  label: string;
  stake: number;
  played: number;       // holes both have scored in this segment
  total: number;        // holes in the segment
  done: boolean;
  rel: Record<string, number>;  // gross minus target (pro rata while in progress); lower is better
  gross: Record<string, number>;
  target: Record<string, number>;
  leader: string | null;
}

/** Whoever finishes further under (or less over) their own target wins each nine and the overall. */
export function targetSegments(cfg: TargetConfig, scores: Scores): TargetSeg[] {
  const ids = [cfg.a, cfg.b];
  const seg = (key: TargetSeg["key"], label: string, nines: (0 | 1)[], stake: number): TargetSeg => {
    const rel: Record<string, number> = {}, grossT: Record<string, number> = {}, target: Record<string, number> = {};
    let played = 0;
    ids.forEach((id) => { rel[id] = 0; grossT[id] = 0; target[id] = 0; });
    nines.forEach((n) => {
      const holes = [...Array(9)].map((_, k) => n * 9 + k).filter((i) => ids.every((id) => gross(scores, id, i) != null));
      played += holes.length;
      ids.forEach((id) => {
        const t = cfg.targets[id]?.[n === 0 ? "front" : "back"] ?? 0;
        const g = sum(holes.map((i) => gross(scores, id, i) as number));
        grossT[id] += g;
        target[id] += t;
        rel[id] += g - (t * holes.length) / 9;
      });
    });
    ids.forEach((id) => { rel[id] = r2(rel[id]); });
    const total = nines.length * 9;
    const leader = played === 0 || rel[cfg.a] === rel[cfg.b] ? null : rel[cfg.a] < rel[cfg.b] ? cfg.a : cfg.b;
    return { key, label, stake: stake || 0, played, total, done: played === total, rel, gross: grossT, target, leader };
  };
  return [
    seg("front", "Front", [0], cfg.stakes.front),
    seg("back", "Back", [1], cfg.stakes.back),
    seg("overall", "Overall", [0, 1], cfg.stakes.overall),
  ];
}

export function targetFlows(cfg: TargetConfig, scores: Scores, label: string): Flow[] {
  return targetSegments(cfg, scores)
    .filter((s) => s.leader && s.stake > 0)
    .map((s) => ({ from: s.leader === cfg.a ? cfg.b : cfg.a, to: s.leader!, amount: s.stake, decided: s.done, label: `${label} · ${s.label}` }));
}

/* ------------------------------------------------------------ Vegas (two v two) */

export interface VegasConfig extends PrizeOpt {
  teamA: [string, string];
  teamB: [string, string];
  stake: number;          // $ per point; each player on the losing side pays one player on the winning side
  net: boolean;
  allowance: number;
  basis: "full" | "low";
  flip: boolean;          // a birdie flips the other team's number (high score first)
  custom?: Record<string, number> | null;
  /**
   * "free": pairs can change every hole (left two, right two or the middle two after the drives).
   * The four players are teamA + teamB; picks[i] is who teamA[0] is paired with on hole i+1 (null = not picked yet).
   * Missing or "fixed": teamA v teamB all round.
   */
  mode?: "fixed" | "free";
  picks?: (string | null)[];
}

/** pairA is the side points are counted for (in free pick, the side teamA[0] is on). */
export interface VegasHole {
  hole: number; a: number | null; b: number | null; points: number; flipped: "A" | "B" | null; done: boolean;
  pairA: [string, string] | null; pairB: [string, string] | null; needsPick: boolean;
}

export const vegasFour = (cfg: VegasConfig): string[] => [...cfg.teamA, ...cfg.teamB];

/** Who plays with whom on hole i (0-based); null when free pick and nobody has recorded the pairs yet. */
export function vegasPairs(cfg: VegasConfig, i: number): { A: [string, string]; B: [string, string] } | null {
  if (cfg.mode !== "free") return { A: cfg.teamA, B: cfg.teamB };
  const four = vegasFour(cfg), anchor = four[0], partner = cfg.picks?.[i];
  if (!partner || partner === anchor || !four.includes(partner)) return null;
  const rest = four.filter((id) => id !== anchor && id !== partner) as [string, string];
  return { A: [anchor, partner], B: rest };
}

/** The team number: low score first (4 and 5 = 45); a 10 or more goes first (4 and 10 = 104); flipped = high first. */
export function vegasNumber(x: number, y: number, flipped: boolean): number {
  const lo = Math.min(x, y), hi = Math.max(x, y);
  return Number(flipped || hi >= 10 ? `${hi}${lo}` : `${lo}${hi}`);
}

export function vegasStrokes(cfg: VegasConfig, players: PlayerLite[], si: number[]): Record<string, number[]> {
  const ids = [...cfg.teamA, ...cfg.teamB];
  const ps = ids.map((id) => players.find((p) => p.id === id)).filter(Boolean) as PlayerLite[];
  const low = Math.min(...ps.map((p) => p.handicap));
  const asSkins: SkinsConfig = { players: ids, stake: 0, net: cfg.net, allowance: cfg.allowance, basis: cfg.basis, carryover: false, custom: cfg.custom };
  return Object.fromEntries(ps.map((p) => [p.id, cfg.net ? allocate(skinsPlayerStrokes(asSkins, p, low), si) : Array(HOLES).fill(0)]));
}

/**
 * Hole by hole: points > 0 means pairA won that many points. byPlayer is each player's running points
 * (the same as the team total in fixed pairs; in free pick, what each player has won or lost with whoever they were paired with).
 */
export function vegasResult(cfg: VegasConfig, players: PlayerLite[], course: Course, scores: Scores) {
  const st = vegasStrokes(cfg, players, course.si);
  const holes: VegasHole[] = [];
  const byPlayer: Record<string, number> = Object.fromEntries(vegasFour(cfg).map((id) => [id, 0]));
  let total = 0, played = 0;
  for (let i = 0; i < HOLES; i++) {
    const net = (id: string) => { const g = gross(scores, id, i); return g == null || !st[id] ? null : g - st[id][i]; };
    const pr = vegasPairs(cfg, i);
    const scored = vegasFour(cfg).every((id) => net(id) != null);
    if (!pr) { holes.push({ hole: i + 1, a: null, b: null, points: 0, flipped: null, done: false, pairA: null, pairB: null, needsPick: scored }); continue; }
    const [a1, a2, b1, b2] = [...pr.A, ...pr.B].map(net);
    if (a1 == null || a2 == null || b1 == null || b2 == null) { holes.push({ hole: i + 1, a: null, b: null, points: 0, flipped: null, done: false, pairA: pr.A, pairB: pr.B, needsPick: false }); continue; }
    const par = course.par[i];
    const birdieA = Math.min(a1, a2) < par, birdieB = Math.min(b1, b2) < par;
    const flipA = cfg.flip && birdieB && !birdieA, flipB = cfg.flip && birdieA && !birdieB;
    const a = vegasNumber(a1, a2, flipA), b = vegasNumber(b1, b2, flipB);
    const points = b - a;
    total += points; played++;
    pr.A.forEach((id) => { byPlayer[id] += points; }); pr.B.forEach((id) => { byPlayer[id] -= points; });
    holes.push({ hole: i + 1, a, b, points, flipped: flipA ? "A" : flipB ? "B" : null, done: true, pairA: pr.A, pairB: pr.B, needsPick: false });
  }
  return { holes, total, played, strokes: st, byPlayer, missing: holes.filter((h) => h.needsPick).map((h) => h.hole) };
}

export function vegasFlows(cfg: VegasConfig, players: PlayerLite[], course: Course, scores: Scores, label: string): Flow[] {
  const flows: Flow[] = [];
  if (!cfg.stake) return flows;
  vegasResult(cfg, players, course, scores).holes.forEach((h) => {
    if (!h.done || !h.points || !h.pairA || !h.pairB) return;
    const [win, lose] = h.points > 0 ? [h.pairA, h.pairB] : [h.pairB, h.pairA];
    [0, 1].forEach((k) => flows.push({ from: lose[k], to: win[k], amount: Math.abs(h.points) * cfg.stake, decided: true, label: `${label} · hole ${h.hole}` }));
  });
  return flows;
}

/* ------------------------------------------------------------ shared: strokes for a small group */

interface GroupHcp { net: boolean; allowance: number; basis: "full" | "low"; custom?: Record<string, number> | null }

/** Shots per hole for each player in a group game, off the group's low handicap (or the group's own numbers). */
export function groupStrokes(ids: string[], cfg: GroupHcp, players: PlayerLite[], si: number[]): Record<string, number[]> {
  const ps = ids.map((id) => players.find((p) => p.id === id)).filter(Boolean) as PlayerLite[];
  const low = Math.min(...ps.map((p) => p.handicap));
  const asSkins: SkinsConfig = { players: ids, stake: 0, net: cfg.net, allowance: cfg.allowance, basis: cfg.basis, carryover: false, custom: cfg.custom };
  return Object.fromEntries(ps.map((p) => [p.id, cfg.net ? allocate(skinsPlayerStrokes(asSkins, p, low), si) : Array(HOLES).fill(0)]));
}

/* ------------------------------------------------------------ Sixes (partners rotate every six holes) */

export interface SixesConfig extends PrizeOpt {
  players: [string, string, string, string]; // A, B, C, D
  stake: number;           // per leg: each player on the losing pair pays one player on the winning pair
  net: boolean;
  allowance: number;
  basis: "full" | "low";
  custom?: Record<string, number> | null;
}

/** The three pairings: A+B v C+D, A+C v B+D, A+D v B+C. Everyone partners everyone once. */
export function sixesPairs(cfg: SixesConfig): [[string, string], [string, string]][] {
  const [a, b, c, d] = cfg.players;
  return [[[a, b], [c, d]], [[a, c], [b, d]], [[a, d], [b, c]]];
}

export interface SixesLeg {
  leg: number;              // 0, 1, 2
  holes: number[];          // hole indexes in play order
  pairs: [[string, string], [string, string]];
  outcomes: ("W" | "L" | "H" | null)[]; // from the first pair's side, per hole of this leg
  diff: number;             // + first pair up
  played: number;
  remaining: number;
  done: boolean;            // all six played, or a lead bigger than the holes left
}

export function sixesResult(cfg: SixesConfig, players: PlayerLite[], course: Course, scores: Scores): SixesLeg[] {
  const st = groupStrokes(cfg.players, cfg, players, course.si);
  const order = playOrder(course);
  const net = (id: string, i: number) => { const g = gross(scores, id, i); return g == null || !st[id] ? null : g - st[id][i]; };
  return sixesPairs(cfg).map((pairs, leg) => {
    const holes = order.slice(leg * 6, leg * 6 + 6);
    let diff = 0, played = 0, over = false;
    const outcomes = holes.map((i) => {
      const [x1, x2, y1, y2] = [...pairs[0], ...pairs[1]].map((id) => net(id, i));
      if (x1 == null || x2 == null || y1 == null || y2 == null) return null;
      const x = Math.min(x1, x2), y = Math.min(y1, y2);
      const o = x < y ? "W" : y < x ? "L" : "H";
      if (!over) { played++; if (o === "W") diff++; else if (o === "L") diff--; if (Math.abs(diff) > 6 - played) over = true; }
      return o;
    });
    const remaining = 6 - played;
    return { leg, holes, pairs, outcomes, diff, played, remaining, done: remaining === 0 || Math.abs(diff) > remaining };
  });
}

export function sixesFlows(cfg: SixesConfig, players: PlayerLite[], course: Course, scores: Scores, label: string): Flow[] {
  const flows: Flow[] = [];
  if (!cfg.stake) return flows;
  sixesResult(cfg, players, course, scores).forEach((l) => {
    if (!l.diff) return;
    const [win, lose] = l.diff > 0 ? [l.pairs[0], l.pairs[1]] : [l.pairs[1], l.pairs[0]];
    [0, 1].forEach((k) => flows.push({ from: lose[k], to: win[k], amount: cfg.stake, decided: l.done, label: `${label} · holes ${l.holes[0] + 1}–${l.holes[5] + 1}` }));
  });
  return flows;
}

/* ------------------------------------------------------------ 6-Point Split (three players) */

export interface SplitConfig extends PrizeOpt {
  players: [string, string, string];
  stake: number;           // $ per point of difference between each pair
  net: boolean;
  allowance: number;
  basis: "full" | "low";
  custom?: Record<string, number> | null;
}

/** 6 points a hole: 4-2-0. Ties share: 3-3-0, 4-1-1, 2-2-2. */
export function splitPoints(nets: [number, number, number]): [number, number, number] {
  const [a, b, c] = nets;
  const rank = (v: number) => nets.filter((x) => x < v).length;            // players strictly better
  const ties = (v: number) => nets.filter((x) => x === v).length;
  const pts = [4, 2, 0];
  return [a, b, c].map((v) => { const r = rank(v), t = ties(v); return sum(pts.slice(r, r + t)) / t; }) as [number, number, number];
}

export interface SplitHole { hole: number; points: [number, number, number] | null }

export function splitResult(cfg: SplitConfig, players: PlayerLite[], course: Course, scores: Scores) {
  const st = groupStrokes(cfg.players, cfg, players, course.si);
  const totals: Record<string, number> = Object.fromEntries(cfg.players.map((id) => [id, 0]));
  let played = 0;
  const holes: SplitHole[] = playOrder(course).map((i) => {
    const nets = cfg.players.map((id) => { const g = gross(scores, id, i); return g == null || !st[id] ? null : g - st[id][i]; });
    if (nets.some((v) => v == null)) return { hole: i + 1, points: null };
    const p = splitPoints(nets as [number, number, number]);
    cfg.players.forEach((id, k) => { totals[id] += p[k]; });
    played++;
    return { hole: i + 1, points: p };
  });
  return { holes, totals, played, strokes: st };
}

export function splitFlows(cfg: SplitConfig, players: PlayerLite[], course: Course, scores: Scores, label: string): Flow[] {
  const flows: Flow[] = [];
  if (!cfg.stake) return flows;
  const { totals } = splitResult(cfg, players, course, scores);
  const [a, b, c] = cfg.players;
  ([[a, b], [a, c], [b, c]] as [string, string][]).forEach(([x, y]) => {
    const d = totals[x] - totals[y];
    if (d) flows.push({ from: d > 0 ? y : x, to: d > 0 ? x : y, amount: r2(Math.abs(d) * cfg.stake), decided: true, label });
  });
  return flows;
}

/* ------------------------------------------------------------ settlement */

export function netBalances(flows: Flow[], ids: string[], decidedOnly: boolean): Record<string, number> {
  const net: Record<string, number> = Object.fromEntries(ids.map((id) => [id, 0]));
  flows.forEach((f) => {
    if (decidedOnly && !f.decided) return;
    if (!(f.from in net) || !(f.to in net)) return;
    net[f.from] -= f.amount;
    net[f.to] += f.amount;
  });
  for (const k in net) net[k] = r2(net[k]);
  return net;
}

export interface Transfer { from: string; to: string; amount: number }

/** Fewest practical transfers that clear every balance (largest debtor pays largest creditor). */
export function minimiseTransfers(net: Record<string, number>): Transfer[] {
  const cents = Object.entries(net).map(([id, v]) => [id, Math.round(v * 100)] as [string, number]);
  const cr = cents.filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  const dr = cents.filter(([, v]) => v < 0).map(([id, v]) => [id, -v] as [string, number]).sort((a, b) => b[1] - a[1]);
  const out: Transfer[] = [];
  let i = 0, j = 0;
  while (i < dr.length && j < cr.length) {
    const x = Math.min(dr[i][1], cr[j][1]);
    if (x > 0) out.push({ from: dr[i][0], to: cr[j][0], amount: x / 100 });
    dr[i][1] -= x; cr[j][1] -= x;
    if (dr[i][1] === 0) i++;
    if (cr[j][1] === 0) j++;
  }
  return out;
}

/* ------------------------------------------------------------ game dispatch */

export type GameRow =
  | { id: string; type: "match"; config: MatchConfig }
  | { id: string; type: "skins"; config: SkinsConfig }
  | { id: string; type: "stableford"; config: PotConfig }
  | { id: string; type: "stroke"; config: PotConfig }
  | { id: string; type: "bonus"; config: BonusConfig }
  | { id: string; type: "target"; config: TargetConfig }
  | { id: string; type: "vegas"; config: VegasConfig }
  | { id: string; type: "sixes"; config: SixesConfig }
  | { id: string; type: "split"; config: SplitConfig };

export function gameLabel(g: GameRow, nameOf: (id: string) => string): string {
  switch (g.type) {
    case "match": return `${nameOf(g.config.giver)} v ${nameOf(g.config.receiver)}`;
    case "skins": return g.config.teams && g.config.teams.length >= 2 ? `Buggy skins (${g.config.teams.map((t) => t.map(nameOf).join(" & ")).join(" v ")})` : `Skins (${g.config.players.length})`;
    case "stableford": return `Stableford (${g.config.players.length})`;
    case "stroke": return `Net medal (${g.config.players.length})`;
    case "bonus": return `Birdies (${g.config.players.length})`;
    case "target": return `${nameOf(g.config.a)} v ${nameOf(g.config.b)} targets`;
    case "vegas": return g.config.mode === "free"
      ? `Vegas free pick: ${vegasFour(g.config).map(nameOf).join(", ")}`
      : `Vegas ${nameOf(g.config.teamA[0])} & ${nameOf(g.config.teamA[1])} v ${nameOf(g.config.teamB[0])} & ${nameOf(g.config.teamB[1])}`;
    case "sixes": return `Sixes (${g.config.players.map(nameOf).join(", ")})`;
    case "split": return `6-Point Split (${g.config.players.map(nameOf).join(", ")})`;
  }
}

/** Money flows for settlement. Games played for a prize produce none. */
export function gameFlows(g: GameRow, players: PlayerLite[], course: Course, scores: Scores, nameOf: (id: string) => string): Flow[] {
  return g.config.prize ? [] : rawFlows(g, players, course, scores, nameOf);
}

export interface PrizeResult { prize: string; started: boolean; open: boolean; buyers: string[]; winners: string[] }

/** Who buys in a game played for a prize: the last-placed player(s), or everyone who finished behind. */
export function prizeResult(g: GameRow, players: PlayerLite[], course: Course, scores: Scores, nameOf: (id: string) => string): PrizeResult | null {
  if (!g.config.prize) return null;
  const flows = rawFlows(g, players, course, scores, nameOf);
  const ids = gamePlayers(g);
  const net = netBalances(flows, ids, false);
  const vals = ids.map((id) => net[id] || 0);
  const hi = Math.max(0, ...vals), lo = Math.min(0, ...vals);
  const open = ids.some((id) => (scores[id] || []).some((v) => v == null)) || flows.some((f) => !f.decided);
  return {
    prize: g.config.prize, started: flows.length > 0, open,
    winners: hi > 0 ? ids.filter((id) => net[id] === hi) : [],
    buyers: lo < 0 ? ids.filter((id) => (g.config.prizeRule === "losers" ? net[id] < 0 : net[id] === lo)) : [],
  };
}

function rawFlows(g: GameRow, players: PlayerLite[], course: Course, scores: Scores, nameOf: (id: string) => string): Flow[] {
  const label = gameLabel(g, nameOf);
  switch (g.type) {
    case "match": return matchFlows(g.config, course, scores, label);
    case "skins": return skinsFlows(g.config, players, course, scores, label);
    case "stableford": return potFlows("stableford", g.config, players, course, scores, label);
    case "stroke": return potFlows("stroke", g.config, players, course, scores, label);
    case "bonus": return bonusFlows(g.config, course, scores, label);
    case "target": return targetFlows(g.config, scores, label);
    case "vegas": return vegasFlows(g.config, players, course, scores, label);
    case "sixes": return sixesFlows(g.config, players, course, scores, label);
    case "split": return splitFlows(g.config, players, course, scores, label);
  }
}

/* ------------------------------------------------------------ finishing a round */

export interface Settlement { net: Record<string, number>; transfers: Transfer[]; prizes: { prize: string; buyers: string[]; winners: string[] }[] }

/**
 * Everything that is locked in when a round finishes: each player's net, the transfers that clear it, and who buys each prize.
 * The phone and the server both call this, so the server can check the phone's numbers against the saved scores.
 */
export function settleRound(games: GameRow[], players: PlayerLite[], course: Course, scores: Scores, nameOf: (id: string) => string = (id) => id, currency = "SGD"): Settlement {
  // Balances in the round's currency units (whole dong for VND), rounded so they still add up to zero.
  const net = settleView(games, players, course, scores, nameOf, currency, false).balances;
  const prizes = games.flatMap((g) => {
    const r = prizeResult(g, players, course, scores, nameOf);
    return r && r.started ? [{ prize: r.prize, buyers: r.buyers, winners: r.winners }] : [];
  });
  return { net, transfers: minimiseTransfers(net), prizes };
}
export { settleView } from "./settle";

/** Players whose net differs between two sets of transfers by a cent or more. */
export function netMismatch(a: Transfer[], b: Transfer[], ids: string[]): string[] {
  const cents = (ts: Transfer[]) => {
    const m: Record<string, number> = Object.fromEntries(ids.map((id) => [id, 0]));
    ts.forEach((t) => { const c = Math.round(Number(t.amount) * 100); if (t.from in m) m[t.from] -= c; if (t.to in m) m[t.to] += c; });
    return m;
  };
  const x = cents(a), y = cents(b);
  return ids.filter((id) => x[id] !== y[id]);
}

/** Shots each player receives on each hole in one game (players with none are left out). */
export function gameShots(g: GameRow, players: PlayerLite[], course: Course): Record<string, number[]> {
  switch (g.type) {
    case "match": return { [g.config.receiver]: matchStrokes(g.config, course.si) };
    case "skins": return g.config.net ? skinsStrokes(g.config, players, course.si) : {};
    case "vegas": return g.config.net ? vegasStrokes(g.config, players, course.si) : {};
    case "sixes":
    case "split": return g.config.net ? groupStrokes(g.config.players, g.config, players, course.si) : {};
    case "stableford":
    case "stroke": {
      const cfg = g.config;
      const ps = cfg.players.map((id) => players.find((p) => p.id === id)).filter(Boolean) as PlayerLite[];
      const low = Math.min(...ps.map((p) => p.handicap));
      return Object.fromEntries(ps.map((p) => [p.id, allocate(playingStrokes(p.handicap, cfg.allowance, cfg.basis, low), course.si)]));
    }
    default: return {};
  }
}

/** Every player a game involves. */
export function gamePlayers(g: GameRow): string[] {
  if (g.type === "match") return [g.config.giver, g.config.receiver];
  if (g.type === "target") return [g.config.a, g.config.b];
  if (g.type === "vegas") return [...g.config.teamA, ...g.config.teamB];
  return g.config.players;
}

/**
 * Copies a game's settings from an earlier round onto this round's players.
 * `map` goes from the old round's player ids to this round's; returns null if someone in the game isn't here.
 */
export function remapGame<T extends GameRow>(g: T, oldIds: Set<string>, map: Record<string, string>): T["config"] | null {
  let missing = false;
  const id = (v: string) => { if (!oldIds.has(v)) return v; if (!map[v]) missing = true; return map[v] ?? v; };
  const walk = (v: unknown): unknown => {
    if (typeof v === "string") return id(v);
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v as object).map(([k, x]) => [id(k), walk(x)]));
    return v;
  };
  const cfg = walk(g.config) as T["config"];
  // Each hole's Vegas pairs belong to that day's round; a new round picks again.
  if (g.type === "vegas" && (cfg as VegasConfig).mode === "free") (cfg as VegasConfig).picks = Array(HOLES).fill(null);
  return missing ? null : cfg;
}
