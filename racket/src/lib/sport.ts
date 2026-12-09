import type { Rules } from "../engine/rally";
import { DEFAULT_PADEL, DEFAULT_PICKLE } from "../engine/rally";

export type Sport = "pickleball" | "padel";

/** pickleshou.com opens pickleball, padelshou.com opens padel. Elsewhere (local testing) ?sport= decides, remembered on the phone. */
export function currentSport(): Sport {
  const h = location.hostname;
  if (h.includes("padel")) return "padel";
  if (h.includes("pickle")) return "pickleball";
  try {
    const q = new URLSearchParams(location.search).get("sport");
    if (q === "padel" || q === "pickleball") localStorage.setItem("rs_sport", q);
    return (localStorage.getItem("rs_sport") as Sport) || "pickleball";
  } catch { return "pickleball"; }
}

export const SPORT = currentSport();
export const BRAND = SPORT === "padel" ? { name: "PadelShou", a: "Padel", b: "Shou", noun: "padel" } : { name: "PickleShou", a: "Pickle", b: "Shou", noun: "pickleball" };
export const defaultRules = (s: Sport): Rules => (s === "padel" ? { ...DEFAULT_PADEL } : { ...DEFAULT_PICKLE });
export const sportName = (s: string) => (s === "padel" ? "Padel" : "Pickleball");
