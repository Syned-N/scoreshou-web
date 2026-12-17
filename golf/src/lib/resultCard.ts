/** Draws the end-of-round result as a picture for the group chat (1080 wide, square up to 4:5, dark card). */
export interface CardData {
  round: string; course: string; date: string; players: number;
  rows: { name: string; net: number }[];   // sorted, best first
  notes: string[];                          // e.g. "Wei Jie buys lunch for Samuel."
  final: boolean;
}

const W = 1080, H = 1350, PAD = 84;
const C = { bg: "#0B1210", card: "#12201A", edge: "#2F7D57", line: "#2C3A33", ink: "#F1F5F2", dim: "#A9B7AF", go: "#3DDC8C", pos: "#5BE3A0", neg: "#FF8A80", mint: "#9FE8C2", prizeBg: "#2A2440", prize: "#CFC4FF" };
const UI = 'Barlow, system-ui, -apple-system, "Segoe UI", sans-serif', NUM = '"Barlow Condensed", "Arial Narrow", Barlow, sans-serif';

const money = (v: number) => (v > 0 ? "+" : v < 0 ? "−" : "") + "$" + (Math.round(Math.abs(v) * 100) / 100).toLocaleString();

let keeper: Promise<HTMLImageElement | null> | null = null;
/** The Keeper app icon, loaded once; null if it can't load (the old drawn mark is used then). */
function keeperIcon() {
  return (keeper ||= new Promise((ok) => { const im = new Image(); im.onload = () => ok(im); im.onerror = () => ok(null); im.src = "/icon-512.png"; }));
}

/** The mark at (x, y), size s: the Keeper icon with rounded corners. */
async function mark(ctx: CanvasRenderingContext2D, x: number, y: number, s: number) {
  const im = await keeperIcon();
  if (!im) { shou(ctx, x, y - 4, s / 64); return; }
  ctx.save(); ctx.beginPath(); ctx.roundRect(x, y, s, s, s * 0.22); ctx.clip(); ctx.drawImage(im, x, y, s, s); ctx.restore();
}

function shou(ctx: CanvasRenderingContext2D, x: number, y: number, k: number) {
  ctx.save(); ctx.translate(x, y); ctx.scale(k, k);
  const fill = (d: string, c: string) => { ctx.fillStyle = c; ctx.fill(new Path2D(d)); };
  ctx.strokeStyle = C.ink; ctx.lineWidth = 3; ctx.lineCap = "round"; ctx.stroke(new Path2D("M52 4v64"));
  fill("M52 5l11 5-11 5z", "#FF8A4C"); fill("M27 15l5-11 5 11z", "#FF8A4C");
  fill("M14 26L9 10l12 7h22l12-7-5 16v9L32 46 14 35z", C.go);
  fill("M17 28l11 4v4H17zM47 28l-11 4v4h11z", "#06140C");
  fill("M17 49h30l5 19H12z", "#1E8F5C");
  fill("M10 47l12-2-5 12zM54 47l-12-2 5 12z", C.go);
  ctx.strokeStyle = C.go; ctx.lineJoin = "round"; ctx.stroke(new Path2D("M26 49l6 9 6-9"));
  ctx.lineWidth = 6; ctx.stroke(new Path2D("M46 56l6-6"));
  ctx.restore();
}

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
  try { await Promise.all([document.fonts.load(`700 40px Barlow`), document.fonts.load(`700 40px "Barlow Condensed"`)]); } catch { /* fall back to system fonts */ }
  const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
  const ctx = cv.getContext("2d")!;
  ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, H);
  ctx.textBaseline = "alphabetic";
  const inner = W - PAD * 2;

  // header
  await mark(ctx, PAD, 70, 88);
  ctx.fillStyle = C.ink; ctx.font = `700 52px ${UI}`; ctx.fillText("GolfShou", PAD + 104, 140);
  ctx.fillStyle = C.dim; ctx.font = `500 34px ${UI}`; ctx.textAlign = "right"; ctx.fillText(d.date, W - PAD, 136); ctx.textAlign = "left";

  ctx.fillStyle = C.ink; ctx.font = `700 68px ${UI}`; ctx.fillText(fit(ctx, d.round, inner), PAD, 270);
  ctx.fillStyle = C.dim; ctx.font = `500 36px ${UI}`; ctx.fillText(fit(ctx, `${d.course} · ${d.players} players`, inner), PAD, 324);

  // winner block
  let y = 372;
  const top = d.rows[0];
  ctx.shadowColor = "#3DDC8C55"; ctx.shadowBlur = 60;
  ctx.fillStyle = C.card; ctx.beginPath(); ctx.roundRect(PAD, y, inner, 230, 40); ctx.fill();
  ctx.shadowBlur = 0; ctx.strokeStyle = C.edge; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = C.mint; ctx.font = `600 30px ${UI}`;
  ctx.fillText(top && top.net > 0 ? (d.final ? "TOP OF THE TABLE" : "LEADING SO FAR") : "ALL SQUARE", PAD + 40, y + 66);
  if (top) {
    ctx.fillStyle = C.go; ctx.font = `700 132px ${NUM}`; ctx.textAlign = "right";
    const amt = top.net !== 0 ? money(top.net) : "$0";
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
    ctx.fillStyle = r.net > 0 ? C.pos : r.net < 0 ? C.neg : C.dim; ctx.font = `700 60px ${NUM}`; ctx.textAlign = "right";
    const a = r.net !== 0 ? money(r.net) : "$0"; ctx.fillText(a, W - PAD, ry + 62); const aw = ctx.measureText(a).width; ctx.textAlign = "left";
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
