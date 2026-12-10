import { describe, it, expect } from "vitest";
import { normaliseScorecard, estimateSi } from "./scorecard";

const par = [4,4,3,4,5,5,4,3,4,3,5,4,3,4,4,3,5,4];
const si = [11,17,15,1,7,3,5,9,13,18,10,14,16,6,2,12,8,4];

describe("normaliseScorecard", () => {
  it("passes a clean card through", () => {
    const c = normaliseScorecard({ course_name: "Vinpearl", holes: 18, par, stroke_index: si, printed_total_par: 71, tees: [{ name: "Blue", course_rating: 71.4, slope: 128 }], unreadable: [], confidence: "high" });
    expect(c.par).toEqual(par); expect(c.si).toEqual(si);
    expect(c.warnings).toEqual([]); expect(c.confidence).toBe("high");
    expect(c.tees[0]).toEqual({ name: "Blue", rating: 71.4, slope: 128, length: null });
  });
  it("flags duplicate and missing stroke indexes and fills placeholders", () => {
    const bad = [...si]; bad[1] = 11; bad[5] = null as unknown as number;
    const c = normaliseScorecard({ holes: 18, par, stroke_index: bad, tees: [], unreadable: [], confidence: "high" });
    expect([...c.si].sort((a, b) => a - b)).toEqual(Array.from({ length: 18 }, (_, i) => i + 1));
    expect(c.warnings.some((w) => w.includes("11 appears more than once"))).toBe(true);
    expect(c.warnings.some((w) => w.includes("placeholder"))).toBe(true);
    expect(c.confidence).toBe("medium");
  });
  it("catches a misread par against the printed total", () => {
    const p = [...par]; p[3] = 5;
    const c = normaliseScorecard({ holes: 18, par: p, stroke_index: si, printed_total_par: 71, tees: [], unreadable: [], confidence: "medium" });
    expect(c.warnings[0]).toMatch(/add up to 72 but the card says 71/);
  });
  it("turns a 9-hole card into 18 with odd/even stroke indexes", () => {
    const c = normaliseScorecard({ holes: 9, par: [4,3,5,4,4,3,4,5,4], stroke_index: [3,9,1,5,7,8,2,4,6], tees: [], unreadable: [], confidence: "high" });
    expect(c.par.length).toBe(18);
    expect(c.si.slice(0, 9)).toEqual([5,17,1,9,13,15,3,7,11]);
    expect(c.si.slice(9)).toEqual([6,18,2,10,14,16,4,8,12]);
  });
  it("drops implausible tee ratings", () => {
    const c = normaliseScorecard({ holes: 18, par, stroke_index: si, tees: [{ name: "Red", course_rating: 7.1, slope: 300, length: 5400 }], unreadable: [], confidence: "high" });
    expect(c.tees[0]).toEqual({ name: "Red", rating: null, slope: null, length: 5400 });
  });
});

describe("estimateSi (Warren G&CC, blue tee lengths)", () => {
  const wPar = [4,5,4,3,4,4,3,5,4,4,3,4,5,3,5,3,4,4];
  const wSi = [5,7,1,11,15,17,9,13,3,16,14,8,2,12,6,18,10,4];
  const blue = [402,481,397,181,301,319,162,450,414,341,175,375,541,132,452,147,356,396];
  it("gives each index once, odd on one nine and even on the other", () => {
    const e = estimateSi(wPar, blue);
    expect([...e].sort((a, b) => a - b)).toEqual([...Array(18).keys()].map((k) => k + 1));
    const front = e.slice(0, 9).map((v) => v % 2), back = e.slice(9).map((v) => v % 2);
    expect(new Set(front).size).toBe(1); expect(new Set(back).size).toBe(1); expect(front[0]).not.toBe(back[0]);
  });
  it("lands close to the club's real index", () => {
    const e = estimateSi(wPar, blue);
    const off = e.map((v, i) => Math.abs(v - wSi[i]));
    console.log("Warren estimated SI", e.join(" "), "| real", wSi.join(" "), "| mean gap", (off.reduce((a, b) => a + b, 0) / 18).toFixed(1));
    expect(off.reduce((a, b) => a + b, 0) / 18).toBeLessThan(4);
  });
  it("works from par alone and is used when the card has no SI", () => {
    expect([...estimateSi(wPar)].sort((a, b) => a - b)[17]).toBe(18);
    const c = normaliseScorecard({ course_name: "X", holes: 18, par: wPar, stroke_index: Array(18).fill(null), hole_lengths: blue, tees: [], unreadable: [], confidence: "high" });
    expect(c.siEstimated).toBe(true);
    expect(c.si).toEqual(estimateSi(wPar, blue));
    expect(c.warnings[0]).toMatch(/estimated from hole lengths/);
  });
});
