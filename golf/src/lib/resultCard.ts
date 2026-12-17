import { signedMoney } from "../engine/money";
/** Draws the end-of-round result as a picture for the group chat (1080 wide, square up to 4:5, dark card). */
export interface CardData {
  round: string; course: string; date: string; players: number;
  rows: { name: string; net: number }[];   // sorted, best first
  notes: string[];                          // e.g. "Wei Jie buys lunch for Samuel."
  final: boolean;
  currency?: string;                        // ISO code, e.g. "SGD"; amounts are shown with it
}

const W = 1080, H = 1350, PAD = 84;
const C = {
  bg: "#10382B", card: "#10382B", edge: "#B89A5E", line: "#B89A5E",
  ink: "#F6F5EF", dim: "#F6F5EF", pos: "#9AD8B1", neg: "#FF9BA2",
  mint: "#B89A5E", prizeBg: "#0E6B45", prize: "#F6F5EF",
};
const UI = 'Inter, system-ui, -apple-system, "Segoe UI", sans-serif', NUM = UI;

let CUR = "SGD";
const resultColor = (v: number) => v > 0 ? C.pos : v < 0 ? C.neg : C.dim;
const money = (v: number) => signedMoney(v, CUR);

function fit(ctx: CanvasRenderingContext2D, text: string, max: number): string {
  if (ctx.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(t + "…").width > max) t = t.slice(0, -1);
  return t + "…";
}

function wrap(ctx: CanvasRenderingContext2D, text: string, max: number): string[] {
  const out: string[] = []; let line = "";
  text.split(/\s+/).forEach((w) => {
    const t = line ? `${line} ${w}` : w;
    if (ctx.measureText(t).width > max && line) { out.push(line); line = w; } else line = t;
  });
  if (line) out.push(line);
  return out;
}

