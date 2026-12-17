import { describe, it, expect } from "vitest";
import {
  allocate, allocateNine, splitByNine, matchSegments, segmentText, matchFlows,
  skinsResult, skinsFlows, potStandings, potFlows, netBalances, minimiseTransfers, sum,
  type MatchConfig, type Scores, type Flow,
} from "./index";
import { crc16, payNowPayload, parsePayNow } from "./paynow";

// Vinpearl Nha Trang
const course = {
  par: [4, 4, 3, 4, 5, 5, 4, 3, 4, 3, 5, 4, 3, 4, 4, 3, 5, 4],
  si: [11, 17, 15, 1, 7, 3, 5, 9, 13, 18, 10, 14, 16, 6, 2, 12, 8, 4],
};
const fill = (v: number, n = 18) => Array(18).fill(null).map((_, i) => (i < n ? v : null));

describe("stroke allocation", () => {
  it("puts n strokes on SI 1..n", () => {
    const a = allocate(6, course.si);
    expect(sum(a)).toBe(6);
    course.si.forEach((s, i) => expect(a[i]).toBe(s <= 6 ? 1 : 0));
  });
  it("handles more than 18", () => {
    const a = allocate(20, course.si);
    expect(sum(a)).toBe(20);
    expect(a[course.si.indexOf(1)]).toBe(2);
    expect(a[course.si.indexOf(2)]).toBe(2);
    expect(a[course.si.indexOf(3)]).toBe(1);
  });
  it("gives strokes back for plus handicaps from SI 18", () => {
    const a = allocate(-2, course.si);
    expect(sum(a)).toBe(-2);
    expect(a[course.si.indexOf(18)]).toBe(-1);
    expect(a[course.si.indexOf(17)]).toBe(-1);
  });
  it("splits by nine on the nine's hardest holes", () => {
    const a = allocateNine(3, course.si, 0);
    expect(sum(a)).toBe(3);
    expect(a[3] + a[5] + a[6]).toBe(3); // SI 1, 3, 5 on the front
    expect(splitByNine(7, course.si)).toEqual([4, 3]);
  });
});

describe("match play", () => {
  const cfg: MatchConfig = { giver: "A", receiver: "B", strokes: 0, split: false, front: 0, back: 0, stakes: { front: 50, back: 50, overall: 100 } };
  it("A wins every hole: closes out 5&4 front and 10&8 overall", () => {
    const scores: Scores = { A: fill(4), B: fill(5) };
    const segs = matchSegments(cfg, course, scores);
    expect(segs[0]).toMatchObject({ diff: 5, done: true, closed: true });   // over after 5 holes
    expect(segmentText(segs[0], "A", "B")).toBe("A 5&4");
    expect(segmentText(segs[2], "A", "B")).toBe("A 10&8");
    const partial: Scores = { A: fill(4, 10), B: fill(5, 10) };
    const s2 = matchSegments(cfg, course, partial);
    expect(segmentText(s2[2], "A", "B")).toBe("A 10&8");
    expect(s2[1].done).toBe(false);
  });
  it("strokes turn losses into halves", () => {
    const c = { ...cfg, strokes: 18 };
    const scores: Scores = { A: fill(4), B: fill(5) };
    const segs = matchSegments(c, course, scores);
    expect(segs.map((s) => s.diff)).toEqual([0, 0, 0]);
    expect(segmentText(segs[2], "A", "B")).toBe("Halved");
  });
  it("dormie and flows", () => {
    const scores: Scores = { A: [3, 4, 4, 4, 4, 4, null, null, null, ...Array(9).fill(null)], B: [4, 4, 4, 4, 4, 4, null, null, null, ...Array(9).fill(null)] };
    // A 1 up after 6 on the front: not dormie (3 left)
    const s = matchSegments(cfg, course, scores);
    expect(segmentText(s[0], "A", "B")).toBe("A 1 up");
    const f = matchFlows(cfg, course, scores, "m");
    expect(f.find((x) => x.label.endsWith("Front"))).toMatchObject({ from: "B", to: "A", amount: 50, decided: false });
  });
});

