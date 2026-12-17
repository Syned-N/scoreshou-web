import { describe, it, expect } from "vitest";
import { settleView, roundParts, headline, balancesFromTransfers } from "./settle";
import { fmtMoney, signedMoney, currencyForLocale, currencyForCountry, roundMoney, payMethodOf, safeLink, toUnit } from "./money";
import type { GameRow, Scores } from "./index";

const course = { par: [4, 4, 3, 4, 5, 5, 4, 3, 4, 3, 5, 4, 3, 4, 4, 3, 5, 4], si: [...Array(18)].map((_, i) => i + 1) };
const P = [["a", 6], ["b", 12], ["c", 18], ["d", 24]].map(([id, h]) => ({ id: id as string, name: (id as string).toUpperCase(), handicap: h as number }));
const ids = P.map((p) => p.id);
const nameOf = (id: string) => id.toUpperCase();

/** Seeded random so failures repeat. */
function rng(seed: number) { return () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648); }
function scores(r: () => number, holes = 18): Scores {
  const s: Scores = {};
  ids.forEach((id) => { s[id] = course.par.map((p, i) => (i < holes ? p + Math.floor(r() * 4) - 1 : null)); });
  return s;
}
const games = (stake: number): GameRow[] => [
  { id: "sk", type: "skins", config: { players: ids, stake, net: true, allowance: 100, basis: "low", carryover: true } as never },
  { id: "md", type: "stroke", config: { players: ["a", "b", "c"], stake: stake * 3, allowance: 100, basis: "full" } as never },
  { id: "m1", type: "match", config: { giver: "a", receiver: "d", strokes: 18, split: false, front: 0, back: 0, stakes: { front: stake, back: stake, overall: stake * 2 } } as never },
];
const sumOf = (a: number[]) => a.reduce((x, y) => x + y, 0);

describe("money formatting", () => {
  it("shows the currency code, never a bare $", () => {
    expect(fmtMoney(16, "SGD")).toBe("SGD 16");
    expect(fmtMoney(16.5, "SGD")).toBe("SGD 16.50");
    expect(fmtMoney(-250000, "VND")).toBe("VND 250,000");
    expect(signedMoney(-50000.4, "VND")).toBe("−VND 50,000");
    expect(signedMoney(0, "SGD")).toBe("SGD 0");
    expect(fmtMoney(3.333, "VND")).toBe("VND 3");
  });
  it("VND has no decimals; SGD keeps cents", () => {
    expect(roundMoney(33333.33, "VND")).toBe(33333);
    expect(roundMoney(3.333, "SGD")).toBe(3.33);
  });
  it("picks the currency from the phone's region or the course's country", () => {
    expect(currencyForLocale("en-SG")).toBe("SGD");
    expect(currencyForLocale("vi-VN")).toBe("VND");
    expect(currencyForLocale("en")).toBe("SGD");
    expect(currencyForCountry("vn")).toBe("VND");
  });
  it("reads older rows with only a PayNow number as PayNow", () => {
    expect(payMethodOf({ paynow: "91234567" })).toBe("paynow");
    expect(payMethodOf({ pay_method: "cash", paynow: "91234567" })).toBe("cash");
    expect(payMethodOf({})).toBeNull();
  });
  it("only opens https payment links", () => {
    expect(safeLink("https://pay.example/denys")).toBe("https://pay.example/denys");
    expect(safeLink("javascript:alert(1)")).toBeNull();
    expect(safeLink("http://x.example")).toBeNull();
  });
  it("converts metres and yards", () => {
    expect(toUnit(100, "m", "yd")).toBe(109);
    expect(toUnit(109, "yd", "m")).toBe(100);
  });
});

describe("roundParts", () => {
  it("splits a VND 100,000 pot three ways and still adds up", () => {
    const p = roundParts([100000 / 3, 100000 / 3, 100000 / 3], 0, 100000);
    expect(sumOf(p)).toBe(100000);
    expect(p.every(Number.isInteger)).toBe(true);
  });
  it("rounds balances so they total zero", () => {
    const p = roundParts([10.005, -3.334, -3.333, -3.338], 2, 0);
    expect(Math.round(sumOf(p) * 100)).toBe(0);
  });
});

describe("settle-up rules", () => {
  for (const [cur, stake] of [["SGD", 5], ["VND", 50000], ["SGD", 1.5], ["VND", 33333]] as [string, number][]) {
    for (let seed = 1; seed <= 40; seed++) {
      for (const dec of [false, true]) {
        it(`${cur} stake ${stake}, seed ${seed}${dec ? ", decided only" : ""}`, () => {
          const r = rng(seed);
          const v = settleView(games(stake), P, course, scores(r, 6 + (seed % 13)), nameOf, cur, dec);
          const f = cur === "VND" ? 1 : 100;
          const cents = (x: number) => Math.round(x * f);
          // 1. Each player's game breakdown adds up to their balance.
          ids.forEach((id) => expect(cents(sumOf(v.lines[id].map((l) => l.amount)))).toBe(cents(v.balances[id])));
          // 2. Balances total zero.
          expect(cents(sumOf(Object.values(v.balances)))).toBe(0);
          // Amounts use the currency's units (whole dong).
          if (cur === "VND") Object.values(v.balances).forEach((b) => expect(Number.isInteger(b)).toBe(true));
          // Transfers clear every balance.
          const back = balancesFromTransfers(v.transfers, ids);
          ids.forEach((id) => expect(cents(back[id])).toBe(cents(v.balances[id])));
          // 3. Headline direction and the pay box agree with the signs.
          ids.forEach((id) => {
            const h = headline(id, v.transfers, nameOf, (x) => fmtMoney(x, cur));
            const b = v.balances[id];
            const iPay = v.transfers.filter((t) => t.from === id), iGet = v.transfers.filter((t) => t.to === id);
            if (b < 0) {
              expect(h.kind).toBe("pay");
              expect(iGet).toHaveLength(0);
              expect(cents(sumOf(iPay.map((t) => t.amount)))).toBe(cents(-b));
              expect(cents(h.amount)).toBe(cents(-b));
              expect(h.text.startsWith("You pay")).toBe(true);
            } else if (b > 0) {
              expect(h.kind).toBe("receive");
              expect(iPay).toHaveLength(0); // nobody shows a pay box to someone who is owed
              expect(cents(h.amount)).toBe(cents(b));
              expect(h.text).toMatch(iGet.length === 1 ? / pays you / : /^You receive /);
            } else {
              expect(h.kind).toBe("square");
              expect(iPay.length + iGet.length).toBe(0);
            }
          });
        });
      }
    }
  }
});

describe("headline wording", () => {
  const fmt = (v: number) => fmtMoney(v, "SGD");
  it("one payee, one payer, several payers", () => {
    const t = [{ from: "a", to: "c", amount: 16 }, { from: "b", to: "c", amount: 4 }];
    expect(headline("a", t, nameOf, fmt).text).toBe("You pay C SGD 16");
    expect(headline("c", t, nameOf, fmt).text).toBe("You receive SGD 20");
    expect(headline("c", [t[0]], nameOf, fmt).text).toBe("A pays you SGD 16");
    expect(headline("d", t, nameOf, fmt).text).toBe("You're square");
  });
  it("several payees", () => {
    const t = [{ from: "a", to: "c", amount: 10 }, { from: "a", to: "b", amount: 6 }];
    expect(headline("a", t, nameOf, fmt).text).toBe("You pay SGD 16");
  });
});