export async function drawResultCard(d: CardData): Promise<Blob> {
  CUR = d.currency || "SGD";
  try { await Promise.all([document.fonts.load(`700 40px Inter`), document.fonts.load(`600 40px Inter`), document.fonts.load('italic 700 68px "Cormorant Garamond"')]); } catch { /* fall back to system fonts */ }
  const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
  const ctx = cv.getContext("2d")!;
  ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, H);
  ctx.textBaseline = "alphabetic";
  const inner = W - PAD * 2;

  // Financial summaries use the pin alone, never the Keeper.
  ctx.font = 'italic 700 68px "Cormorant Garamond", Georgia, serif';
  const pinX = PAD + ctx.measureText("GolfShou").width / 2;
  ctx.strokeStyle = C.edge;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(pinX, 56);
  ctx.lineTo(pinX, 90);
  ctx.stroke();
  ctx.fillStyle = "#B89A5E";
  ctx.fill(new Path2D(`M${pinX + 1} 56l20 7-20 7z`));
  ctx.fillStyle = C.edge;
  ctx.fillText("GolfShou", PAD, 146);
  ctx.fillStyle = C.dim; ctx.font = `500 34px ${UI}`; ctx.textAlign = "right"; ctx.fillText(d.date, W - PAD, 136); ctx.textAlign = "left";

  ctx.fillStyle = C.ink; ctx.font = `700 68px ${UI}`; ctx.fillText(fit(ctx, d.round, inner), PAD, 270);
  ctx.fillStyle = C.dim; ctx.font = `500 36px ${UI}`; ctx.fillText(fit(ctx, `${d.course} · ${d.players} players`, inner), PAD, 324);

  // winner block
  let y = 372;
  const top = d.rows[0];
  ctx.fillStyle = C.card; ctx.beginPath(); ctx.roundRect(PAD, y, inner, 230, 40); ctx.fill();
  ctx.strokeStyle = C.edge; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = C.mint; ctx.font = `600 30px ${UI}`;
  ctx.fillText(top && top.net > 0 ? (d.final ? "TOP OF THE TABLE" : "LEADING SO FAR") : "ALL SQUARE", PAD + 40, y + 66);
  if (top) {
    ctx.fillStyle = resultColor(top.net); ctx.font = `700 132px ${NUM}`; ctx.textAlign = "right";
    const amt = money(top.net);
    ctx.fillText(amt, W - PAD - 40, y + 186);
    const aw = ctx.measureText(amt).width; ctx.textAlign = "left";
    ctx.fillStyle = C.ink; ctx.font = `700 76px ${UI}`; ctx.fillText(fit(ctx, top.name, inner - 120 - aw), PAD + 40, y + 176);
  }
  y += 230 + 30;

  // the rest
  const rest = d.rows.slice(1), maxRows = d.notes.length ? 6 : 8;
  rest.slice(0, maxRows).forEach((r, i) => {
    const ry = y + i * 84;
    ctx.strokeStyle = C.line; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(PAD, ry); ctx.lineTo(W - PAD, ry); ctx.stroke();
    ctx.fillStyle = C.dim; ctx.font = `700 34px ${UI}`; ctx.fillText(String(i + 2), PAD, ry + 56);
    ctx.fillStyle = resultColor(r.net); ctx.font = `700 60px ${NUM}`; ctx.textAlign = "right";
    const a = money(r.net); ctx.fillText(a, W - PAD, ry + 62); const aw = ctx.measureText(a).width; ctx.textAlign = "left";
    ctx.fillStyle = C.ink; ctx.font = `600 44px ${UI}`; ctx.fillText(fit(ctx, r.name, inner - 90 - aw), PAD + 56, ry + 58);
  });
  y += Math.min(rest.length, maxRows) * 84;
  if (rest.length > maxRows) { ctx.fillStyle = C.dim; ctx.font = `500 32px ${UI}`; ctx.fillText(`and ${rest.length - maxRows} more`, PAD + 56, y + 44); y += 60; }
  y += 26;

  // notes (lunch and the like)
  ctx.font = `600 38px ${UI}`;
  d.notes.slice(0, 2).forEach((n) => {
    const lines = wrap(ctx, n, inner - 72).slice(0, 2), h = 44 + lines.length * 48;
    if (y + h > H - 130) return;
    ctx.fillStyle = C.prizeBg; ctx.beginPath(); ctx.roundRect(PAD, y, inner, h, 26); ctx.fill();
    ctx.fillStyle = C.prize; lines.forEach((l, k) => ctx.fillText(l, PAD + 36, y + 58 + k * 48));
    y += h + 16;
  });

  // Trim the card to its content (never shorter than a square), then sign it.
  const h2 = Math.min(H, Math.max(W, Math.round(y) + 140));
  const out = document.createElement("canvas"); out.width = W; out.height = h2;
  const o = out.getContext("2d")!;
  o.drawImage(cv, 0, 0);
  o.fillStyle = C.mint; o.font = `600 36px ${UI}`; o.textAlign = "center"; o.fillText("golfshou.com", W / 2, h2 - 60);
  return new Promise((ok, bad) => out.toBlob((b) => (b ? ok(b) : bad(new Error("Couldn't make the picture."))), "image/png"));
}

/** The same result, framed for an Instagram Story (1080 × 1920): the card centred on GolfShou green. */
export async function drawStoryCard(d: CardData): Promise<Blob> {
  const card = await createImageBitmap(await drawResultCard(d));
  const SW = 1080, SH = 1920, M = 60;
  const cv = document.createElement("canvas"); cv.width = SW; cv.height = SH;
  const ctx = cv.getContext("2d")!;
  const g = ctx.createLinearGradient(0, 0, 0, SH); g.addColorStop(0, "#10382B"); g.addColorStop(1, "#0A281F");
  ctx.fillStyle = g; ctx.fillRect(0, 0, SW, SH);
  // Leave the top and bottom clear for Instagram's own buttons.
  const w = SW - M * 2, h = Math.round(card.height * (w / card.width));
  const y = Math.max(250, Math.round((SH - h) / 2));
  ctx.save(); ctx.beginPath(); ctx.roundRect(M, y, w, h, 44); ctx.clip();
  ctx.drawImage(card, M, y, w, h); ctx.restore();
  ctx.fillStyle = "#CFE3D7"; ctx.font = `600 40px ${UI}`; ctx.textAlign = "center";
  ctx.fillText(d.final ? "Final result" : "Result so far", SW / 2, y - 44);
  return new Promise((ok, bad) => cv.toBlob((b) => (b ? ok(b) : bad(new Error("Couldn't make the picture."))), "image/png"));
}
