import { describe, it, expect } from "vitest";
import { normaliseScorecard } from "./scorecard";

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
