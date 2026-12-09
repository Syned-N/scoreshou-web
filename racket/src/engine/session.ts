// Sessions: rotation schedules, standings and money. Pure functions.
import type { Side } from "./rally";

/* ------------------------------------------------------------ rotation */

export interface Pairing { court: number; a: string[]; b: string[] }
export interface RoundPlan { round: number; matches: Pairing[]; sitting: string[] }

/** Small seeded random so a schedule can be regenerated identically. */
function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
function shuffle<T>(a: T[], rnd: () => number): T[] {
  const x = a.slice();
  for (let i = x.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [x[i], x[j]] = [x[j], x[i]]; }
  return x;
}
const key = (x: string, y: string) => (x < y ? `${x}|${y}` : `${y}|${x}`);

export interface History { partners: Map<string, number>; opponents: Map<string, number>; sat: Map<string, number>; played: Map<string, number> }
export const emptyHistory = (): History => ({ partners: new Map(), opponents: new Map(), sat: new Map(), played: new Map() });

/** Build history from matches already in the session, so new rounds keep mixing people up. */
export function historyOf(matches: { a: string[]; b: string[] }[]): History {
  const h = emptyHistory();
  matches.forEach((m) => addMatch(h, m));
  return h;
}
function addMatch(h: History, m: { a: string[]; b: string[] }) {
  const inc = (map: Map<string, number>, k: string) => map.set(k, (map.get(k) || 0) + 1);
  if (m.a.length === 2) inc(h.partners, key(m.a[0], m.a[1]));
  if (m.b.length === 2) inc(h.partners, key(m.b[0], m.b[1]));
  m.a.forEach((x) => m.b.forEach((y) => inc(h.opponents, key(x, y))));
  [...m.a, ...m.b].forEach((x) => inc(h.played, x));
}

/**
 * Mixed-partner rotation ("social" round robin): every round, choose who sits out (fewest sit-outs first),
 * then the pairing that repeats the fewest partners and opponents.
 */
export function rotation(players: string[], courts: number, rounds: number, doubles: boolean, seed = 1, start: History = emptyHistory(), startRound = 1): RoundPlan[] {
  const rnd = rng(seed);
  const per = doubles ? 4 : 2;
  const h: History = { partners: new Map(start.partners), opponents: new Map(start.opponents), sat: new Map(start.sat), played: new Map(start.played) };
  const out: RoundPlan[] = [];
  const nCourts = Math.min(courts, Math.floor(players.length / per));
  if (nCourts < 1) return out;
  let lastSat = new Set<string>();
  for (let r = 0; r < rounds; r++) {
    const sitN = players.length - nCourts * per;
    // Sit out: fewest sit-outs, then most games played, then not sat last round, then random.
    const order = shuffle(players, rnd).sort((x, y) =>
      (h.sat.get(x) || 0) - (h.sat.get(y) || 0) || (h.played.get(y) || 0) - (h.played.get(x) || 0) || Number(lastSat.has(x)) - Number(lastSat.has(y)));
    const sitting = order.slice(0, sitN);
    const playing = players.filter((p) => !sitting.includes(p));
    let best: Pairing[] = [], bestCost = Infinity;
    for (let t = 0; t < 600; t++) {
      const s = shuffle(playing, rnd);
      const ms: Pairing[] = [];
      let cost = 0;
      for (let c = 0; c < nCourts; c++) {
        const g = s.slice(c * per, c * per + per);
        const a = doubles ? [g[0], g[1]] : [g[0]], b = doubles ? [g[2], g[3]] : [g[1]];
        if (doubles) cost += 10 * ((h.partners.get(key(a[0], a[1])) || 0) + (h.partners.get(key(b[0], b[1])) || 0));
        a.forEach((x) => b.forEach((y) => { cost += 3 * (h.opponents.get(key(x, y)) || 0); }));
        ms.push({ court: c + 1, a, b });
      }
      if (cost < bestCost) { best = ms; bestCost = cost; if (cost === 0) break; }
    }
    best.forEach((m) => addMatch(h, m));
    sitting.forEach((p) => h.sat.set(p, (h.sat.get(p) || 0) + 1));
    lastSat = new Set(sitting);
    out.push({ round: startRound + r, matches: best, sitting });
  }
  return out;
}

