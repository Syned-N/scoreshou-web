import { describe, it, expect } from "vitest";
import { replay, checkResult, outcomeOf, scoreLine, DEFAULT_PICKLE, DEFAULT_PADEL, type Side, type PickleRules, type PadelRules } from "./rally";

const S = (s: string) => s.split("") as Side[];
const rep = (ch: Side, n: number) => Array(n).fill(ch) as Side[];

describe("pickleball side-out doubles", () => {
  const r = DEFAULT_PICKLE;
  it("starts 0-0-2 and follows server numbers", () => {
    expect(replay(r, []).call).toBe("0-0-2");
    expect(replay(r, S("A")).call).toBe("1-0-2");          // serving team scores
    expect(replay(r, S("AB")).call).toBe("0-1-1");         // first-server exception: straight side-out
    expect(replay(r, S("ABB")).call).toBe("1-1-1");        // B scores
    expect(replay(r, S("ABBA")).call).toBe("1-1-2");       // B's second server
    const st = replay(r, S("ABBAA"));                      // side-out back to A, server 1
    expect(st.call).toBe("1-1-1");
    expect(st.serving).toBe("A");
    expect(st.points).toEqual({ A: 1, B: 1 });
  });
  it("only the serving team scores", () => {
    const st = replay(r, S("ABBAAA"));
    expect(st.cur).toEqual({ a: 2, b: 1 });
  });
  it("wins at 11 by 2, plays on at 10-10", () => {
    expect(replay(r, rep("A", 11))).toMatchObject({ done: true, winner: "A", done_units: [{ a: 11, b: 0 }] });
    // A to 10 (10 rallies), side-out to B (rally 11, first? no: A server 2 already used -> server 2 -> B server 1)
    const log: Side[] = [...rep("A", 10), "B", "B", ...rep("B", 10)]; // A 10-0; B gets serve after A's two servers... check scores only
    const st = replay(r, log);
    expect(st.done).toBe(false);
  });
  it("best of 3: the other team serves first in game 2", () => {
    const r3: PickleRules = { ...r, games: 3 };
    const st = replay(r3, rep("A", 11));
    expect(st).toMatchObject({ done: false, won: { A: 1, B: 0 }, serving: "B", call: "0-0-2" });
  });
});

describe("pickleball singles and rally scoring", () => {
  it("singles: every lost rally is a side-out", () => {
    const r: PickleRules = { ...DEFAULT_PICKLE, doubles: false };
    expect(replay(r, S("AB")).call).toBe("0-1");
    expect(replay(r, S("ABA")).serving).toBe("A");
  });
  it("rally scoring: a point every rally, win by 2", () => {
    const r: PickleRules = { ...DEFAULT_PICKLE, scoring: "rally" };
    const log: Side[] = [];
    for (let i = 0; i < 10; i++) log.push("A", "B");    // 10-10
    expect(replay(r, log).cur).toEqual({ a: 10, b: 10 });
    expect(replay(r, [...log, "A"]).done).toBe(false);  // 11-10
    expect(replay(r, [...log, "A", "A"])).toMatchObject({ done: true, winner: "A", done_units: [{ a: 12, b: 10 }] });
  });
  it("ignores rallies after the match is over", () => {
    expect(replay({ ...DEFAULT_PICKLE, scoring: "rally" }, rep("B", 15)).rallies).toBe(11);
  });
});

