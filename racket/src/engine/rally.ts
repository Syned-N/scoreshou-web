// RacketShou scoring engine: pickleball and padel. Pure functions.
// A live match is stored as the list of rally winners ("A"/"B"); everything else is replayed from it,
// so undo is exact and two phones can never disagree about the score.

export type Side = "A" | "B";
export const other = (s: Side): Side => (s === "A" ? "B" : "A");

export interface PickleRules {
  sport: "pickleball";
  scoring: "sideout" | "rally";
  to: number;        // 11, 15 or 21
  winBy: 1 | 2;
  games: 1 | 3 | 5;  // best of
  doubles: boolean;
}

export interface PadelRules {
  sport: "padel";
  deuce: "golden" | "advantage";
  sets: 1 | 3;        // best of
  finalSet: "set" | "super"; // third set played out, or a super tie-break to 10
}

export type Rules = PickleRules | PadelRules;

export const DEFAULT_PICKLE: PickleRules = { sport: "pickleball", scoring: "sideout", to: 11, winBy: 2, games: 1, doubles: true };
export const DEFAULT_PADEL: PadelRules = { sport: "padel", deuce: "golden", sets: 3, finalSet: "set" };

export interface MatchState {
  done: boolean;
  winner: Side | null;
  /** Completed games (pickleball: points; padel: games in each set, or tie-break points for a super tie-break). */
  done_units: { a: number; b: number; tb?: { a: number; b: number }; super?: boolean }[];
  won: { A: number; B: number };      // games (pickleball) or sets (padel) won
  /** Current unit in progress. */
  cur: { a: number; b: number };        // pickleball points, or padel games in the current set
  pts?: { a: number; b: number };       // padel points in the current game / tie-break
  tiebreak?: "set" | "super" | null;
  serving: Side;
  serverNum?: 1 | 2;                    // pickleball side-out doubles
  call: string;                         // what the server calls: "4-2-1", "30-15", "Golden point"
  rallies: number;
  points: { A: number; B: number };     // total points won in the match
}

/* ------------------------------------------------------------ pickleball */

function pickleGameOver(r: PickleRules, a: number, b: number): Side | null {
  if (a >= r.to && a - b >= r.winBy) return "A";
  if (b >= r.to && b - a >= r.winBy) return "B";
  return null;
}

function replayPickle(r: PickleRules, log: Side[], first: Side): MatchState {
  const need = Math.ceil(r.games / 2);
  const done_units: MatchState["done_units"] = [];
  const won = { A: 0, B: 0 }, points = { A: 0, B: 0 };
  let a = 0, b = 0;
  let gameFirst = first;
  let serving: Side = first;
  let serverNum: 1 | 2 = 2; // every side-out doubles game starts 0-0-2
  let winner: Side | null = null;
  let n = 0;
  for (const w of log) {
    if (winner) break;
    n++;
    if (r.scoring === "rally") {
      if (w === "A") a++; else b++;
      points[w]++;
      serving = w;
    } else if (w === serving) {
      if (w === "A") a++; else b++;
      points[w]++;
    } else if (r.doubles && serverNum === 1) {
      serverNum = 2;
    } else {
      serving = other(serving);
      serverNum = 1;
    }
    const gw = pickleGameOver(r, a, b);
    if (gw) {
      done_units.push({ a, b });
      won[gw]++;
      if (won[gw] >= need) { winner = gw; break; }
      a = 0; b = 0;
      gameFirst = other(gameFirst);
      serving = gameFirst;
      serverNum = 2;
    }
  }
  const sv = serving === "A" ? a : b, rc = serving === "A" ? b : a;
  const call = winner ? "Game, match" : r.scoring === "sideout" && r.doubles ? `${sv}-${rc}-${serverNum}` : `${sv}-${rc}`;
  return {
    done: !!winner, winner, done_units, won, cur: { a, b }, serving,
    serverNum: r.scoring === "sideout" && r.doubles ? serverNum : undefined,
    call, rallies: n, points,
  };
}

/* ------------------------------------------------------------ padel */

const PT = ["0", "15", "30", "40"];

