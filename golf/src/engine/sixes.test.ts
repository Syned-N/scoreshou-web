import { describe, it, expect } from "vitest";
import { sixesResult, sixesFlows, sixesPairs, splitPoints, splitResult, splitFlows, settleRound, netBalances, type SixesConfig, type SplitConfig, type Scores, type GameRow } from "./index";

const course = { par: Array(18).fill(4), si: [...Array(18)].map((_, i) => i + 1) };
const P = ["a", "b", "c", "d"].map((id) => ({ id, name: id.toUpperCase(), handicap: 0 }));
const row = (v: number) => Array(18).fill(v) as (number | null)[];
const six = (over: Partial<SixesConfig> = {}): SixesConfig => ({ players: ["a", "b", "c", "d"], stake: 10, net: false, allowance: 100, basis: "low", ...over });

describe("Sixes (Partners)", () => {
  it("rotates partners so everyone partners everyone once", () => {
    const pairs = sixesPairs(six()).map(([x, y]) => [x.join(""), y.join("")]);
    expect(pairs).toEqual([["ab", "cd"], ["ac", "bd"], ["ad", "bc"]]);
  });
  it("best ball wins the hole; a leg is a six-hole match; each loser pays one winner", () => {
    // A birdies every hole: A's pair wins every leg 6-0 (closed out after 4 holes)
    const s: Scores = { a: row(3), b: row(4), c: row(4), d: row(4) };
    const legs = sixesResult(six(), P, course, s);
    expect(legs.map((l) => l.diff)).toEqual([4, 4, 4]);
    expect(legs.every((l) => l.done)).toBe(true);
    const net = netBalances(sixesFlows(six(), P, course, s, "Sixes"), ["a", "b", "c", "d"], false);
    // A wins 3 legs (+30); B wins leg 1, loses legs 2, 3 (-10); same for C and D
    expect(net).toEqual({ a: 30, b: -10, c: -10, d: -10 });
  });
  it("a halved leg pays nothing, and the money always adds to zero", () => {
    const s: Scores = { a: row(4), b: row(4), c: row(4), d: row(4) };
    expect(sixesFlows(six(), P, course, s, "x")).toEqual([]);
    const s2: Scores = { a: row(4), b: row(5), c: row(3), d: row(6) };
    const n = netBalances(sixesFlows(six(), P, course, s2, "x"), ["a", "b", "c", "d"], false);
    expect(Object.values(n).reduce((x, y) => x + y, 0)).toBe(0);
  });
  it("legs follow play order when starting on 10", () => {
    const legs = sixesResult(six(), P, { ...course, start: 10 }, { a: row(4), b: row(4), c: row(4), d: row(4) });
    expect(legs[0].holes.map((h) => h + 1)).toEqual([10, 11, 12, 13, 14, 15]);
    expect(legs[2].holes.map((h) => h + 1)).toEqual([4, 5, 6, 7, 8, 9]);
  });
  it("an unfinished leg is open, paid on standings", () => {
    const s: Scores = { a: [3, 3, null, ...Array(15).fill(null)], b: row(4), c: row(4), d: row(4) };
    const f = sixesFlows(six(), P, course, s, "x");
    expect(f.length).toBe(2);
    expect(f.every((x) => !x.decided)).toBe(true);
  });
  it("uses net scores off the low handicap when net", () => {
    const hp = P.map((p) => ({ ...p, handicap: p.id === "d" ? 18 : 0 }));
    const s: Scores = { a: row(4), b: row(4), c: row(5), d: row(5) }; // D gets a shot a hole: C+D best ball net 4 = halved
    expect(sixesResult(six({ net: true }), hp, course, s).map((l) => l.diff)).toEqual([0, 0, 0]);
  });
});

describe("6-Point Split", () => {
  it("shares 6 points a hole: 4-2-0, ties split", () => {
    expect(splitPoints([3, 4, 5])).toEqual([4, 2, 0]);
    expect(splitPoints([4, 4, 5])).toEqual([3, 3, 0]);
    expect(splitPoints([3, 5, 5])).toEqual([4, 1, 1]);
    expect(splitPoints([4, 4, 4])).toEqual([2, 2, 2]);
    expect(splitPoints([6, 4, 5])).toEqual([0, 4, 2]);
  });
  const cfg: SplitConfig = { players: ["a", "b", "c"], stake: 1, net: false, allowance: 100, basis: "low" };
  it("pays the points difference between each pair", () => {
    const s: Scores = { a: row(3), b: row(4), c: row(5) };
    const r = splitResult(cfg, P, course, s);
    expect(r.totals).toEqual({ a: 72, b: 36, c: 0 });
    expect(r.played).toBe(18);
    const n = netBalances(splitFlows(cfg, P, course, s, "x"), ["a", "b", "c"], false);
    expect(n).toEqual({ a: 108, b: 0, c: -108 }); // (3×72 − 108) × $1
  });
  it("only counts holes all three have finished, and settles through the round", () => {
    const s: Scores = { a: [3, 4, ...Array(16).fill(null)], b: [4, 4, ...Array(16).fill(null)], c: [5, null, ...Array(16).fill(null)] };
    expect(splitResult(cfg, P, course, s).totals).toEqual({ a: 4, b: 2, c: 0 });
    const g: GameRow[] = [{ id: "1", type: "split", config: cfg }];
    const st = settleRound(g, P.slice(0, 3), course, s);
    expect(st.net).toEqual({ a: 6, b: 0, c: -6 });
  });
});
