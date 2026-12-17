import type { GameDb } from "./types";
import type { SkinsConfig } from "../engine";

const isBuggy = (g: Pick<GameDb, "type" | "config">) => g.type === "skins" && ((g.config as SkinsConfig).teams?.length ?? 0) >= 2;

/** The kinds a player tells apart at a glance. Buggy skins and prize games (lunch, drinks…) get their own. */
export type GameKind = "match" | "skins" | "buggy" | "bonus" | "vegas" | "sixes" | "split" | "stableford" | "stroke" | "target" | "lunch";

export function gameKind(g: Pick<GameDb, "type" | "config">): GameKind {
  if (g.config.prize) return "lunch";
  if (isBuggy(g)) return "buggy";
  return g.type;
}

export const KIND_NAME: Record<GameKind, string> = {
  match: "Match play", skins: "Skins", buggy: "Buggy skins", bonus: "Birdies", vegas: "Vegas", sixes: "Sixes", split: "6-Point Split",
  stableford: "Stableford", stroke: "Net medal", target: "Target", lunch: "Lunch",
};

const ICON: Record<GameKind, JSX.Element> = {
  match: <><path d="M4 8h13l-3-3" /><path d="M20 16H7l3 3" /></>,
  skins: <><path d="M7 21V4" /><path d="M7 4l10 4-10 4" /></>,
  buggy: <><path d="M3 15V9h11l3 4h4v2" /><path d="M8 9V5h8" /><circle cx="7" cy="17" r="2" /><circle cx="17" cy="17" r="2" /></>,
  bonus: <path d="M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.4 6.7 19.4l1.2-6L3.4 9.3l6-.7z" />,
  vegas: <><rect x="4" y="4" width="16" height="16" rx="3" /><circle cx="9" cy="9" r="1" /><circle cx="15" cy="15" r="1" /><circle cx="15" cy="9" r="1" /><circle cx="9" cy="15" r="1" /></>,
  sixes: <><path d="M20 12a8 8 0 0 1-13.7 5.6" /><path d="M4 12a8 8 0 0 1 13.7-5.6" /><path d="M18 3v4h-4" /><path d="M6 21v-4h4" /></>,
  split: <><circle cx="12" cy="12" r="8" /><path d="M12 12V4" /><path d="M12 12l6.9 4" /><path d="M12 12l-6.9 4" /></>,
  stableford: <><path d="M5 20V13" /><path d="M12 20V8" /><path d="M19 20V4" /></>,
  stroke: <><circle cx="12" cy="14" r="5" /><path d="M9 9L7 3M15 9l2-6" /></>,
  target: <><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="3" /></>,
  lunch: <><path d="M7 3v8M5 3v5a2 2 0 0 0 4 0V3M7 11v10" /><path d="M17 21V3c-2 1-3 4-3 7h3" /></>,
};

/** "Lunch · Net medal": a prize game names the prize and the game it's scored by. */
export function tagLabel(g: Pick<GameDb, "type" | "config">): string {
  const k = gameKind(g);
  if (k !== "lunch") return KIND_NAME[k];
  const base = isBuggy(g) ? "buggy" : g.type;
  return `${g.config.prize} · ${KIND_NAME[base]}`;
}

/** Colour-coded tag for a game type. size: full (icon + name), mini (smaller, for tight rows), icon (badge only). */
export default function GameTag({ g, kind, size = "full", label }: { g?: Pick<GameDb, "type" | "config">; kind?: GameKind; size?: "full" | "mini" | "icon"; label?: string }) {
  const k = kind ?? gameKind(g!);
  const text = label ?? (k === "lunch" && g?.config.prize ? g.config.prize : KIND_NAME[k]);
  return (
    <span className={`gtag g-${k} ${size === "full" ? "" : size}`} title={size === "icon" ? text : undefined}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICON[k]}</svg>
      {size === "icon" ? <span className="sr">{text}</span> : text}
    </span>
  );
}