function replayPadel(r: PadelRules, log: Side[], first: Side): MatchState {
  const need = Math.ceil(r.sets / 2);
  const done_units: MatchState["done_units"] = [];
  const won = { A: 0, B: 0 }, points = { A: 0, B: 0 };
  let g = { a: 0, b: 0 };            // games in set
  let p = { a: 0, b: 0 };            // points in game or tie-break
  let tb = null as "set" | "super" | null;
  let gameServer: Side = first;      // who serves the current game
  let tbFirst: Side = first;         // who served the first point of the tie-break
  let winner: Side | null = null;
  let n = 0;

  const startSet = () => {
    g = { a: 0, b: 0 }; p = { a: 0, b: 0 }; tb = null;
    if (r.sets === 3 && r.finalSet === "super" && won.A === 1 && won.B === 1) { tb = "super"; tbFirst = gameServer; }
  };
  const winSet = (s: Side, unit: MatchState["done_units"][number]) => {
    done_units.push(unit);
    won[s]++;
    if (won[s] >= need) winner = s; else startSet();
  };

  for (const w of log) {
    if (winner) break;
    n++;
    points[w]++;
    if (w === "A") p.a++; else p.b++;
    const pw = w === "A" ? p.a : p.b, pl = w === "A" ? p.b : p.a;
    if (tb) {
      const target = tb === "super" ? 10 : 7;
      if (pw >= target && pw - pl >= 2) {
        if (tb === "super") {
          const unit = { a: w === "A" ? 1 : 0, b: w === "B" ? 1 : 0, tb: { ...p }, super: true };
          gameServer = other(tbFirst);
          winSet(w, unit);
        } else {
          if (w === "A") g.a++; else g.b++;
          const unit = { a: g.a, b: g.b, tb: { ...p } };
          gameServer = other(tbFirst);   // the side that received first in the tie-break serves next
          winSet(w, unit);
        }
      }
      continue;
    }
    if (pw >= 4 && (pw - pl >= 2 || r.deuce === "golden")) {
      p = { a: 0, b: 0 };
      if (w === "A") g.a++; else g.b++;
      gameServer = other(gameServer);
      const gw = w === "A" ? g.a : g.b, gl = w === "A" ? g.b : g.a;
      if ((gw >= 6 && gw - gl >= 2) || gw === 7) winSet(w, { a: g.a, b: g.b });
      else if (g.a === 6 && g.b === 6) { tb = "set"; tbFirst = gameServer; }
    }
  }

  // Who serves now, and the call.
  let serving = gameServer, call: string;
  if (winner) call = "Game, set, match";
  else if (tb) {
    const k = p.a + p.b; // points played in the tie-break
    serving = k === 0 ? tbFirst : Math.floor((k - 1) / 2) % 2 === 0 ? other(tbFirst) : tbFirst;
    const sv = serving === "A" ? p.a : p.b, rc = serving === "A" ? p.b : p.a;
    call = `${tb === "super" ? "Super tie-break" : "Tie-break"} ${sv}-${rc}`;
  } else {
    const sv = serving === "A" ? p.a : p.b, rc = serving === "A" ? p.b : p.a;
    if (sv >= 3 && rc >= 3) call = sv === rc ? (r.deuce === "golden" ? "Golden point" : "Deuce") : sv > rc ? "Advantage server" : "Advantage receiver";
    else call = `${PT[sv]}-${PT[rc]}`;
  }
  return { done: !!winner, winner, done_units, won, cur: { ...g }, pts: { ...p }, tiebreak: tb, serving, call, rallies: n, points };
}

export function replay(rules: Rules, log: Side[], first: Side = "A"): MatchState {
  return rules.sport === "pickleball" ? replayPickle(rules, log, first) : replayPadel(rules, log, first);
}

/** Padel point label for one side ("0", "15", "30", "40", "AD"). */
export function padelPointLabel(rules: PadelRules, mine: number, theirs: number): string {
  if (mine >= 3 && theirs >= 3) return mine > theirs && rules.deuce === "advantage" ? "AD" : "40";
  return PT[Math.min(mine, 3)];
}

/* ------------------------------------------------------------ typed-in results */

export interface Outcome {
  winner: Side;
  units: { a: number; b: number }[]; // games (pickleball) or sets (padel), as entered
  won: { A: number; B: number };
  points: { A: number; B: number }; // pickleball points, padel games (used for standings tie-breaks)
}