/** Fixed pairs (or singles players) all play each other once: circle method, spread over the courts. */
export function fixedRoundRobin(teams: string[][], courts: number): RoundPlan[] {
  const list: (string[] | null)[] = teams.slice();
  if (list.length % 2) list.push(null); // bye
  const n = list.length, games: { a: string[]; b: string[] }[][] = [];
  const arr = list.slice();
  for (let r = 0; r < n - 1; r++) {
    const round: { a: string[]; b: string[] }[] = [];
    for (let i = 0; i < n / 2; i++) {
      const x = arr[i], y = arr[n - 1 - i];
      if (x && y) round.push({ a: x, b: y });
    }
    games.push(round);
    arr.splice(1, 0, arr.pop()!); // rotate all but the first
  }
  // Split each round across the courts available.
  const out: RoundPlan[] = [];
  let no = 1;
  games.forEach((round) => {
    for (let i = 0; i < round.length; i += courts) {
      const chunk = round.slice(i, i + courts);
      const playing = new Set(chunk.flatMap((m) => [...m.a, ...m.b]));
      out.push({ round: no++, matches: chunk.map((m, k) => ({ court: k + 1, ...m })), sitting: teams.flat().filter((p) => !playing.has(p)) });
    }
  });
  return out;
}

/* ------------------------------------------------------------ standings */

export interface Finished { a: string[]; b: string[]; winner: Side; unitsA: number; unitsB: number; pointsA: number; pointsB: number; stake: number }
export interface Standing { id: string; played: number; won: number; lost: number; unitDiff: number; pointDiff: number }

export function standings(ids: string[], matches: Finished[]): Standing[] {
  const s = new Map(ids.map((id) => [id, { id, played: 0, won: 0, lost: 0, unitDiff: 0, pointDiff: 0 }]));
  matches.forEach((m) => {
    const side = (team: string[], me: Side) => team.forEach((id) => {
      const r = s.get(id); if (!r) return;
      r.played++;
      if (m.winner === me) r.won++; else r.lost++;
      r.unitDiff += me === "A" ? m.unitsA - m.unitsB : m.unitsB - m.unitsA;
      r.pointDiff += me === "A" ? m.pointsA - m.pointsB : m.pointsB - m.pointsA;
    });
    side(m.a, "A"); side(m.b, "B");
  });
  return [...s.values()].sort((x, y) =>
    y.won - x.won || (y.played ? y.won / y.played : 0) - (x.played ? x.won / x.played : 0) || y.unitDiff - x.unitDiff || y.pointDiff - x.pointDiff);
}

/* ------------------------------------------------------------ money */

export interface Flow { from: string; to: string; amount: number }

/** Each losing player pays the stake to one winning player (1 v 1 in singles; in doubles, first to first, second to second). */
export function matchFlows(m: Finished): Flow[] {
  if (!m.stake) return [];
  const [win, lose] = m.winner === "A" ? [m.a, m.b] : [m.b, m.a];
  return lose.map((p, k) => ({ from: p, to: win[k % win.length], amount: m.stake }));
}

export function netBalances(flows: Flow[], ids: string[]): Record<string, number> {
  const net: Record<string, number> = Object.fromEntries(ids.map((id) => [id, 0]));
  flows.forEach((f) => { if (f.from in net && f.to in net) { net[f.from] -= f.amount; net[f.to] += f.amount; } });
  for (const k in net) net[k] = Math.round(net[k] * 100) / 100;
  return net;
}

export interface Transfer { from: string; to: string; amount: number }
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
