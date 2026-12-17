/**
 * What the Settle screen shows, worked out in one place so it can be tested:
 * each player's balance in the round's currency, their game-by-game breakdown, the transfers, and the headline.
 * Rules (see settle.test.ts):
 *   1. a player's breakdown lines add up exactly to their balance;
 *   2. all balances add up to zero;
 *   3. the headline's direction and the pay box agree with the signs.
 */
import { gameFlows, gameLabel, minimiseTransfers, type Course, type Flow, type GameRow, type PlayerLite, type Scores, type Transfer } from "./index";
import { digitsOf } from "./money";

/**
 * Rounds values to `digits` decimals so they add up exactly to `target` (largest remainder),
 * e.g. three players owed 1/3 each of VND 100,000 become 33,334 + 33,333 + 33,333.
 */
export function roundParts(values: number[], digits: number, target: number): number[] {
  const f = 10 ** digits;
  const raw = values.map((v) => v * f);
  const out = raw.map(Math.floor);
  let left = Math.round(target * f) - out.reduce((a, b) => a + b, 0);
  const order = raw.map((v, i) => [v - Math.floor(v), i] as [number, number]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let k = 0; left > 0 && order.length; k = (k + 1) % order.length, left--) out[order[k][1]]++;
  for (let k = order.length - 1; left < 0 && order.length; k = (k - 1 + order.length) % order.length, left++) out[order[k][1]]--;
  return out.map((v) => v / f);
}

export interface GameLine { id: string; game: GameRow; label: string; amount: number }
export interface SettleView {
  currency: string;
  /** Balance per player, in the currency's units. Adds up to zero. */
  balances: Record<string, number>;
  /** Per player, per money game, adding up to that player's balance. Games where they won or lost nothing are left out. */
  lines: Record<string, GameLine[]>;
  transfers: Transfer[];
  flows: Flow[];
}

export function settleView(games: GameRow[], players: PlayerLite[], course: Course, scores: Scores, nameOf: (id: string) => string,
  currency: string, decidedOnly: boolean): SettleView {
  const d = digitsOf(currency);
  const ids = players.map((p) => p.id);
  const money = games.filter((g) => !g.config.prize);
  const perGame = money.map((g) => {
    const fl = gameFlows(g, players, course, scores, nameOf).filter((f) => !decidedOnly || f.decided);
    const by: Record<string, number> = Object.fromEntries(ids.map((id) => [id, 0]));
    fl.forEach((f) => { if (f.from in by && f.to in by) { by[f.from] -= f.amount; by[f.to] += f.amount; } });
    return { g, fl, by };
  });
  const flows = perGame.flatMap((x) => x.fl);
  // Unrounded balances, then rounded so they add up to zero.
  const raw = ids.map((id) => perGame.reduce((a, x) => a + x.by[id], 0));
  const rounded = roundParts(raw, d, 0);
  const balances = Object.fromEntries(ids.map((id, i) => [id, rounded[i]]));
  const lines: Record<string, GameLine[]> = {};
  ids.forEach((id, i) => {
    const parts = roundParts(perGame.map((x) => x.by[id]), d, rounded[i]);
    lines[id] = perGame.map((x, k) => ({ id: x.g.id, game: x.g, label: gameLabel(x.g, nameOf), amount: parts[k] })).filter((l) => l.amount !== 0);
  });
  return { currency, balances, lines, transfers: minimiseTransfers(balances), flows };
}

/** Balances from transfers already saved (a finished round). */
export function balancesFromTransfers(ts: Transfer[], ids: string[]): Record<string, number> {
  const m: Record<string, number> = Object.fromEntries(ids.map((id) => [id, 0]));
  ts.forEach((t) => { if (t.from in m) m[t.from] -= t.amount; if (t.to in m) m[t.to] += t.amount; });
  for (const k in m) m[k] = Math.round(m[k] * 100) / 100;
  return m;
}

export type Headline =
  | { kind: "pay"; amount: number; to: string | null; text: string }
  | { kind: "receive"; amount: number; from: string | null; text: string }
  | { kind: "square"; amount: 0; text: string };

/**
 * The top line for one player. "You pay SGD 16" (to one person: "You pay Ben SGD 16"),
 * "Chris pays you SGD 16" when one person pays you, "You receive SGD 40" from several, "You're square".
 */
export function headline(me: string, transfers: Transfer[], nameOf: (id: string) => string, fmt: (v: number) => string): Headline {
  const out = transfers.filter((t) => t.from === me), inn = transfers.filter((t) => t.to === me);
  const paid = out.reduce((a, t) => a + t.amount, 0), got = inn.reduce((a, t) => a + t.amount, 0);
  const v = Math.round((got - paid) * 100) / 100;
  if (v < 0) {
    const to = out.length === 1 ? out[0].to : null;
    return { kind: "pay", amount: -v, to, text: to ? `You pay ${nameOf(to)} ${fmt(-v)}` : `You pay ${fmt(-v)}` };
  }
  if (v > 0) {
    const from = inn.length === 1 ? inn[0].from : null;
    return { kind: "receive", amount: v, from, text: from ? `${nameOf(from)} pays you ${fmt(v)}` : `You receive ${fmt(v)}` };
  }
  return { kind: "square", amount: 0, text: "You're square" };
}