/** Check a typed-in score like [[11,7],[9,11],[11,5]] or [[6,4],[7,6]] and work out who won. Returns an error message if it can't be right. */
export function checkResult(rules: Rules, units: { a: number; b: number }[]): Outcome | string {
  if (!units.length) return "Enter at least one game.";
  const need = rules.sport === "pickleball" ? Math.ceil(rules.games / 2) : Math.ceil(rules.sets / 2);
  const won = { A: 0, B: 0 }, points = { A: 0, B: 0 };
  for (let i = 0; i < units.length; i++) {
    const { a, b } = units[i];
    if (![a, b].every((x) => Number.isInteger(x) && x >= 0 && x <= 99)) return `Game ${i + 1}: whole numbers only.`;
    if (a === b) return `${rules.sport === "padel" ? "Set" : "Game"} ${i + 1} can't be a tie.`;
    if (won.A >= need || won.B >= need) return "The match was already won before the last entry.";
    const w: Side = a > b ? "A" : "B";
    const hi = Math.max(a, b), lo = Math.min(a, b);
    if (rules.sport === "pickleball") {
      if (hi < rules.to) return `Game ${i + 1}: the winner needs at least ${rules.to}.`;
      if (hi - lo < rules.winBy) return `Game ${i + 1}: must be won by ${rules.winBy}.`;
      if (rules.winBy === 2 && hi > rules.to && hi - lo !== 2) return `Game ${i + 1}: past ${rules.to}, the winner leads by exactly 2.`;
      points.A += a; points.B += b;
    } else {
      const superTb = rules.sets === 3 && rules.finalSet === "super" && i === 2;
      if (superTb) {
        if (hi < 10 || hi - lo < 2 || (hi > 10 && hi - lo !== 2)) return "Super tie-break: first to 10, win by 2.";
      } else if (!((hi === 6 && lo <= 4) || (hi === 7 && (lo === 5 || lo === 6)))) {
        return `Set ${i + 1}: should be 6-0 to 6-4, 7-5 or 7-6.`;
      } else { points.A += a; points.B += b; }
    }
    won[w]++;
  }
  if (won.A < need && won.B < need) return `Not finished: someone needs ${need} ${rules.sport === "padel" ? "set" : "game"}${need > 1 ? "s" : ""}.`;
  return { winner: won.A > won.B ? "A" : "B", units, won, points };
}

/** The outcome of a live match that has finished. */
export function outcomeOf(rules: Rules, st: MatchState): Outcome | null {
  if (!st.done || !st.winner) return null;
  const points = rules.sport === "pickleball" ? { ...st.points } : st.done_units.reduce((t, u) => (u.super ? t : { A: t.A + u.a, B: t.B + u.b }), { A: 0, B: 0 });
  return { winner: st.winner, units: st.done_units.map((u) => (u.super && u.tb ? { a: u.tb.a, b: u.tb.b } : { a: u.a, b: u.b })), won: { ...st.won }, points };
}

/** "11-7, 9-11, 11-5" or "6-4 7-6(5)". */
export function scoreLine(rules: Rules, units: { a: number; b: number; tb?: { a: number; b: number } }[]): string {
  if (rules.sport === "pickleball") return units.map((u) => `${u.a}-${u.b}`).join(", ");
  return units.map((u) => (u.tb && u.a + u.b === 13 ? `${u.a}-${u.b}(${Math.min(u.tb.a, u.tb.b)})` : `${u.a}-${u.b}`)).join("  ");
}

export function rulesText(r: Rules): string {
  if (r.sport === "pickleball") {
    return `${r.scoring === "sideout" ? "Side-out" : "Rally"} scoring · to ${r.to}, win by ${r.winBy} · ${r.games === 1 ? "1 game" : `best of ${r.games}`} · ${r.doubles ? "doubles" : "singles"}`;
  }
  return `${r.deuce === "golden" ? "Golden point" : "Advantage"} · ${r.sets === 1 ? "1 set" : "best of 3 sets"}${r.sets === 3 ? (r.finalSet === "super" ? ", super tie-break decider" : "") : ""} · tie-break at 6-6`;
}