describe("skins", () => {
  const players = [{ id: "A", name: "A", handicap: 0 }, { id: "B", name: "B", handicap: 0 }, { id: "C", name: "C", handicap: 0 }];
  const cfg = { players: ["A", "B", "C"], stake: 10, net: false, allowance: 100, basis: "full" as const, carryover: true };
  it("carries ties and pays the carried value", () => {
    const s: Scores = { A: fill(4), B: fill(4), C: fill(4) };
    s.A = [...s.A]; s.A[2] = 3; // A wins hole 3 worth 3 skins
    const r = skinsResult(cfg, players, course, s);
    expect(r.holes[0].status).toBe("carry");
    expect(r.holes[2]).toMatchObject({ status: "won", winner: "A", value: 3 });
    expect(r.won.A).toBe(3);
    const flows = skinsFlows(cfg, players, course, s, "Skins");
    expect(sum(flows.map((f) => f.amount))).toBe(60); // B and C each pay 30
  });
  it("stops at the first hole someone hasn't scored", () => {
    const s: Scores = { A: fill(4, 5), B: fill(5, 18), C: fill(5, 18) };
    const r = skinsResult(cfg, players, course, s);
    expect(r.won.A).toBe(5);
    expect(r.holes[5].status).toBe("pending");
  });
  describe("buggy v buggy", () => {
    const four = [...players, { id: "D", name: "D", handicap: 0 }];
    const tcfg = { players: ["A", "B", "C", "D"], stake: 10, net: false, allowance: 100, basis: "full" as const, carryover: true, teams: [["A", "B"], ["C", "D"]] };
    it("plays each buggy's best ball and splits what the losers pay", () => {
      const s: Scores = { A: fill(5), B: fill(4), C: fill(4), D: fill(6) };
      s.B = [...s.B]; s.B[1] = 3; // hole 2: buggy AB best ball 3 beats CD's 4; hole 1 tied 4-4 carries
      const r = skinsResult(tcfg, four, course, s);
      expect(r.holes[0].status).toBe("carry");
      expect(r.holes[1]).toMatchObject({ status: "won", team: 0, value: 2 });
      expect(r.won.A).toBe(2); expect(r.won.B).toBe(2); expect(r.won.C).toBe(0);
      const net = netBalances(skinsFlows(tcfg, four, course, s, "Skins"), ["A", "B", "C", "D"], true);
      expect(net).toEqual({ A: 20, B: 20, C: -20, D: -20 }); // 2 skins x $10 from each loser
    });
    it("multiplies a skin won with a real birdie: whole pot or this hole only", () => {
      const s: Scores = { A: fill(4), B: fill(4), C: fill(4), D: fill(4) };
      s.C = [...s.C]; s.C[2] = 2; // hole 3 is a par 3: C birdies after two carried holes
      const pot = skinsResult({ ...tcfg, boost: { birdie: 2, eagle: 3, scope: "pot" } }, four, course, s);
      expect(pot.holes[2]).toMatchObject({ team: 1, value: 6, boost: "birdie" }); // (2 carried + 1) x 2
      const hole = skinsResult({ ...tcfg, boost: { birdie: 2, eagle: 3, scope: "hole" } }, four, course, s);
      expect(hole.holes[2]).toMatchObject({ value: 4, boost: "birdie" }); // 2 carried + 1 x 2
      s.C[2] = 1; // hole in one on a par 3 counts as an eagle
      expect(skinsResult({ ...tcfg, boost: { birdie: 2, eagle: 3, scope: "pot" } }, four, course, s).holes[2]).toMatchObject({ value: 9, boost: "eagle" });
    });
    it("doesn't boost a net birdie", () => {
      const net = { ...tcfg, net: true, basis: "full" as const, boost: { birdie: 2, eagle: 3, scope: "pot" as const } };
      const ps = four.map((p) => (p.id === "C" ? { ...p, handicap: 18 } : p));
      const s: Scores = { A: fill(5), B: fill(5), C: fill(4), D: fill(6) }; // C nets 3 on every hole with a shot: not a real birdie
      const r = skinsResult(net, ps, course, s);
      expect(r.holes[0]).toMatchObject({ team: 1, value: 1 });
      expect(r.holes[0].boost).toBeUndefined();
    });
    it("falls back to every player for themselves without two teams", () => {
      const r = skinsResult({ ...tcfg, teams: [["A", "B", "C", "D"]] }, four, course, { A: fill(3), B: fill(4), C: fill(4), D: fill(4) });
      expect(r.holes[0]).toMatchObject({ winner: "A", team: null });
    });
  });
});

