import { describe, it, expect } from "vitest";
import { vegasResult, vegasFlows, vegasPairs, remapGame, gameLabel, netBalances, type VegasConfig, type Scores } from "./index";

const course = { par: Array(18).fill(4), si: [...Array(18)].map((_, i) => i + 1) };
const P = ["a", "b", "c", "d"].map((id) => ({ id, name: id.toUpperCase(), handicap: 0 }));
const blank = () => Array(18).fill(null) as (number | null)[];
const base: VegasConfig = { teamA: ["a", "b"], teamB: ["c", "d"], stake: 1, net: false, allowance: 100, basis: "full", flip: false };
const free = (picks: (string | null)[]): VegasConfig => ({ ...base, mode: "free", picks: [...picks, ...Array(18 - picks.length).fill(null)] });
// Hole 1: a 4, b 5, c 4, d 6.
const sc = (): Scores => { const s: Scores = { a: blank(), b: blank(), c: blank(), d: blank() }; s.a[0] = 4; s.b[0] = 5; s.c[0] = 4; s.d[0] = 6; s.a[1] = 4; s.b[1] = 5; s.c[1] = 4; s.d[1] = 6; return s; };

describe("Vegas free pick", () => {
  it("classic Vegas is unchanged: fixed pairs every hole", () => {
    const r = vegasResult(base, P, course, sc());
    expect(r.holes[0]).toMatchObject({ a: 45, b: 46, points: 1, pairA: ["a", "b"], pairB: ["c", "d"], done: true });
    expect(vegasPairs(base, 7)).toEqual({ A: ["a", "b"], B: ["c", "d"] });
  });
  it("each hole is scored from that hole's pairs", () => {
    // Hole 1: a+c (44) v b+d (56): a and c win 12. Hole 2: a+d (46) v b+c (45): b and c win 1.
    const r = vegasResult(free(["c", "d"]), P, course, sc());
    expect(r.holes[0]).toMatchObject({ a: 44, b: 56, points: 12, pairA: ["a", "c"], pairB: ["b", "d"] });
    expect(r.holes[1]).toMatchObject({ a: 46, b: 45, points: -1, pairA: ["a", "d"], pairB: ["b", "c"] });
    expect(r.byPlayer).toEqual({ a: 11, b: -11, c: 13, d: -13 });
  });
  it("a hole with scores but no pairs is not counted, and is flagged", () => {
    const r = vegasResult(free(["c"]), P, course, sc());
    expect(r.holes[1]).toMatchObject({ done: false, needsPick: true, points: 0 });
    expect(r.missing).toEqual([2]);
    expect(r.played).toBe(1);
    // An unplayed hole with no pick is not flagged.
    expect(r.holes[5].needsPick).toBe(false);
  });
  it("money: each loser pays one winner per hole, and it adds to zero", () => {
    const f = vegasFlows({ ...free(["c", "d"]), stake: 2 }, P, course, sc(), "V");
    const n = netBalances(f, ["a", "b", "c", "d"], false);
    expect(n).toEqual({ a: 22, b: -22, c: 26, d: -26 });
    expect(Object.values(n).reduce((x, y) => x + y, 0)).toBe(0);
  });
  it("ignores a pick that isn't one of the other three", () => {
    expect(vegasPairs(free(["a"]), 0)).toBeNull();
    expect(vegasPairs(free(["zz"]), 0)).toBeNull();
  });
  it("copying the game to a new round keeps the four and clears the picks", () => {
    const g = { id: "g", type: "vegas" as const, config: free(["c", "d"]) };
    const cfg = remapGame(g, new Set(["a", "b", "c", "d"]), { a: "n1", b: "n2", c: "n3", d: "n4" })!;
    expect(cfg.teamA).toEqual(["n1", "n2"]);
    expect(cfg.picks!.every((x) => x === null)).toBe(true);
    expect(gameLabel(g, (id) => id.toUpperCase())).toBe("Vegas free pick: A, B, C, D");
  });
});
