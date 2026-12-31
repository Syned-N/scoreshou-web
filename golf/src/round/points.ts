import { gameFlows, gamePlayers, skinsResult, type GameRow, type SkinsConfig } from "../engine";
import type { RoundData } from "./RoundPage";

// Adapt legacy game configurations for display without using financial amounts as points.
export function pointGame<T extends GameRow>(game: T): T {
  const config = { ...game.config, prize: undefined, prizeRule: undefined };
  if ("stakes" in config) {
    const { front, back, overall } = config.stakes;
    config.stakes = { front: Number(front > 0), back: Number(back > 0), overall: Number(overall > 0) };
  } else if ("birdie" in config) {
    config.birdie = Number(config.birdie > 0);
    config.eagle = config.eagle > 0 ? 2 : 0;
  } else config.stake = 1;
  return { ...game, config };
}

export const names = {
  match: "Nassau", target: "Targets", skins: "Skins", vegas: "Vegas", bonus: "Birdies",
  stableford: "Stableford", stroke: "Net medal", sixes: "Sixes", split: "6-Point Split",
};

export function signed(n: number) {
  return (n > 0 ? "+" : n < 0 ? "−" : "") + Number(Math.abs(n).toFixed(2));
}

export function carries(d: RoundData, config: SkinsConfig) {
  const last = skinsResult(config, d.lite, d.course!, d.scores).seq.filter(h => h.status !== "pending").pop();
  return last?.status === "carry" ? last.value : 0;
}

export function opponentRows(d: RoundData) {
  const games = d.games.map(g => ({
    name: names[g.type], ids: gamePlayers(g),
    flows: gameFlows(pointGame(g), d.lite, d.course!, d.scores, d.nameOf),
  }));
  return d.players.flatMap((a, i) => d.players.slice(i + 1).map(b => {
    const parts = games.filter(g => g.ids.includes(a.id) && g.ids.includes(b.id)).map(g => ({
      name: g.name,
      value: g.flows.reduce((sum, f) => sum + (f.to === a.id && f.from === b.id ? f.amount :
        f.from === a.id && f.to === b.id ? -f.amount : 0), 0),
    }));
    return { id: a.id + ":" + b.id, label: a.name + " v " + b.name, parts,
      total: parts.reduce((n, part) => n + part.value, 0) };
  }));
}