describe("pot games", () => {
  const players = [{ id: "A", name: "A", handicap: 10 }, { id: "B", name: "B", handicap: 20 }, { id: "C", name: "C", handicap: 0 }];
  const cfg = { players: ["A", "B", "C"], stake: 30, allowance: 100, basis: "full" as const };
  it("stableford points and pot split", () => {
    const s: Scores = { A: course.par.map((p) => p + 1), B: course.par.map((p) => p + 1), C: course.par.map((p) => p + 1) };
    const r = potStandings("stableford", cfg, players, course, s);
    // B: 20 strokes -> 18 holes at net par or better
    expect(r.rows[0].id).toBe("B");
    expect(r.complete).toBe(true);
    const f = potFlows("stableford", cfg, players, course, s, "Stb");
    expect(sum(f.map((x) => x.amount))).toBe(60);
    expect(f.every((x) => x.to === "B" && x.decided)).toBe(true);
  });
  it("tie for the lead splits", () => {
    const s: Scores = { A: fill(4), B: fill(4), C: fill(5) };
    const two = [{ id: "A", name: "A", handicap: 0 }, { id: "B", name: "B", handicap: 0 }, { id: "C", name: "C", handicap: 0 }];
    const f = potFlows("stroke", cfg, two, course, s, "Medal");
    expect(f).toHaveLength(2);
    expect(f.every((x) => x.from === "C" && x.amount === 15)).toBe(true);
  });
});

describe("settlement", () => {
  it("nets and minimises", () => {
    const flows: Flow[] = [
      { from: "A", to: "B", amount: 50, decided: true, label: "" },
      { from: "B", to: "C", amount: 50, decided: true, label: "" },
      { from: "D", to: "C", amount: 20, decided: false, label: "" },
    ];
    const dec = netBalances(flows, ["A", "B", "C", "D"], true);
    expect(dec).toEqual({ A: -50, B: 0, C: 50, D: 0 });
    expect(minimiseTransfers(dec)).toEqual([{ from: "A", to: "C", amount: 50 }]);
    const proj = netBalances(flows, ["A", "B", "C", "D"], false);
    const t = minimiseTransfers(proj);
    expect(sum(t.map((x) => x.amount))).toBe(70);
    expect(t.length).toBe(2);
  });
  it("handles cents", () => {
    const t = minimiseTransfers({ A: -33.33, B: -33.34, C: 66.67 });
    expect(sum(t.map((x) => Math.round(x.amount * 100)))).toBe(6667);
  });
});

describe("paynow", () => {
  it("crc matches the CCITT-FALSE check value", () => {
    expect(crc16("123456789")).toBe("29B1");
  });
  it("parses mobiles and UENs", () => {
    expect(parsePayNow("9123 4567")).toEqual({ type: "mobile", value: "+6591234567" });
    expect(parsePayNow("+65 81234567")).toEqual({ type: "mobile", value: "+6581234567" });
    expect(parsePayNow("201912345K")).toEqual({ type: "uen", value: "201912345K" });
    expect(parsePayNow("hello")).toBeNull();
  });
  it("builds a well-formed payload", () => {
    const p = payNowPayload({ target: { type: "mobile", value: "+6591234567" }, amount: 12.5, name: "Wei" });
    expect(p.startsWith("000201010212")).toBe(true);
    expect(p).toContain("0009SG.PAYNOW");
    expect(p).toContain("540512.50");
    expect(p.slice(-8, -4)).toBe("6304");
    expect(crc16(p.slice(0, -4))).toBe(p.slice(-4));
  });
});

