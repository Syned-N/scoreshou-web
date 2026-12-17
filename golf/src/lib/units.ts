import type { LengthUnit } from "../engine/money";

/** Metres or yards for course lengths, saved on this phone. Default from the phone's region (US, UK, Liberia, Myanmar use yards for golf). */
const KEY = "gs_unit";
export function getUnit(): LengthUnit {
  try { const u = localStorage.getItem(KEY); if (u === "m" || u === "yd") return u; } catch { /* storage blocked */ }
  return /-(US|GB|LR|MM)\b/.test(navigator.language) ? "yd" : "m";
}
export function saveUnit(u: LengthUnit) { try { localStorage.setItem(KEY, u); } catch { /* storage blocked */ } }