describe("padel", () => {
  const golden = DEFAULT_PADEL;
  const adv: PadelRules = { ...DEFAULT_PADEL, deuce: "advantage" };
  const game = (s: Side) => rep(s, 4);
  it("calls points server first", () => {
    expect(replay(golden, S("A")).call).toBe("15-0");
    expect(replay(golden, S("AB")).call).toBe("15-15");
    expect(replay(golden, S("AAAB")).call).toBe("40-15");
    expect(replay(golden, S("AAABBB")).call).toBe("Golden point");
    expect(replay(adv, S("AAABBB")).call).toBe("Deuce");
    expect(replay(adv, S("AAABBBA")).call).toBe("Advantage server");
  });
  it("golden point decides the game; advantage needs two clear", () => {
    expect(replay(golden, S("AAABBBB")).cur).toEqual({ a: 0, b: 1 });
    expect(replay(adv, S("AAABBBB")).cur).toEqual({ a: 0, b: 0 });
    expect(replay(adv, S("AAABBBBB")).cur).toEqual({ a: 0, b: 1 });
  });
  it("serve changes every game", () => {
    expect(replay(golden, game("A")).serving).toBe("B");
    expect(replay(golden, [...game("A"), ...game("A")]).serving).toBe("A");
  });
  it("6-0 set, best of 1", () => {
    const st = replay({ ...golden, sets: 1 }, rep("A", 24));
    expect(st).toMatchObject({ done: true, winner: "A", done_units: [{ a: 6, b: 0 }] });
  });
  it("tie-break at 6-6, won 7-6", () => {
    const log: Side[] = [];
    for (let i = 0; i < 6; i++) log.push(...game("A"), ...game("B")); // 6-6
    let st = replay(golden, log);
    expect(st.tiebreak).toBe("set");
    expect(st.call).toBe("Tie-break 0-0");
    st = replay(golden, [...log, ...rep("B", 7)]);
    expect(st.done_units[0]).toMatchObject({ a: 6, b: 7, tb: { a: 0, b: 7 } });
    expect(st.won).toEqual({ A: 0, B: 1 });
  });
  it("tie-break serve: first point, then every two", () => {
    const log: Side[] = [];
    for (let i = 0; i < 6; i++) log.push(...game("A"), ...game("B"));
    const first = replay(golden, log).serving;
    const second = first === "A" ? "B" : "A";
    expect(replay(golden, [...log, "A"]).serving).toBe(second);
    expect(replay(golden, [...log, "A", "A"]).serving).toBe(second);
    expect(replay(golden, [...log, "A", "A", "A"]).serving).toBe(first);
  });
  it("super tie-break decider at one set all", () => {
    const sup: PadelRules = { ...golden, finalSet: "super" };
    const log = [...rep("A", 24), ...rep("B", 24)];
    let st = replay(sup, log);
    expect(st).toMatchObject({ tiebreak: "super", won: { A: 1, B: 1 }, done: false });
    st = replay(sup, [...log, ...rep("A", 10)]);
    expect(st).toMatchObject({ done: true, winner: "A" });
    expect(outcomeOf(sup, st)!.units).toEqual([{ a: 6, b: 0 }, { a: 0, b: 6 }, { a: 10, b: 0 }]);
  });
});

describe("typed-in results", () => {
  it("pickleball", () => {
    expect(checkResult(DEFAULT_PICKLE, [{ a: 11, b: 7 }])).toMatchObject({ winner: "A" });
    expect(checkResult(DEFAULT_PICKLE, [{ a: 11, b: 10 }])).toMatch(/won by 2/);
    expect(checkResult(DEFAULT_PICKLE, [{ a: 9, b: 7 }])).toMatch(/at least 11/);
    expect(checkResult(DEFAULT_PICKLE, [{ a: 15, b: 11 }])).toMatch(/exactly 2/);
    expect(checkResult({ ...DEFAULT_PICKLE, games: 3 }, [{ a: 11, b: 7 }])).toMatch(/Not finished/);
    expect(checkResult({ ...DEFAULT_PICKLE, games: 3 }, [{ a: 11, b: 7 }, { a: 5, b: 11 }, { a: 13, b: 11 }])).toMatchObject({ winner: "A", won: { A: 2, B: 1 } });
  });
  it("padel", () => {
    expect(checkResult(DEFAULT_PADEL, [{ a: 6, b: 4 }, { a: 7, b: 6 }])).toMatchObject({ winner: "A" });
    expect(checkResult(DEFAULT_PADEL, [{ a: 6, b: 5 }, { a: 6, b: 1 }])).toMatch(/Set 1/);
    expect(checkResult({ ...DEFAULT_PADEL, finalSet: "super" }, [{ a: 6, b: 4 }, { a: 3, b: 6 }, { a: 8, b: 10 }])).toMatchObject({ winner: "B" });
    expect(checkResult(DEFAULT_PADEL, [{ a: 6, b: 4 }, { a: 6, b: 4 }, { a: 6, b: 1 }])).toMatch(/already won/);
  });
  it("score lines", () => {
    expect(scoreLine(DEFAULT_PADEL, [{ a: 6, b: 4 }, { a: 7, b: 6, tb: { a: 7, b: 5 } }])).toBe("6-4  7-6(5)");
  });
});