/* ---------------------------------------------------------------- added for GolfShou */
import { bonusFlows, targetSegments, targetFlows, skinsResult as skinsR } from "./index";

describe("birdies and eagles", () => {
  const course = { par: Array(18).fill(4), si: [...Array(18)].map((_, i) => i + 1) };
  it("pays each other player per gross birdie and eagle", () => {
    const sc = { A: [3, 2, 4, ...Array(15).fill(null)], B: [4, 4, 3, ...Array(15).fill(null)], C: Array(18).fill(null) };
    const f = bonusFlows({ players: ["A", "B", "C"], birdie: 10, eagle: 50 }, course, sc, "Birdies");
    const net = (id: string) => f.reduce((v, x) => v + (x.to === id ? x.amount : 0) - (x.from === id ? x.amount : 0), 0);
    expect(net("A")).toBe(2 * 10 + 2 * 50 - 10);   // birdie on 1, eagle on 2, pays B for 3
    expect(net("B")).toBe(2 * 10 - 10 - 50);   // birdie on 3, pays A twice
    expect(net("C")).toBe(-10 - 50 - 10);
  });
});

describe("target scores", () => {
  const full = (n: number) => Array(9).fill(n);
  const cfg = { a: "D", b: "M", targets: { D: { front: 50, back: 50 }, M: { front: 45, back: 45 } }, stakes: { front: 10, back: 10, overall: 20 } };
  it("both under target: the one further under wins", () => {
    // D shoots 48 (-2), M shoots 42 (-3) on the front
    const sc = { D: [...full(5), 3, 4, 6, 7, ...Array(9).fill(null)].slice(0, 18), M: [...full(5), 3, 2, 3, 4, ...Array(9).fill(null)].slice(0, 18) };
    sc.D = [6, 6, 5, 5, 5, 5, 5, 5, 6, ...Array(9).fill(null)];   // 48
    sc.M = [5, 5, 5, 5, 4, 5, 4, 5, 4, ...Array(9).fill(null)];   // 42
    const [front, back] = targetSegments(cfg, sc);
    expect(front.rel).toEqual({ D: -2, M: -3 });
    expect(front.leader).toBe("M");
    expect(front.done).toBe(true);
    expect(back.played).toBe(0);
  });
  it("both over target: the one less over wins", () => {
    const sc = { D: [6, 6, 6, 6, 6, 6, 6, 6, 4, ...Array(9).fill(null)], M: [6, 6, 6, 6, 6, 6, 6, 6, 6, ...Array(9).fill(null)] }; // D 52 (+2), M 54 (+9)
    const f = targetFlows(cfg, sc, "T");
    expect(f.find((x) => x.label.endsWith("Front"))).toMatchObject({ from: "M", to: "D", amount: 10, decided: true });
  });
  it("tie on the nine is a push", () => {
    const sc = { D: [...Array(8).fill(6), 2, ...Array(9).fill(null)], M: [...Array(8).fill(5), 5, ...Array(9).fill(null)] }; // 50 v 45
    expect(targetSegments(cfg, sc)[0].leader).toBeNull();
  });
});

describe("skins with strokes set by the group", () => {
  it("uses the agreed strokes instead of handicaps", () => {
    const course = { par: Array(18).fill(4), si: [...Array(18)].map((_, i) => i + 1) };
    const players = [{ id: "A", name: "A", handicap: 0 }, { id: "B", name: "B", handicap: 30 }];
    const sc = { A: [4, ...Array(17).fill(null)], B: [5, ...Array(17).fill(null)] };
    const base = { players: ["A", "B"], stake: 10, net: true, allowance: 100, basis: "low" as const, carryover: true };
    expect(skinsR(base, players, course, sc).holes[0].winner).toBe("B");   // 30 strokes: 2 on SI 1, net 3 beats 4
    expect(skinsR({ ...base, custom: { A: 0, B: 0 } }, players, course, sc).holes[0].winner).toBe("A");
  });
});

