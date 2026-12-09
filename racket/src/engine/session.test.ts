import { describe, it, expect } from "vitest";
import { rotation, fixedRoundRobin, standings, matchFlows, netBalances, minimiseTransfers, historyOf } from "./session";

const P = (n: number) => [...Array(n)].map((_, i) => `p${i + 1}`);

describe("mixed-partner rotation", () => {
  it("8 players, 2 courts, 7 rounds: nobody partners the same person twice", () => {
    const plan = rotation(P(8), 2, 7, true, 7);
    const seen = new Map<string, number>();
    plan.forEach((r) => {
      expect(r.matches).toHaveLength(2);
      expect(r.sitting).toHaveLength(0);
      const all = r.matches.flatMap((m) => [...m.a, ...m.b]);
      expect(new Set(all).size).toBe(8);
      r.matches.forEach((m) => [m.a, m.b].forEach(([x, y]) => { const k = [x, y].sort().join(); seen.set(k, (seen.get(k) || 0) + 1); }));
    });
    expect(Math.max(...seen.values())).toBe(1);
  });
  it("sit-outs are shared fairly", () => {
    const plan = rotation(P(6), 1, 6, true, 3);
    const sat = new Map<string, number>();
    plan.forEach((r) => { expect(r.sitting).toHaveLength(2); r.sitting.forEach((p) => sat.set(p, (sat.get(p) || 0) + 1)); });
    expect([...sat.values()].every((v) => v === 2)).toBe(true);
    expect(sat.size).toBe(6);
  });
  it("continues from earlier matches without repeating partners", () => {
    const first = rotation(P(8), 2, 3, true, 1);
    const hist = historyOf(first.flatMap((r) => r.matches));
    const more = rotation(P(8), 2, 3, true, 2, hist, 4);
    expect(more[0].round).toBe(4);
    const pairs = [...first, ...more].flatMap((r) => r.matches.flatMap((m) => [m.a, m.b].map((t) => t.slice().sort().join())));
    expect(new Set(pairs).size).toBe(pairs.length);
  });
  it("singles", () => {
    const plan = rotation(P(5), 2, 5, false, 1);
    plan.forEach((r) => { expect(r.matches.every((m) => m.a.length === 1 && m.b.length === 1)).toBe(true); expect(r.sitting).toHaveLength(1); });
  });
});

describe("fixed pairs round robin", () => {
  it("every team plays every other team once", () => {
    const teams = [["a", "b"], ["c", "d"], ["e", "f"], ["g", "h"], ["i", "j"]];
    const plan = fixedRoundRobin(teams, 2);
    const met = plan.flatMap((r) => r.matches.map((m) => [m.a.join(), m.b.join()].sort().join(" v ")));
    expect(met).toHaveLength(10);
    expect(new Set(met).size).toBe(10);
    plan.forEach((r) => expect(r.matches.length).toBeLessThanOrEqual(2));
  });
});

describe("standings and money", () => {
  const ms = [
    { a: ["p1", "p2"], b: ["p3", "p4"], winner: "A" as const, unitsA: 1, unitsB: 0, pointsA: 11, pointsB: 6, stake: 5 },
    { a: ["p1", "p3"], b: ["p2", "p4"], winner: "B" as const, unitsA: 0, unitsB: 1, pointsA: 9, pointsB: 11, stake: 5 },
  ];
  it("ranks by wins then differences", () => {
    const s = standings(P(4), ms);
    expect(s.map((x) => x.id)).toEqual(["p2", "p1", "p4", "p3"]);   // p1 and p4 1-1; p1 better on games? equal, then points: p1 +3, p4 -3
    expect(s[0]).toMatchObject({ won: 2, lost: 0, pointDiff: 7 });
  });
  it("each loser pays one winner; transfers settle it", () => {
    const flows = ms.flatMap(matchFlows);
    const net = netBalances(flows, P(4));
    expect(net).toEqual({ p1: 0, p2: 10, p3: -10, p4: 0 });   // p3 lost both, p4 won one lost one
    const t = minimiseTransfers(net);
    expect(t).toEqual([{ from: "p3", to: "p2", amount: 10 }]);
    expect(t.reduce((s, x) => s + x.amount, 0)).toBe(10);
  });
});
