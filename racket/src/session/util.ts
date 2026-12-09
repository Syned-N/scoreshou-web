import { replay, outcomeOf, scoreLine, type Outcome } from "../engine/rally";
import type { Finished } from "../engine/session";
import type { Match } from "../lib/types";

/** The finished result of a match, whether scored live or typed in. */
export function resultOf(m: Match): Outcome | null {
  if (m.result) return m.result;
  return outcomeOf(m.rules, replay(m.rules, m.log, m.first_server));
}

export function finished(m: Match): Finished | null {
  const r = m.status === "done" ? resultOf(m) : null;
  if (!r) return null;
  return { a: m.team_a, b: m.team_b, winner: r.winner, unitsA: r.won.A, unitsB: r.won.B, pointsA: r.points.A, pointsB: r.points.B, stake: m.stake };
}

/** One line for a match card: "11-7" when done, "Game 2 · 5-3" or "Set 1 · 4-2 · 30-15" while live. */
export function statusLine(m: Match): string {
  if (m.status === "done") { const r = resultOf(m); return r ? scoreLine(m.rules, r.units) : "Finished"; }
  if (m.status === "scheduled") return "Not started";
  const st = replay(m.rules, m.log, m.first_server);
  if (m.rules.sport === "pickleball") {
    const g = st.won.A + st.won.B + 1;
    return `${m.rules.games > 1 ? `Game ${g} · ` : ""}${st.cur.a}-${st.cur.b}`;
  }
  const sets = st.done_units.map((u) => `${u.a}-${u.b}`).join(" ");
  return `${sets ? sets + " · " : ""}${st.cur.a}-${st.cur.b} · ${st.call}`;
}