import { vegasNumber, vegasResult, vegasFlows } from "./index";
describe("vegas", () => {
  const course = { par: Array(18).fill(4), si: [...Array(18)].map((_, i) => i + 1) };
  const players = ["A", "B", "C", "D"].map((id) => ({ id, name: id, handicap: 0 }));
  const cfg = { teamA: ["A", "B"] as [string, string], teamB: ["C", "D"] as [string, string], stake: 1, net: false, allowance: 100, basis: "low" as const, flip: true };
  it("makes team numbers", () => {
    expect(vegasNumber(5, 4, false)).toBe(45);
    expect(vegasNumber(4, 10, false)).toBe(104);
    expect(vegasNumber(4, 5, true)).toBe(54);
  });
  it("scores the difference, flips on a birdie, pays per player", () => {
    const sc = {
      A: [4, 3, 4, ...Array(15).fill(null)], B: [5, 6, 4, ...Array(15).fill(null)],
      C: [5, 4, 3, ...Array(15).fill(null)], D: [6, 5, 3, ...Array(15).fill(null)],
    };
    const r = vegasResult(cfg, players, course, sc);
    expect(r.holes[0]).toMatchObject({ a: 45, b: 56, points: 11 });                  // A/B win 11
    expect(r.holes[1]).toMatchObject({ a: 36, b: 54, points: 18, flipped: "B" });   // A birdie flips C/D: 45 -> 54
    expect(r.holes[2]).toMatchObject({ a: 44, b: 33, points: -11, flipped: "A" }); // C/D birdie flips A/B (44 stays 44)
    expect(r.total).toBe(18);
    const f = vegasFlows(cfg, players, course, sc, "V");
    const net = (id: string) => f.reduce((v, x) => v + (x.to === id ? x.amount : 0) - (x.from === id ? x.amount : 0), 0);
    expect([net("A"), net("B"), net("C"), net("D")]).toEqual([18, 18, -18, -18]);
  });
  it("both teams birdie: no flip", () => {
    const sc = { A: [3, ...Array(17).fill(null)], B: [5, ...Array(17).fill(null)], C: [3, ...Array(17).fill(null)], D: [6, ...Array(17).fill(null)] };
    expect(vegasResult(cfg, players, course, sc).holes[0]).toMatchObject({ a: 35, b: 36, flipped: null, points: 1 });
  });
});

import { gameFlows as gFlows, prizeResult } from "./index";
describe("games played for a prize (lunch)", () => {
  const ps = ["A", "B", "C"].map((id) => ({ id, name: id, handicap: 0 }));
  const cfg = { players: ["A", "B", "C"], stake: 1, net: false, allowance: 100, basis: "full" as const, carryover: false };
  const s: Scores = { A: fill(3), B: fill(4), C: fill(4) };
  s.B = [...s.B]; s.B[0] = 2; // B wins hole 1, A wins the other 17
  const nameOf = (x: string) => x;
  it("produces no money and names last place as the buyer", () => {
    const g = { id: "g", type: "skins" as const, config: { ...cfg, prize: "Lunch" } };
    expect(gFlows(g, ps, course, s, nameOf)).toEqual([]);
    const r = prizeResult(g, ps, course, s, nameOf)!;
    expect(r).toMatchObject({ prize: "Lunch", started: true, open: false, winners: ["A"], buyers: ["C"] });
  });
  it("can have every loser buy, and is null for money games", () => {
    const g = { id: "g", type: "skins" as const, config: { ...cfg, prize: "Lunch", prizeRule: "losers" as const } };
    expect(prizeResult(g, ps, course, s, nameOf)!.buyers).toEqual(["B", "C"]);
    expect(prizeResult({ id: "g", type: "skins" as const, config: cfg }, ps, course, s, nameOf)).toBeNull();
    expect(gFlows({ id: "g", type: "skins" as const, config: cfg }, ps, course, s, nameOf).length).toBeGreaterThan(0);
  });
});

