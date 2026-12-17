// Turns what the scorecard reader returns into a course the app can use, and says what to double-check.
// Shared by the Cloudflare function (server) and the review screen (client).

/** unit: what the card's lengths are in, when known ("m" or "yd"). */
export interface TeeInfo { name: string; rating: number | null; slope: number | null; length: number | null; unit?: "m" | "yd" }

export interface ScannedCourse {
  name: string;
  holes: 9 | 18;
  par: number[];        // always 18 entries
  si: number[];         // always 18 entries
  tees: TeeInfo[];
  ladies: { par: number[] | null; si: number[] | null };
  lengths: number[] | null; // per hole, from the longest tee; used to estimate SI when the card has none
  siEstimated: boolean;
  confidence: "high" | "medium" | "low";
  warnings: string[];
}

/** The structured output we ask the model for (tool input). */
export interface RawCard {
  course_name?: string | null;
  holes?: number | null;
  par?: (number | null)[] | null;
  stroke_index?: (number | null)[] | null;
  printed_total_par?: number | null;
  hole_lengths?: (number | null)[] | null;
  ladies_par?: (number | null)[] | null;
  ladies_stroke_index?: (number | null)[] | null;
  tees?: { name?: string | null; course_rating?: number | null; slope?: number | null; length?: number | null }[] | null;
  unreadable?: string[] | null;
  confidence?: string | null;
}

export const SCORECARD_TOOL = {
  name: "record_scorecard",
  description: "Record exactly what is printed on a golf scorecard photo.",
  input_schema: {
    type: "object",
    properties: {
      course_name: { type: ["string", "null"], description: "Course name as printed, including the course or nine name if the club has several (e.g. 'Sentosa Golf Club – Serapong')." },
      holes: { type: "integer", enum: [9, 18], description: "Number of holes on the card." },
      par: { type: "array", items: { type: ["integer", "null"] }, description: "Men's par for each hole in hole order. null where unreadable." },
      stroke_index: { type: "array", items: { type: ["integer", "null"] }, description: "Men's stroke index for each hole in hole order. The row may be labelled Handicap, HCP, Index, S.I. or Stroke. null where unreadable." },
      printed_total_par: { type: ["integer", "null"], description: "Total par printed on the card (the TOT/TOTAL column), if any." },
      hole_lengths: { type: ["array", "null"], items: { type: ["integer", "null"] }, description: "Length of each hole from the longest (back) tee row, in hole order. null if no per-hole lengths are printed." },
      ladies_par: { type: ["array", "null"], items: { type: ["integer", "null"] }, description: "Ladies' par row if printed separately, else null." },
      ladies_stroke_index: { type: ["array", "null"], items: { type: ["integer", "null"] }, description: "Ladies' stroke index row if printed separately, else null." },
      tees: {
        type: "array",
        description: "Each tee listed on the card. Only include rating and slope when they are printed; never estimate them.",
        items: {
          type: "object",
          properties: {
            name: { type: ["string", "null"], description: "Tee name or colour, e.g. 'Blue', 'Championship'." },
            course_rating: { type: ["number", "null"] },
            slope: { type: ["integer", "null"] },
            length: { type: ["integer", "null"], description: "Total length for this tee, in the card's units." },
          },
        },
      },
      unreadable: { type: "array", items: { type: "string" }, description: "Plain notes on anything that could not be read clearly, e.g. 'stroke index for holes 12–13 hidden by glare'." },
      confidence: { type: "string", enum: ["high", "medium", "low"] },
    },
    required: ["course_name", "holes", "par", "stroke_index", "tees", "unreadable", "confidence"],
  },
} as const;

export const SCORECARD_PROMPT =
  "This is a photo of a golf scorecard. Record exactly what is printed by calling the record_scorecard tool (always call it, even if the photo is unclear). " +
  "Read the par row and the men's stroke index (handicap) row for every hole, in hole order. " +
  "If the card has separate men's and ladies' rows, use the men's rows for par and stroke_index and put the ladies' rows in the ladies fields. " +
  "Use null for any value you cannot read; never guess. Only record course rating and slope where they are printed. " +
  "If this is not a golf scorecard, set holes to 18, leave the rows empty and say so in unreadable.";

const ints = (a: unknown, n: number, lo: number, hi: number): (number | null)[] => {
  const arr = Array.isArray(a) ? a : [];
  return Array.from({ length: n }, (_, i) => {
    const v = Number(arr[i]);
    return Number.isInteger(v) && v >= lo && v <= hi ? v : null;
  });
};

/**
 * Estimated stroke index for a card that doesn't print one. Holes are ranked by difficulty:
 * length against the course's average for that par (par 4s weighted hardest, par 3s easiest),
 * or by par alone without lengths. As most clubs do, odd indexes go to the harder nine and even to the other.
 */