import { remapGame } from "./index";
describe("copying games from an earlier round", () => {
  const old = new Set(["o1", "o2", "o3", "o4"]);
  const map = { o1: "n1", o2: "n2", o3: "n3", o4: "n4" };
  it("moves every player reference to the new round, keeping the settings", () => {
    const g = { id: "g", type: "skins" as const, config: { players: ["o1", "o2", "o3", "o4"], stake: 10, net: true, allowance: 100, basis: "low" as const, carryover: true, teams: [["o1", "o2"], ["o3", "o4"]], custom: { o1: 0, o2: 9 }, prize: "Lunch" } };
    expect(remapGame(g, old, map)).toEqual({ ...g.config, players: ["n1", "n2", "n3", "n4"], teams: [["n1", "n2"], ["n3", "n4"]], custom: { n1: 0, n2: 9 } });
    const t = { id: "t", type: "target" as const, config: { a: "o1", b: "o2", targets: { o1: { front: 40, back: 41 }, o2: { front: 44, back: 45 } }, stakes: { front: 10, back: 10, overall: 20 } } };
    expect(remapGame(t, old, map)).toMatchObject({ a: "n1", b: "n2", targets: { n1: { front: 40, back: 41 }, n2: { front: 44, back: 45 } } });
  });
  it("returns null when someone in the game isn't in this round", () => {
    const m = { id: "m", type: "match" as const, config: { giver: "o1", receiver: "o4", strokes: 4, split: false, front: 2, back: 2, stakes: { front: 1, back: 1, overall: 2 } } };
    expect(remapGame(m, old, { o1: "n1" })).toBeNull();
    expect(remapGame(m, old, map)).toMatchObject({ giver: "n1", receiver: "n4", strokes: 4 });
  });
});

describe("finishing a round (settleRound)", () => {
  // Imported here so the block stands alone.
  const load = () => import("./index");
  const players = [{ id: "a", name: "A", handicap: 0 }, { id: "b", name: "B", handicap: 10 }, { id: "c", name: "C", handicap: 20 }];
  const scores = { a: fill(4), b: fill(5), c: fill(6) };
  const match = { id: "g1", type: "match" as const, config: { giver: "a", receiver: "b", strokes: 0, split: false, front: 0, back: 0, stakes: { front: 10, back: 10, overall: 20 } } };
  const skins = { id: "g2", type: "skins" as const, config: { players: ["a", "b", "c"], stake: 5, net: false, allowance: 100, basis: "full" as const, carryover: true } };
  const lunch = { id: "g3", type: "stroke" as const, config: { players: ["a", "b", "c"], stake: 10, allowance: 100, basis: "full" as const, prize: "Lunch" } };

  it("nets sum to zero and transfers clear them", async () => {
    const { settleRound } = await load();
    const s = settleRound([match, skins], players, course, scores);
    expect(Object.values(s.net).reduce((x, y) => x + y, 0)).toBeCloseTo(0, 6);
    expect(s.net.a).toBe(40 + 18 * 10); // match: 10 + 10 + 20; skins: 18 holes x 2 payers x $5
    const after = { ...s.net };
    s.transfers.forEach((t) => { after[t.from] += t.amount; after[t.to] -= t.amount; });
    Object.values(after).forEach((v) => expect(v).toBeCloseTo(0, 6));
  });

  it("prize games move no money but name who buys", async () => {
    const { settleRound } = await load();
    const s = settleRound([lunch], players, course, scores);
    expect(s.transfers).toEqual([]);
    expect(s.prizes).toHaveLength(1);
    expect(s.prizes[0].prize).toBe("Lunch");
  });

  it("netMismatch spots changed amounts, ignores a different but equivalent split", async () => {
    const { netMismatch } = await load();
    const ids = ["a", "b", "c"];
    const real = [{ from: "b", to: "a", amount: 30 }, { from: "c", to: "a", amount: 20 }];
    expect(netMismatch(real, real, ids)).toEqual([]);
    expect(netMismatch([{ from: "c", to: "a", amount: 20 }, { from: "b", to: "a", amount: 30 }], real, ids)).toEqual([]);
    expect(netMismatch([{ from: "b", to: "a", amount: 31 }, { from: "c", to: "a", amount: 20 }], real, ids)).toEqual(["a", "b"]);
    expect(netMismatch([], real, ids)).toEqual(["a", "b", "c"]);
  });
});