export function estimateSi(par: number[], lengths?: (number | null)[] | null): number[] {
  const n = par.length;
  const weight = (p: number) => (p === 3 ? 0.88 : p === 5 ? 0.96 : 1);
  const lens = lengths && lengths.length === n && lengths.filter((v) => v && v > 50).length >= n - 2 ? lengths : null;
  const avg: Record<number, number> = {};
  if (lens) {
    [3, 4, 5, 6].forEach((p) => {
      const ls = par.map((q, i) => (q === p ? lens[i] : null)).filter((v): v is number => !!v && v > 50);
      if (ls.length) avg[p] = ls.reduce((a, b) => a + b, 0) / ls.length;
    });
  }
  const diff = par.map((p, i) => weight(p) * (lens && lens[i] && avg[p] ? (lens[i] as number) / avg[p] : 1) - i * 1e-6);
  if (n !== 18) return [...diff.keys()].sort((a, b) => diff[b] - diff[a]).reduce((si, h, r) => { si[h] = r + 1; return si; }, Array(n).fill(0));
  const nine = (k: 0 | 1) => [...Array(9).keys()].map((j) => j + k * 9);
  const sumNine = (k: 0 | 1) => nine(k).reduce((a, i) => a + diff[i], 0);
  const oddNine: 0 | 1 = sumNine(0) >= sumNine(1) ? 0 : 1;
  const si = Array(18).fill(0);
  ([0, 1] as const).forEach((k) => {
    nine(k).sort((a, b) => diff[b] - diff[a]).forEach((h, r) => { si[h] = k === oddNine ? r * 2 + 1 : r * 2 + 2; });
  });
  return si;
}

/** Validate and fill in a raw reading. Missing values default to par 4 and the next unused SI, with warnings. */
export function normaliseScorecard(raw: RawCard): ScannedCourse {
  const warnings: string[] = [];
  const holes: 9 | 18 = Number(raw.holes) === 9 ? 9 : 18;
  let par = ints(raw.par, holes, 3, 6);
  let si = ints(raw.stroke_index, holes, 1, holes === 9 ? 9 : 18);

  const missingPar = par.map((v, i) => (v == null ? i + 1 : 0)).filter(Boolean);
  if (missingPar.length) warnings.push(`Couldn't read par for hole${missingPar.length > 1 ? "s" : ""} ${missingPar.join(", ")}. Set to 4.`);
  par = par.map((v) => v ?? 4);

  const seen = new Set<number>(), dupes = new Set<number>();
  si.forEach((v) => { if (v != null) { if (seen.has(v)) dupes.add(v); seen.add(v); } });
  if (dupes.size) {
    warnings.push(`Stroke index ${[...dupes].join(", ")} appears more than once. Check those holes.`);
    si = si.map((v) => (v != null && dupes.has(v) ? null : v));
    dupes.forEach((d) => seen.delete(d));
  }
  const lens = ints(raw.hole_lengths, holes, 50, 800);
  const lengths = lens.filter((v) => v != null).length >= holes - 2 ? lens.map((v) => v ?? 0) : null;
  const missingSi = si.map((v, i) => (v == null ? i + 1 : 0)).filter(Boolean);
  let siEstimated = false;
  if (missingSi.length > holes / 2) {
    // The card has no usable stroke index: estimate the lot rather than fill placeholders.
    si = estimateSi(par as number[], lengths);
    siEstimated = true;
    warnings.push(`This card doesn't show stroke index, so SI is estimated from ${lengths ? "hole lengths and par" : "par only"}. Agree it with your group before you tee off, or ask the caddie or starter and type it in.`);
  } else if (missingSi.length) {
    const free = Array.from({ length: holes }, (_, k) => k + 1).filter((k) => !seen.has(k));
    let f = 0;
    si = si.map((v) => v ?? free[f++]);
    warnings.push(`Stroke index for hole${missingSi.length > 1 ? "s" : ""} ${missingSi.join(", ")} filled in as a placeholder. Copy it from the card.`);
  }

  const total = (par as number[]).reduce((a, b) => a + b, 0);
  const printed = Number(raw.printed_total_par);
  if (Number.isInteger(printed) && printed > 0 && printed !== total) {
    warnings.push(`Pars add up to ${total} but the card says ${printed}. One hole is probably misread.`);
  }

  let par18 = par as number[], si18 = si as number[];
  if (holes === 9) {
    par18 = [...par18, ...par18];
    si18 = [...si18.map((v) => v * 2 - 1), ...si18.map((v) => v * 2)];
    warnings.push("This is a 9-hole card. The back nine repeats the front, with odd stroke indexes on the front and even on the back.");
  }

  const tees: TeeInfo[] = (raw.tees || []).map((t, i) => {
    const r = Number(t?.course_rating), s = Number(t?.slope), l = Number(t?.length);
    return {
      name: (t?.name || `Tee ${i + 1}`).toString().slice(0, 30),
      rating: r >= 55 && r <= 85 ? Math.round(r * 10) / 10 : null,
      slope: Number.isInteger(s) && s >= 55 && s <= 155 ? s : null,
      length: Number.isInteger(l) && l > 1000 && l < 9000 ? l : null,
    };
  });

  (raw.unreadable || []).slice(0, 5).forEach((u) => { if (u && typeof u === "string") warnings.push(u.slice(0, 160)); });

  const ladiesPar = Array.isArray(raw.ladies_par) && raw.ladies_par.some((v) => v != null) ? ints(raw.ladies_par, holes, 3, 6).map((v) => v ?? 4) : null;
  const ladiesSi = Array.isArray(raw.ladies_stroke_index) && raw.ladies_stroke_index.some((v) => v != null) ? ints(raw.ladies_stroke_index, holes, 1, 18).map((v, i) => v ?? si18[i]) : null;

  const conf = raw.confidence === "high" || raw.confidence === "low" ? raw.confidence : "medium";
  return {
    name: (raw.course_name || "").toString().trim().slice(0, 80),
    holes, par: par18, si: si18, tees,
    ladies: { par: ladiesPar, si: ladiesSi },
    lengths: lengths && holes === 9 ? [...lengths, ...lengths] : lengths,
    siEstimated,
    confidence: warnings.length && conf === "high" ? "medium" : conf,
    warnings,
  };
}
