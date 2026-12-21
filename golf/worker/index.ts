/// <reference types="@cloudflare/workers-types" />
/**
 * GolfShou API: Cloudflare Worker + D1.
 * Everything under /api/* lands here; every other path is the React app (static assets).
 *
 * Identity: each phone holds a random secret token. The database keeps only its SHA-256 hash.
 * Permissions mirror the original TeeLedger rules:
 *   - only players in a round (or its organiser) can see it
 *   - anyone in a live round can enter scores and add games
 *   - the organiser manages players, finishes and reopens the round
 *   - payers mark transfers paid, payees confirm them
 * Every change bumps rounds.rev so phones can poll cheaply for "anything new?".
 */

import { SCORECARD_PROMPT, SCORECARD_TOOL, normaliseScorecard, type RawCard } from "../src/engine/scorecard";

/** ANTHROPIC_API_KEY is a Worker secret. Without it, scorecard scan says it isn't switched on. SCAN_MODEL overrides the model. */
import { verifyIdToken, verifyFacebook, AuthError, GOOGLE, APPLE, type Fetcher as UrlGet, type Identity } from "./oidc";
import { netMismatch, settleRound, type Course, type GameRow, type PlayerLite, type Scores } from "../src/engine";
import { currencyOr, isCurrency, isPayMethod, safeLink, type PayMethod } from "../src/engine/money";

export interface Env {
  DB: D1Database; ASSETS: Fetcher; ANTHROPIC_API_KEY?: string; anthropic_api_key?: string; SCAN_MODEL?: string; SCAN_DAILY_CAP?: string; STAGE?: string;
  // Sign-in providers. Each one is off until its id (and, for Facebook, its secret) is set.
  GOOGLE_CLIENT_ID?: string; APPLE_SERVICES_ID?: string; FACEBOOK_APP_ID?: string; FACEBOOK_APP_SECRET?: string;
  // Local testing only: a JSON key set used in place of Google's and Apple's, honoured only on localhost.
  DEV_JWKS_JSON?: string;
}
const scanKey = (env: Env) => (env.ANTHROPIC_API_KEY || env.anthropic_api_key || "").trim();

class HttpError extends Error { constructor(public status: number, msg: string, public detail?: string) { super(msg); } }
const fail = (status: number, msg: string): never => { throw new HttpError(status, msg); };

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

const now = () => new Date().toISOString();
const uuid = () => crypto.randomUUID();

async function sha256(s: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function randomString(len: number, alphabet: string): string {
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  return [...bytes].map((b) => alphabet[b % alphabet.length]).join("");
}
const CODE_ALPHA = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I
const TOKEN_ALPHA = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

/* ------------------------------------------------------------------ schema */

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (
     id TEXT PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE,
     display_name TEXT NOT NULL, handicap REAL, paynow TEXT, created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS rounds (
     id TEXT PRIMARY KEY, name TEXT NOT NULL, played_on TEXT NOT NULL, course_name TEXT NOT NULL,
     par TEXT NOT NULL, si TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'live',
     invite_code TEXT NOT NULL UNIQUE, created_by TEXT NOT NULL, created_at TEXT NOT NULL,
     tee_name TEXT, course_rating REAL, slope INTEGER, course_id TEXT, rev INTEGER NOT NULL DEFAULT 1)`,
  `CREATE TABLE IF NOT EXISTS round_players (
     id TEXT PRIMARY KEY, round_id TEXT NOT NULL, user_id TEXT, name TEXT NOT NULL,
     handicap REAL NOT NULL DEFAULT 0, flight INTEGER NOT NULL DEFAULT 1, paynow TEXT, created_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS rp_round ON round_players (round_id)`,
  `CREATE INDEX IF NOT EXISTS rp_user ON round_players (user_id)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS rp_round_user ON round_players (round_id, user_id) WHERE user_id IS NOT NULL`,
  `CREATE TABLE IF NOT EXISTS scores (
     player_id TEXT NOT NULL, round_id TEXT NOT NULL, hole INTEGER NOT NULL, strokes INTEGER NOT NULL,
     updated_by TEXT, updated_at TEXT NOT NULL, PRIMARY KEY (player_id, hole))`,
  `CREATE INDEX IF NOT EXISTS scores_round ON scores (round_id)`,
  `CREATE TABLE IF NOT EXISTS games (
     id TEXT PRIMARY KEY, round_id TEXT NOT NULL, type TEXT NOT NULL, config TEXT NOT NULL,
     created_by TEXT NOT NULL, created_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS games_round ON games (round_id)`,
  `CREATE TABLE IF NOT EXISTS payments (
     id TEXT PRIMARY KEY, round_id TEXT NOT NULL, from_player TEXT NOT NULL, to_player TEXT NOT NULL,
     amount REAL NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
     paid_by TEXT, paid_at TEXT, confirmed_by TEXT, confirmed_at TEXT, created_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS payments_round ON payments (round_id)`,
  `CREATE TABLE IF NOT EXISTS courses (
     id TEXT PRIMARY KEY, name TEXT NOT NULL, par TEXT NOT NULL, si TEXT NOT NULL, holes INTEGER NOT NULL DEFAULT 18,
     tees TEXT NOT NULL DEFAULT '[]', source TEXT NOT NULL DEFAULT 'manual', created_by TEXT, created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS scans (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, created_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS scans_user ON scans (user_id, created_at)`,
  // Extra sign-ins for the same person, e.g. the iPhone Home Screen app, which can't see Safari's storage.
  `CREATE TABLE IF NOT EXISTS devices (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS install_codes (code_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at TEXT NOT NULL)`,
  // Outcome of games played for something other than money (lunch and the like), saved when a round is finished.
  `CREATE TABLE IF NOT EXISTS prizes (id TEXT PRIMARY KEY, round_id TEXT NOT NULL, prize TEXT NOT NULL, buyers TEXT NOT NULL DEFAULT '[]', winners TEXT NOT NULL DEFAULT '[]', created_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS prizes_round ON prizes (round_id)`,
  // Google / Apple / Facebook accounts linked to a GolfShou player. Only the provider's account id is kept.
  `CREATE TABLE IF NOT EXISTS identities (provider TEXT NOT NULL, subject TEXT NOT NULL, user_id TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY (provider, subject))`,
  `CREATE INDEX IF NOT EXISTS identities_user ON identities (user_id)`,
  // One-time numbers sent with each Google / Apple sign-in, so a captured token can't be replayed.
  `CREATE TABLE IF NOT EXISTS auth_nonces (nonce_hash TEXT PRIMARY KEY, expires_at TEXT NOT NULL)`,
];

let schemaReady: Promise<unknown> | null = null;
function ensureSchema(db: D1Database) {
  if (!schemaReady) schemaReady = db.batch(SCHEMA.map((s) => db.prepare(s)))
    // Columns added after launch. "duplicate column" means it's already there.
    .then(() => db.prepare("ALTER TABLE rounds ADD COLUMN start_hole INTEGER NOT NULL DEFAULT 1").run().catch(() => null))
    .then(() => db.prepare("ALTER TABLE scans ADD COLUMN ip TEXT").run().catch(() => null))
    // Rounds outside Singapore: the round's currency, and how each player is paid (PayNow, bank, link or cash).
    .then(() => Promise.all([
      "ALTER TABLE rounds ADD COLUMN currency TEXT NOT NULL DEFAULT 'SGD'",
      "ALTER TABLE users ADD COLUMN pay_method TEXT", "ALTER TABLE users ADD COLUMN pay_detail TEXT", "ALTER TABLE users ADD COLUMN home_currency TEXT",
      "ALTER TABLE round_players ADD COLUMN pay_method TEXT", "ALTER TABLE round_players ADD COLUMN pay_detail TEXT",
    ].map((q) => db.prepare(q).run().catch(() => null))))
    .catch((e) => { schemaReady = null; throw e; });
  return schemaReady;
}

/* ------------------------------------------------------------------ validation */

const str = (v: unknown, max: number, field: string, required = true): string | null => {
  if (v == null || (typeof v === "string" && v.trim() === "")) return required ? fail(400, `${field} is required`) : null;
  if (typeof v !== "string") return fail(400, `${field} must be text`);
  return v.trim().slice(0, max);
};
const numOrNull = (v: unknown, lo: number, hi: number): number | null => {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= lo && n <= hi ? n : null;
};
const isPerm18 = (a: number[]) => [...a].sort((x, y) => x - y).every((v, i) => v === i + 1);
function holes18(v: unknown, field: string, kind: "par" | "si"): number[] {
  if (!Array.isArray(v) || v.length !== 18) return fail(400, `${field} needs 18 holes`);
  const a = v.map(Number);
  if (kind === "par" && !a.every((p) => Number.isInteger(p) && p >= 3 && p <= 6)) fail(400, "Par must be 3 to 6 on every hole");
  if (kind === "si" && !isPerm18(a)) fail(400, "Stroke index must use each number 1 to 18 once");
  return a;
}
const GAME_TYPES = new Set(["match", "skins", "stableford", "stroke", "bonus", "target", "vegas", "sixes", "split"]);

/* ------------------------------------------------------------------ data access */

interface User { id: string; display_name: string; handicap: number | null; paynow: string | null; pay_method: PayMethod | null; pay_detail: string | null; home_currency: string | null }
/** How a player is paid. paynow keeps its own column (older rows and the PayNow QR); bank and link details go in pay_detail. */
interface Pay { paynow: string | null; pay_method: PayMethod | null; pay_detail: string | null }
const NO_PAY: Pay = { paynow: null, pay_method: null, pay_detail: null };
/** D-031: GolfShou is money-free. No payment details in or out, no transfers stored, no currency. Old rows stay in D1 untouched until counsel advises. */
const MONEY_FREE = true;
/** Keys that must never leave the server while MONEY_FREE is on. */
const MONEY_KEYS = new Set(["paynow", "pay_method", "pay_detail", "home_currency", "currency", "payments", "my_net", "money", "transfers"]);
function scrub(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(scrub);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v as Record<string, unknown>).filter(([k]) => !MONEY_KEYS.has(k)).map(([k, x]) => [k, scrub(x)]));
  return v;
}
/** Reads pay_method and pay_detail (or an older client's bare paynow) from a request body. undefined = not sent. */
function payIn(b: { pay_method?: unknown; pay_detail?: unknown; paynow?: unknown } | null | undefined): Pay | undefined {
  // Money-free since 21 Dec 2026 (D-031): payment details are no longer taken from any request.
  if (MONEY_FREE) return undefined;
  if (!b || (b.pay_method === undefined && b.paynow === undefined)) return undefined;
  if (b.pay_method === undefined || b.pay_method === null || b.pay_method === "") {
    const pn = str(b.paynow, 20, "PayNow", false);
    return { paynow: pn, pay_method: pn ? "paynow" : null, pay_detail: null };
  }
  if (!isPayMethod(b.pay_method)) fail(400, "Pay by PayNow, bank transfer, payment link or cash");
  const m = b.pay_method as PayMethod;
  if (m === "cash") return { paynow: null, pay_method: m, pay_detail: null };
  if (m === "paynow") { const pn = str(b.pay_detail ?? b.paynow, 20, "PayNow", false); return { paynow: pn, pay_method: m, pay_detail: null }; }
  const d = str(b.pay_detail, 120, m === "bank" ? "Bank details" : "Payment link", false);
  if (m === "link" && d && !safeLink(d)) fail(400, "A payment link must start with https://");
  return { paynow: null, pay_method: m, pay_detail: d };
}
const payOf = (u: Pay): Pay => ({ paynow: u.paynow, pay_method: u.pay_method ?? (u.paynow ? "paynow" : null), pay_detail: u.pay_detail });
interface RoundRow { id: string; created_by: string; status: string; rev: number; invite_code: string }

async function auth(req: Request, env: Env): Promise<User> {
  const h = req.headers.get("authorization") || "";
  const token = h.startsWith("Bearer ") ? h.slice(7).trim() : "";
  if (token.length < 20) fail(401, "Not signed in on this phone");
  const u = await env.DB.prepare(
    "SELECT id, display_name, handicap, paynow, pay_method, pay_detail, home_currency FROM users WHERE token_hash = ?1 OR id = (SELECT user_id FROM devices WHERE token_hash = ?1)")
    .bind(await sha256(token)).first<User>();
  return u ?? fail(401, "This phone's sign-in isn't recognised. Set your name again.");
}

async function roundFor(env: Env, rid: string, me: User): Promise<RoundRow & { member: boolean; owner: boolean }> {
  const r = await env.DB.prepare(
    `SELECT r.id, r.created_by, r.status, r.rev, r.invite_code,
            EXISTS (SELECT 1 FROM round_players p WHERE p.round_id = r.id AND p.user_id = ?) AS member
       FROM rounds r WHERE r.id = ?`).bind(me.id, rid).first<RoundRow & { member: number }>();
  if (!r) fail(404, "Round not found, or you're not in it.");
  const owner = r!.created_by === me.id;
  if (!r!.member && !owner) fail(404, "Round not found, or you're not in it.");
  return { ...r!, member: !!r!.member, owner };
}
const needLive = (r: RoundRow) => { if (r.status !== "live") fail(409, "This round is finished. The organiser can reopen it."); };
const needOwner = (r: { owner: boolean }, what: string) => { if (!r.owner) fail(403, `Only the organiser can ${what}`); };
const bump = (env: Env, rid: string) => env.DB.prepare("UPDATE rounds SET rev = rev + 1 WHERE id = ?").bind(rid);

async function playerIn(env: Env, pid: string) {
  return env.DB.prepare("SELECT * FROM round_players WHERE id = ?").bind(pid).first<{ id: string; round_id: string; user_id: string | null }>();
}

async function roundState(env: Env, rid: string) {
  const [r, p, s, g, pay] = await env.DB.batch([
    env.DB.prepare("SELECT * FROM rounds WHERE id = ?").bind(rid),
    // A linked player's home currency comes from their account (guests have none).
    env.DB.prepare("SELECT rp.*, u.home_currency FROM round_players rp LEFT JOIN users u ON u.id = rp.user_id WHERE rp.round_id = ? ORDER BY rp.flight, rp.created_at, rp.rowid").bind(rid),
    env.DB.prepare("SELECT player_id, hole, strokes FROM scores WHERE round_id = ?").bind(rid),
    env.DB.prepare("SELECT * FROM games WHERE round_id = ? ORDER BY created_at, rowid").bind(rid),
    env.DB.prepare("SELECT * FROM payments WHERE round_id = ? ORDER BY created_at, rowid").bind(rid),
  ]);
  const round = r.results[0] as Record<string, unknown>;
  return {
    rev: round.rev,
    round: { ...round, par: JSON.parse(round.par as string), si: JSON.parse(round.si as string) },
    players: p.results,
    scores: s.results,
    games: (g.results as Record<string, unknown>[]).map((x) => ({ ...x, config: JSON.parse(x.config as string) })),
    payments: pay.results,
  };
}

async function newInviteCode(env: Env): Promise<string> {
  for (let i = 0; i < 8; i++) {
    const c = randomString(6, CODE_ALPHA);
    if (!(await env.DB.prepare("SELECT 1 FROM rounds WHERE invite_code = ?").bind(c).first())) return c;
  }
  return fail(500, "Couldn't make an invite code. Try again.");
}

interface GuestIn { name?: unknown; handicap?: unknown; flight?: unknown; user_id?: unknown; pay_method?: unknown; pay_detail?: unknown; paynow?: unknown }
/** A handicap from the phone: blank is 0; anything else must be a number from -10 to 54. */
const hcpIn = (v: unknown): number => {
  if (v == null || v === "") return 0;
  return numOrNull(v, -10, 54) ?? fail(400, "Handicap must be a number from -10 to 54");
};
const guestRow = (env: Env, rid: string, g: GuestIn, userId: string | null = null, pay: Pay = NO_PAY) =>
  env.DB.prepare("INSERT INTO round_players (id, round_id, user_id, name, handicap, flight, paynow, pay_method, pay_detail, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)")
    .bind(uuid(), rid, userId, str(g.name, 40, "Name"), hcpIn(g.handicap),
      Math.max(1, Math.min(20, Math.round(Number(g.flight) || 1))), pay.paynow, pay.pay_method, pay.pay_detail, now());
/** A guest's own method, as the organiser chose it when adding them; a linked account brings its own. */
const guestPay = (g: GuestIn, uid: string | null, linked: Map<string, Pay>): Pay => (uid ? linked.get(uid) ?? NO_PAY : payIn(g) ?? NO_PAY);

/**
 * Players added with an account: only people the organiser has already played a round with, each once.
 * Returns the account's PayNow for each, so the new row matches what joining by link would give.
 * Never matches by name: the phone must send the account id it got from /api/recent-players.
 */
async function knownAccounts(env: Env, me: User, list: GuestIn[], already: Set<string>): Promise<Map<string, Pay>> {
  const out = new Map<string, Pay>();
  for (const g of list) {
    if (g.user_id == null || g.user_id === "") continue;
    const uid = String(g.user_id);
    if (uid === me.id || already.has(uid) || out.has(uid)) fail(409, `${String(g.name || "That player")} is already in this round`);
    const ok = await env.DB.prepare(
      "SELECT u.paynow, u.pay_method, u.pay_detail FROM round_players a JOIN round_players b ON a.round_id = b.round_id JOIN users u ON u.id = b.user_id WHERE a.user_id = ? AND b.user_id = ? LIMIT 1")
      .bind(me.id, uid).first<Pay>()
      ?? fail(403, "You can only add an account you've played a round with. Send them the invite link instead.");
    out.set(uid, MONEY_FREE ? NO_PAY : payOf(ok));
  }
  return out;
}

/* ------------------------------------------------------------------ routes */

type Handler = (ctx: { req: Request; env: Env; params: string[]; body: any; url: URL }) => Promise<unknown>;
const routes: [string, RegExp, Handler][] = [];
const on = (method: string, pattern: string, h: Handler) =>
  routes.push([method, new RegExp("^" + pattern.replace(/:[a-z]+/g, "([^/]+)") + "$"), h]);

// --- account
on("POST", "/api/me", async ({ env, body }) => {
  const name = str(body?.name, 40, "Name")!;
  const token = randomString(40, TOKEN_ALPHA);
  const pay = payIn(body) ?? NO_PAY;
  const user = { id: uuid(), display_name: name, handicap: numOrNull(body?.handicap, -10, 54), ...pay, home_currency: isCurrency(body?.home_currency) ? body.home_currency : null };
  await env.DB.prepare("INSERT INTO users (id, token_hash, display_name, handicap, paynow, pay_method, pay_detail, home_currency, created_at) VALUES (?,?,?,?,?,?,?,?,?)")
    .bind(user.id, await sha256(token), user.display_name, user.handicap, user.paynow, user.pay_method, user.pay_detail, user.home_currency, now()).run();
  return { token, profile: user };
});
on("GET", "/api/me", async ({ req, env }) => auth(req, env));

// Home Screen sign-in. Safari asks for a one-time code and puts it in the page address; the Home Screen
// bookmark keeps that address, and on first open the Home Screen app trades the code for its own token.
const INSTALL_MINUTES = 30;
on("POST", "/api/install-code", async ({ req, env }) => {
  const me = await auth(req, env);
  const code = randomString(24, TOKEN_ALPHA);
  await env.DB.batch([
    env.DB.prepare("DELETE FROM install_codes WHERE expires_at < ?").bind(now()),
    env.DB.prepare("INSERT INTO install_codes (code_hash, user_id, expires_at) VALUES (?,?,?)")
      .bind(await sha256(code), me.id, new Date(Date.now() + INSTALL_MINUTES * 60_000).toISOString()),
  ]);
  return { code, minutes: INSTALL_MINUTES };
});
on("POST", "/api/install-claim", async ({ env, body }) => {
  const code = typeof body?.code === "string" ? body.code.trim() : "";
  if (code.length < 20) fail(400, "That Home Screen link isn't complete.");
  const h = await sha256(code);
  const row = await env.DB.prepare("SELECT user_id, expires_at FROM install_codes WHERE code_hash = ?").bind(h).first<{ user_id: string; expires_at: string }>();
  if (!row || row.expires_at < now())
    fail(410, "This Home Screen link has expired. Open golfshou.com in Safari, tap Add to Home Screen again, and replace this icon.");
  const token = randomString(40, TOKEN_ALPHA);
  await env.DB.batch([
    env.DB.prepare("DELETE FROM install_codes WHERE code_hash = ?").bind(h),
    env.DB.prepare("INSERT INTO devices (token_hash, user_id, created_at) VALUES (?,?,?)").bind(await sha256(token), row!.user_id, now()),
  ]);
  const profile = await env.DB.prepare("SELECT id, display_name, handicap, paynow FROM users WHERE id = ?").bind(row!.user_id).first<User>();
  return { token, profile };
});
// --- sign in with Google, Apple or Facebook (each off until configured)
const PROVIDER_NAME: Record<string, string> = { google: "Google", apple: "Apple", facebook: "Facebook" };
const providers = (env: Env) => ({
  google: env.GOOGLE_CLIENT_ID?.trim() || null,
  apple: env.APPLE_SERVICES_ID?.trim() || null,
  facebook: env.FACEBOOK_APP_ID?.trim() && env.FACEBOOK_APP_SECRET?.trim() ? env.FACEBOOK_APP_ID.trim() : null,
});
on("GET", "/api/auth/config", async ({ env }) => providers(env));

on("POST", "/api/auth/nonce", async ({ env }) => {
  const nonce = randomString(32, TOKEN_ALPHA);
  await env.DB.batch([
    env.DB.prepare("DELETE FROM auth_nonces WHERE expires_at < ?").bind(now()),
    env.DB.prepare("INSERT INTO auth_nonces (nonce_hash, expires_at) VALUES (?,?)").bind(await sha256(nonce), new Date(Date.now() + 10 * 60_000).toISOString()),
  ]);
  return { nonce };
});

/** Uses up a nonce. Apple may hand back the nonce as sent or as its SHA-256; either matches what we stored. */
async function takeNonce(env: Env, n: string): Promise<boolean> {
  for (const h of [await sha256(n), n]) {
    const r = await env.DB.prepare("DELETE FROM auth_nonces WHERE nonce_hash = ? AND expires_at >= ?").bind(h, now()).run();
    if (r.meta.changes) return true;
  }
  return false;
}

async function optionalUser(req: Request, env: Env): Promise<User | null> {
  return (req.headers.get("authorization") || "").startsWith("Bearer ") ? auth(req, env) : null;
}

on("POST", "/api/auth/:provider", async ({ req, env, params, body, url }) => {
  const provider = params[0];
  const cfg = providers(env);
  if (!(provider in PROVIDER_NAME)) fail(404, "Unknown sign-in");
  const appId = cfg[provider as keyof typeof cfg];
  if (!appId) fail(404, `${PROVIDER_NAME[provider]} sign-in isn't switched on yet`);
  const devKeys = env.DEV_JWKS_JSON && (url.hostname === "localhost" || url.hostname === "127.0.0.1") ? env.DEV_JWKS_JSON : null;
  const get: UrlGet = devKeys ? async () => new Response(devKeys) : (u) => fetch(u);
  let id: Identity;
  try {
    if (provider === "facebook") id = await verifyFacebook(String(body?.access_token || ""), appId!, env.FACEBOOK_APP_SECRET!.trim(), (u) => fetch(u));
    else {
      const c = await verifyIdToken(String(body?.id_token || ""), { ...(provider === "google" ? GOOGLE : APPLE), audience: appId!, nonceHash: (n) => takeNonce(env, n) }, get);
      // Apple sends the person's name only the very first time, beside the token rather than in it.
      id = { sub: c.sub, name: (typeof c.name === "string" && c.name) || (typeof body?.name === "string" && body.name.trim()) || null };
    }
  } catch (e) {
    if (e instanceof AuthError) fail(401, e.message);
    throw e;
  }
  const me = await optionalUser(req, env);
  const row = await env.DB.prepare("SELECT user_id FROM identities WHERE provider = ? AND subject = ?").bind(provider, id.sub).first<{ user_id: string }>();
  const pname = PROVIDER_NAME[provider];
  if (me) {
    // Signed in on this phone already: link the provider account to this player.
    if (row && row.user_id !== me.id) fail(409, `That ${pname} account already signs in to a different GolfShou player. Sign out and use it there, or unlink it from that player first.`);
    if (!row) await env.DB.prepare("INSERT INTO identities (provider, subject, user_id, created_at) VALUES (?,?,?,?)").bind(provider, id.sub, me.id, now()).run();
    return { linked: provider, profile: me };
  }
  // New phone: sign in as the linked player, or start a new player with this account.
  const token = randomString(40, TOKEN_ALPHA);
  if (row) {
    await env.DB.prepare("INSERT INTO devices (token_hash, user_id, created_at) VALUES (?,?,?)").bind(await sha256(token), row.user_id, now()).run();
    const profile = await env.DB.prepare("SELECT id, display_name, handicap, paynow FROM users WHERE id = ?").bind(row.user_id).first<User>();
    return { token, profile, created: false };
  }
  const user = { id: uuid(), display_name: (id.name || "Golfer").slice(0, 40), handicap: null, paynow: null };
  await env.DB.batch([
    env.DB.prepare("INSERT INTO users (id, token_hash, display_name, handicap, paynow, created_at) VALUES (?,?,?,?,?,?)")
      .bind(user.id, await sha256(token), user.display_name, null, null, now()),
    env.DB.prepare("INSERT INTO identities (provider, subject, user_id, created_at) VALUES (?,?,?,?)").bind(provider, id.sub, user.id, now()),
  ]);
  return { token, profile: user, created: true };
});

on("GET", "/api/auth/identities", async ({ req, env }) => {
  const me = await auth(req, env);
  const { results } = await env.DB.prepare("SELECT provider, created_at FROM identities WHERE user_id = ? ORDER BY created_at").bind(me.id).all();
  return results;
});
on("DELETE", "/api/auth/identities/:provider", async ({ req, env, params }) => {
  const me = await auth(req, env);
  await env.DB.prepare("DELETE FROM identities WHERE user_id = ? AND provider = ?").bind(me.id, params[0]).run();
  return { ok: true };
});

on("PATCH", "/api/me", async ({ req, env, body }) => {
  const me = await auth(req, env);
  const name = body.display_name !== undefined ? str(body.display_name, 40, "Name")! : me.display_name;
  const hcp = body.handicap !== undefined ? numOrNull(body.handicap, -10, 54) : me.handicap;
  const pay = payIn(body) ?? payOf(me);
  const cur = body.home_currency !== undefined ? (isCurrency(body.home_currency) ? body.home_currency : null) : me.home_currency;
  await env.DB.prepare("UPDATE users SET display_name = ?, handicap = ?, paynow = ?, pay_method = ?, pay_detail = ?, home_currency = ? WHERE id = ?")
    .bind(name, hcp, pay.paynow, pay.pay_method, pay.pay_detail, cur, me.id).run();
  // Fill the method into live rounds where this player hasn't set one yet, so payouts work straight away.
  if (!MONEY_FREE && pay.pay_method) await env.DB.prepare(
    `UPDATE round_players SET paynow = ?, pay_method = ?, pay_detail = ? WHERE user_id = ? AND paynow IS NULL AND pay_method IS NULL AND round_id IN (SELECT id FROM rounds WHERE status = 'live')`)
    .bind(pay.paynow, pay.pay_method, pay.pay_detail, me.id).run();
  return { id: me.id, display_name: name, handicap: hcp, ...pay, home_currency: cur };
});

// --- rounds
on("GET", "/api/rounds", async ({ req, env }) => {
  const me = await auth(req, env);
  const { results } = await env.DB.prepare(
    `SELECT id, name, played_on, course_name, status, invite_code, created_by, created_at, currency,
            CASE WHEN status = 'finished' AND EXISTS (SELECT 1 FROM round_players x WHERE x.round_id = rounds.id AND x.user_id = ?1)
                 THEN COALESCE((SELECT SUM(CASE WHEN p.to_player = rp.id THEN p.amount ELSE -p.amount END) FROM payments p JOIN round_players rp ON rp.round_id = p.round_id AND rp.user_id = ?1
              WHERE p.round_id = rounds.id AND (p.to_player = rp.id OR p.from_player = rp.id)), 0) END AS my_net
       FROM rounds
      WHERE created_by = ?1 OR id IN (SELECT round_id FROM round_players WHERE user_id = ?1)
      ORDER BY played_on DESC, created_at DESC LIMIT 50`).bind(me.id).all();
  return results;
});

// The signed-in player's record over finished rounds: money, and things like lunches won or bought.
on("GET", "/api/stats", async ({ req, env }) => {
  const me = await auth(req, env);
  const nets = await env.DB.prepare(
    `SELECT COALESCE((SELECT SUM(CASE WHEN p.to_player = rp.id THEN p.amount ELSE -p.amount END) FROM payments p JOIN round_players rp ON rp.round_id = p.round_id AND rp.user_id = ?1
              WHERE p.round_id = rounds.id AND (p.to_player = rp.id OR p.from_player = rp.id)), 0) AS net, currency
       FROM rounds WHERE status = 'finished' AND id IN (SELECT round_id FROM round_players WHERE user_id = ?1)`).bind(me.id).all<{ net: number; currency: string | null }>();
  const v = nets.results.map((r) => Number(r.net) || 0);
  const pz = await env.DB.prepare(
    `SELECT pz.prize, pz.buyers, pz.winners, rp.id AS me FROM prizes pz
       JOIN round_players rp ON rp.round_id = pz.round_id AND rp.user_id = ?
       JOIN rounds r ON r.id = pz.round_id AND r.status = 'finished'`).bind(me.id).all<{ prize: string; buyers: string; winners: string; me: string }>();
  const tally: Record<string, { prize: string; won: number; bought: number }> = {};
  pz.results.forEach((x) => {
    const won = (JSON.parse(x.winners) as string[]).includes(x.me), bought = (JSON.parse(x.buyers) as string[]).includes(x.me);
    if (!won && !bought) return;
    const k = x.prize.trim().toLowerCase();
    tally[k] ??= { prize: x.prize.trim(), won: 0, bought: 0 };
    if (won) tally[k].won++; if (bought) tally[k].bought++;
  });
  const round2 = (n: number) => Math.round(n * 100) / 100;
  // Money is never added across currencies: one line per currency played in.
  const by = new Map<string, number[]>();
  nets.results.forEach((r) => { const c = currencyOr(r.currency); by.set(c, [...(by.get(c) || []), Number(r.net) || 0]); });
  return {
    rounds: v.length, won: MONEY_FREE ? 0 : v.filter((n) => n > 0).length, lost: MONEY_FREE ? 0 : v.filter((n) => n < 0).length,
    money: MONEY_FREE ? [] : [...by].map(([currency, xs]) => ({
      currency, rounds: xs.length, net: round2(xs.reduce((a, b) => a + b, 0)),
      best: round2(Math.max(...xs)), worst: round2(Math.min(...xs)),
    })).sort((a, b) => b.rounds - a.rounds),
    prizes: MONEY_FREE ? [] : Object.values(tally),
  };
});

on("POST", "/api/rounds", async ({ req, env, body }) => {
  const me = await auth(req, env);
  const name = str(body.name, 60, "Round name")!;
  const playedOn = /^\d{4}-\d{2}-\d{2}$/.test(body.played_on) ? body.played_on : now().slice(0, 10);
  const courseName = str(body.course_name, 80, "Course name")!;
  const par = holes18(body.par, "Par", "par"), si = holes18(body.si, "Stroke index", "si");
  const tee = str(body.tee_name, 30, "Tees", false);
  const rating = numOrNull(body.course_rating, 50, 90), slope = numOrNull(body.slope, 55, 155);
  const guests: GuestIn[] = Array.isArray(body.guests) ? body.guests.slice(0, 60) : [];
  const currency = currencyOr(body.currency, me.home_currency || undefined);

  // Shared course library: reuse an identical card, add any new tee to it.
  let courseId: string | null = null;
  const same = await env.DB.prepare("SELECT id, tees FROM courses WHERE lower(name) = lower(?) AND par = ? AND si = ?")
    .bind(courseName, JSON.stringify(par), JSON.stringify(si)).first<{ id: string; tees: string }>();
  // The chosen tee keeps the length (and its unit) the card gave it, if the phone sent the card's tees.
  const fromCard = (Array.isArray(body.tees) ? body.tees : []).find((t: { name?: unknown }) => typeof t?.name === "string" && tee && t.name.toLowerCase() === tee.toLowerCase());
  const teeObj = tee ? { name: tee, rating, slope, length: numOrNull(fromCard?.length, 50, 9999), ...(fromCard?.unit === "m" || fromCard?.unit === "yd" ? { unit: fromCard.unit } : {}) } : null;
  const stmts: D1PreparedStatement[] = [];
  if (same) {
    courseId = same.id;
    const tees = JSON.parse(same.tees) as { name: string; length?: number | null }[];
    const known = teeObj && tees.find((t) => t.name.toLowerCase() === tee!.toLowerCase());
    if (teeObj && !known)
      stmts.push(env.DB.prepare("UPDATE courses SET tees = ? WHERE id = ?").bind(JSON.stringify([...tees, teeObj]), courseId));
    else if (known && !known.length && teeObj!.length) // a tee saved without its length gets it from this card
      stmts.push(env.DB.prepare("UPDATE courses SET tees = ? WHERE id = ?").bind(JSON.stringify(tees.map((t) => (t === known ? { ...t, length: teeObj!.length, ...("unit" in teeObj! ? { unit: (teeObj as { unit?: string }).unit } : {}) } : t))), courseId));
  } else {
    courseId = uuid();
    const presetTees = Array.isArray(body.tees) ? body.tees.slice(0, 8) : [];
    const tees = [...presetTees.filter((t: { name?: string }) => t?.name && t.name.toLowerCase() !== (tee || "").toLowerCase()), ...(teeObj ? [teeObj] : [])];
    stmts.push(env.DB.prepare("INSERT INTO courses (id, name, par, si, holes, tees, source, created_by, created_at) VALUES (?,?,?,?,18,?,?,?,?)")
      .bind(courseId, courseName, JSON.stringify(par), JSON.stringify(si), JSON.stringify(tees), ["scan", "web", "estimated"].includes(body.source) ? body.source : "manual", me.id, now()));
  }

  const rid = uuid();
  const code = await newInviteCode(env);
  stmts.push(env.DB.prepare(
    `INSERT INTO rounds (id, name, played_on, course_name, par, si, status, invite_code, created_by, created_at, tee_name, course_rating, slope, course_id, currency)
     VALUES (?,?,?,?,?,?,'live',?,?,?,?,?,?,?,?)`)
    .bind(rid, name, playedOn, courseName, JSON.stringify(par), JSON.stringify(si), code, me.id, now(), tee, rating, slope, courseId, currency));
  if (body.start_hole === 10) stmts.push(env.DB.prepare("UPDATE rounds SET start_hole = 10 WHERE id = ?").bind(rid));
  stmts.push(guestRow(env, rid, { name: me.display_name, handicap: me.handicap ?? 0, flight: body.my_flight }, me.id, payOf(me)));
  const linked = await knownAccounts(env, me, guests, new Set());
  guests.forEach((g) => { const uid = g.user_id ? String(g.user_id) : null; stmts.push(guestRow(env, rid, g, uid, guestPay(g, uid, linked))); });
  await env.DB.batch(stmts);
  return { id: rid, invite_code: code };
});

on("GET", "/api/rounds/:id", async ({ req, env, params, url }) => {
  const me = await auth(req, env);
  const r = await roundFor(env, params[0], me);
  if (url.searchParams.get("rev") === String(r.rev)) return { rev: r.rev, same: true };
  return roundState(env, r.id);
});

// Organiser changes round settings: which tee the group starts on, and the round's currency.
on("PATCH", "/api/rounds/:id", async ({ req, env, params, body }) => {
  const me = await auth(req, env);
  const r = await roundFor(env, params[0], me);
  needOwner(r, "change the round");
  const stmts: D1PreparedStatement[] = [];
  if (body.start_hole !== undefined) {
    if (body.start_hole !== 1 && body.start_hole !== 10) fail(400, "Start on hole 1 or 10");
    stmts.push(env.DB.prepare("UPDATE rounds SET start_hole = ? WHERE id = ?").bind(body.start_hole, r.id));
  }
  if (!MONEY_FREE && body.currency !== undefined) {
    if (!isCurrency(body.currency)) fail(400, "Pick a currency from the list");
    needLive(r); // finished rounds keep the currency their transfers were saved in
    stmts.push(env.DB.prepare("UPDATE rounds SET currency = ? WHERE id = ?").bind(body.currency, r.id));
  }
  if (!stmts.length) fail(400, "Nothing to change");
  await env.DB.batch([...stmts, bump(env, r.id)]);
  return { ok: true };
});

on("DELETE", "/api/rounds/:id", async ({ req, env, params }) => {
  const me = await auth(req, env);
  const r = await roundFor(env, params[0], me);
  needOwner(r, "delete the round");
  await env.DB.batch(["scores", "games", "payments", "round_players"].map((t) => env.DB.prepare(`DELETE FROM ${t} WHERE round_id = ?`).bind(r.id))
    .concat(env.DB.prepare("DELETE FROM rounds WHERE id = ?").bind(r.id)));
  return { ok: true };
});

// --- players
on("POST", "/api/rounds/:id/players", async ({ req, env, params, body }) => {
  const me = await auth(req, env);
  const r = await roundFor(env, params[0], me);
  needOwner(r, "add players"); needLive(r);
  const list: GuestIn[] = Array.isArray(body.players) ? body.players.slice(0, 60) : [];
  if (!list.length) fail(400, "Add at least one name");
  const { results: inRound } = await env.DB.prepare("SELECT user_id FROM round_players WHERE round_id = ? AND user_id IS NOT NULL").bind(r.id).all<{ user_id: string }>();
  const linked = await knownAccounts(env, me, list, new Set(inRound.map((x) => x.user_id)));
  await env.DB.batch([...list.map((g) => { const uid = g.user_id ? String(g.user_id) : null; return guestRow(env, r.id, g, uid, guestPay(g, uid, linked)); }), bump(env, r.id)]);
  return { ok: true };
});

on("PATCH", "/api/players/:id", async ({ req, env, params, body }) => {
  const me = await auth(req, env);
  const p = await playerIn(env, params[0]) ?? fail(404, "Player not found");
  const r = await roundFor(env, p.round_id, me);
  if (!(r.owner || p.user_id === me.id)) fail(403, "You can only edit yourself");
  if (body.unlink) {
    needOwner(r, "unlink a phone");
    await env.DB.batch([env.DB.prepare("UPDATE round_players SET user_id = NULL WHERE id = ?").bind(p.id), bump(env, r.id)]);
    return { ok: true };
  }
  const pay = payIn(body) ?? NO_PAY;
  await env.DB.batch([
    env.DB.prepare("UPDATE round_players SET name = ?, handicap = ?, flight = ?, paynow = ?, pay_method = ?, pay_detail = ? WHERE id = ?").bind(
      str(body.name, 40, "Name"), hcpIn(body.handicap),
      Math.max(1, Math.min(20, Math.round(Number(body.flight) || 1))), pay.paynow, pay.pay_method, pay.pay_detail, p.id),
    bump(env, r.id),
  ]);
  return { ok: true };
});

on("DELETE", "/api/players/:id", async ({ req, env, params }) => {
  const me = await auth(req, env);
  const p = await playerIn(env, params[0]) ?? fail(404, "Player not found");
  const r = await roundFor(env, p.round_id, me);
  needOwner(r, "remove players"); needLive(r);
  await env.DB.batch([
    env.DB.prepare("DELETE FROM scores WHERE player_id = ?").bind(p.id),
    env.DB.prepare("DELETE FROM round_players WHERE id = ?").bind(p.id),
    bump(env, r.id),
  ]);
  return { ok: true };
});

// --- scores: one row per player per hole, so two phones never overwrite each other's other holes
on("PUT", "/api/rounds/:id/scores", async ({ req, env, params, body }) => {
  const me = await auth(req, env);
  const r = await roundFor(env, params[0], me);
  needLive(r);
  const hole = Number(body.hole);
  if (!Number.isInteger(hole) || hole < 1 || hole > 18) fail(400, "Hole must be 1 to 18");
  const p = await playerIn(env, String(body.player_id));
  if (!p || p.round_id !== r.id) fail(400, "That player isn't in this round");
  const strokes = body.strokes == null ? null : Number(body.strokes);
  if (strokes != null && !(Number.isInteger(strokes) && strokes >= 1 && strokes <= 20)) fail(400, "Strokes must be 1 to 20");
  await env.DB.batch([
    strokes == null
      ? env.DB.prepare("DELETE FROM scores WHERE player_id = ? AND hole = ?").bind(p!.id, hole)
      : env.DB.prepare(`INSERT INTO scores (player_id, round_id, hole, strokes, updated_by, updated_at) VALUES (?,?,?,?,?,?)
                        ON CONFLICT (player_id, hole) DO UPDATE SET strokes = excluded.strokes, updated_by = excluded.updated_by, updated_at = excluded.updated_at`)
          .bind(p!.id, r.id, hole, strokes, me.id, now()),
    bump(env, r.id),
  ]);
  return { ok: true };
});

// --- games
on("POST", "/api/rounds/:id/games", async ({ req, env, params, body }) => {
  const me = await auth(req, env);
  const r = await roundFor(env, params[0], me);
  needLive(r);
  const rows: { type: string; config: unknown }[] = Array.isArray(body.games) ? body.games.slice(0, 200) : [];
  if (!rows.length) fail(400, "No games to add");
  rows.forEach((g) => { if (!GAME_TYPES.has(g.type) || typeof g.config !== "object" || !g.config) fail(400, "Unknown game type"); });
  // Vegas free pick starts with no pairs chosen; they're recorded hole by hole.
  rows.forEach((g) => { const c = g.config as { mode?: string; picks?: unknown }; if (g.type === "vegas" && c.mode === "free") c.picks = Array(18).fill(null); });
  const t = now();
  await env.DB.batch([
    ...rows.map((g) => env.DB.prepare("INSERT INTO games (id, round_id, type, config, created_by, created_at) VALUES (?,?,?,?,?,?)")
      .bind(uuid(), r.id, g.type, JSON.stringify(g.config), me.id, t)),
    bump(env, r.id),
  ]);
  return { ok: true };
});

// Vegas free pick: anyone scoring the round records who is paired with whom on a hole (null clears it).
// Who calls the pairs isn't enforced. One hole is written at a time, so two phones can't overwrite each other's holes.
on("PUT", "/api/games/:id/pick", async ({ req, env, params, body }) => {
  const me = await auth(req, env);
  const g = await env.DB.prepare("SELECT id, round_id, type, config FROM games WHERE id = ?").bind(params[0]).first<{ id: string; round_id: string; type: string; config: string }>()
    ?? fail(404, "Game not found");
  const r = await roundFor(env, g.round_id, me);
  needLive(r);
  const cfg = JSON.parse(g.config) as { mode?: string; teamA: string[]; teamB: string[]; picks?: unknown };
  if (g.type !== "vegas" || cfg.mode !== "free") fail(400, "This game keeps the same pairs all round");
  const hole = Number(body.hole);
  if (!Number.isInteger(hole) || hole < 1 || hole > 18) fail(400, "Hole must be 1 to 18");
  const partner = body.partner == null ? null : String(body.partner);
  if (partner != null && ![cfg.teamA[1], ...cfg.teamB].includes(partner)) fail(400, "Pick one of the other three players in this Vegas game");
  const stmts: D1PreparedStatement[] = [];
  if (!Array.isArray(cfg.picks) || cfg.picks.length !== 18)
    stmts.push(env.DB.prepare("UPDATE games SET config = json_set(config, '$.picks', json(?)) WHERE id = ?").bind(JSON.stringify(Array(18).fill(null)), g.id));
  stmts.push(env.DB.prepare(`UPDATE games SET config = json_set(config, '$.picks[${hole - 1}]', ?) WHERE id = ?`).bind(partner, g.id), bump(env, r.id));
  await env.DB.batch(stmts);
  return { ok: true };
});

on("DELETE", "/api/games/:id", async ({ req, env, params }) => {
  const me = await auth(req, env);
  const g = await env.DB.prepare("SELECT id, round_id, created_by FROM games WHERE id = ?").bind(params[0]).first<{ id: string; round_id: string; created_by: string }>()
    ?? fail(404, "Game not found");
  const r = await roundFor(env, g.round_id, me);
  needLive(r);
  if (!(r.owner || g.created_by === me.id)) fail(403, "Only whoever added this game, or the organiser, can delete it");
  await env.DB.batch([env.DB.prepare("DELETE FROM games WHERE id = ?").bind(g.id), bump(env, r.id)]);
  return { ok: true };
});

// --- settle
on("POST", "/api/rounds/:id/finalize", async ({ req, env, params, body }) => {
  const me = await auth(req, env);
  const r = await roundFor(env, params[0], me);
  needOwner(r, "finish the round");
  // Finishing again would wipe transfers already marked paid or confirmed. Reopen first (which refuses while any are paid).
  if (r.status !== "live") fail(409, "This round is already finished. Reopen it first to change the transfers.");

  // The server works the money out again from the saved scores and games; what it stores is its own result.
  const st = await roundState(env, r.id);
  const ps = st.players as { id: string; name: string; handicap: number }[];
  const lite: PlayerLite[] = ps.map((p) => ({ id: p.id, name: p.name, handicap: Number(p.handicap) }));
  const scores: Scores = Object.fromEntries(ps.map((p) => [p.id, Array<number | null>(18).fill(null)]));
  (st.scores as { player_id: string; hole: number; strokes: number }[]).forEach((x) => { if (scores[x.player_id]) scores[x.player_id][x.hole - 1] = x.strokes; });
  const round = st.round as { par: unknown[]; si: unknown[]; start_hole?: number; currency?: string };
  const course: Course = { par: round.par.map(Number), si: round.si.map(Number), start: round.start_hole === 10 ? 10 : 1 };
  const names = new Map(ps.map((p) => [p.id, p.name]));
  const mine = settleRound(st.games as unknown as GameRow[], lite, course, scores, (id) => names.get(id) || "?", currencyOr(round.currency));

  const sent = (Array.isArray(body.transfers) ? body.transfers : []).map((x: { from?: unknown; to?: unknown; amount?: unknown }) => ({ from: String(x?.from), to: String(x?.to), amount: Number(x?.amount) }));
  // Money-free phones send no transfers, so there is nothing to compare.
  const off = MONEY_FREE ? [] : netMismatch(sent, mine.transfers, lite.map((p) => p.id));
  if (off.length) fail(409, `The amounts on this phone don't match the saved scores (${off.map((id) => names.get(id) || "?").join(", ")}). Wait a few seconds for scores to save, then tap Finish again.`);

  const t = now();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM payments WHERE round_id = ?").bind(r.id),
    env.DB.prepare("DELETE FROM prizes WHERE round_id = ?").bind(r.id),
    ...(MONEY_FREE ? [] : mine.transfers).map((x) => env.DB.prepare("INSERT INTO payments (id, round_id, from_player, to_player, amount, status, created_at) VALUES (?,?,?,?,?,'pending',?)")
      .bind(uuid(), r.id, x.from, x.to, x.amount, t)),
    ...(MONEY_FREE ? [] : mine.prizes).slice(0, 30).map((x) => env.DB.prepare("INSERT INTO prizes (id, round_id, prize, buyers, winners, created_at) VALUES (?,?,?,?,?,?)")
      .bind(uuid(), r.id, x.prize.slice(0, 24), JSON.stringify(x.buyers), JSON.stringify(x.winners), t)),
    env.DB.prepare("UPDATE rounds SET status = 'finished' WHERE id = ?").bind(r.id),
    bump(env, r.id),
  ]);
  return { ok: true };
});

on("POST", "/api/rounds/:id/reopen", async ({ req, env, params }) => {
  const me = await auth(req, env);
  const r = await roundFor(env, params[0], me);
  needOwner(r, "reopen the round");
  if (await env.DB.prepare("SELECT 1 FROM payments WHERE round_id = ? AND status <> 'pending'").bind(r.id).first())
    fail(409, "Some transfers are already marked paid. Undo those first.");
  await env.DB.batch([
    env.DB.prepare("DELETE FROM payments WHERE round_id = ?").bind(r.id),
    env.DB.prepare("DELETE FROM prizes WHERE round_id = ?").bind(r.id),
    env.DB.prepare("UPDATE rounds SET status = 'live' WHERE id = ?").bind(r.id),
    bump(env, r.id),
  ]);
  return { ok: true };
});

on("POST", "/api/payments/:id/status", async ({ req, env, params, body }) => {
  if (MONEY_FREE) fail(410, "GolfShou no longer tracks payments.");
  const me = await auth(req, env);
  const pay = await env.DB.prepare(
    `SELECT pm.id, pm.round_id, pm.status, f.user_id AS payer, t.user_id AS payee FROM payments pm
       JOIN round_players f ON f.id = pm.from_player JOIN round_players t ON t.id = pm.to_player WHERE pm.id = ?`)
    .bind(params[0]).first<{ id: string; round_id: string; status: string; payer: string | null; payee: string | null }>()
    ?? fail(404, "Unknown transfer");
  const r = await roundFor(env, pay.round_id, me);
  const s = body.status;
  let stmt: D1PreparedStatement;
  if (s === "paid") {
    if (!(pay.payer === me.id || r.owner)) fail(403, "Only the payer or organiser can mark this paid");
    stmt = env.DB.prepare("UPDATE payments SET status = 'paid', paid_by = ?, paid_at = ? WHERE id = ? AND status = 'pending'").bind(me.id, now(), pay.id);
  } else if (s === "confirmed") {
    if (!(pay.payee === me.id || (pay.payee == null && r.owner))) fail(403, "Only the person receiving can confirm");
    stmt = env.DB.prepare("UPDATE payments SET status = 'confirmed', confirmed_by = ?, confirmed_at = ? WHERE id = ? AND status IN ('pending','paid')").bind(me.id, now(), pay.id);
  } else if (s === "pending") {
    if (!(pay.payer === me.id || pay.payee === me.id || r.owner)) fail(403, "Not your transfer");
    stmt = env.DB.prepare("UPDATE payments SET status = 'pending', paid_by = NULL, paid_at = NULL, confirmed_by = NULL, confirmed_at = NULL WHERE id = ?").bind(pay.id);
  } else return fail(400, "Unknown status");
  await env.DB.batch([stmt, bump(env, r.id)]);
  return { ok: true };
});

// --- joining by invite code
// People this account has played with, most recent first: accounts (linkable) and guests (name and handicap only).
on("GET", "/api/recent-players", async ({ req, env }) => {
  const me = await auth(req, env);
  const { results: accounts } = await env.DB.prepare(
    `SELECT b.user_id, b.name, b.handicap, MAX(r.created_at) AS last FROM round_players a
       JOIN round_players b ON b.round_id = a.round_id JOIN rounds r ON r.id = b.round_id
      WHERE a.user_id = ?1 AND b.user_id IS NOT NULL AND b.user_id != ?1 GROUP BY b.user_id ORDER BY last DESC LIMIT 12`)
    .bind(me.id).all<{ user_id: string; name: string; handicap: number }>();
  const { results: guests } = await env.DB.prepare(
    `SELECT b.name, b.handicap, MAX(r.created_at) AS last FROM round_players a
       JOIN round_players b ON b.round_id = a.round_id JOIN rounds r ON r.id = b.round_id
      WHERE a.user_id = ?1 AND b.user_id IS NULL GROUP BY lower(b.name) ORDER BY last DESC LIMIT 12`)
    .bind(me.id).all<{ name: string; handicap: number }>();
  return {
    accounts: accounts.map(({ user_id, name, handicap }) => ({ user_id, name, handicap })),
    guests: guests.map(({ name, handicap }) => ({ name, handicap })),
  };
});

on("GET", "/api/join/:code", async ({ req, env, params }) => {
  const me = await auth(req, env);
  const code = params[0].trim().toUpperCase();
  const r = await env.DB.prepare("SELECT id, name, course_name, played_on, status, created_by FROM rounds WHERE invite_code = ?").bind(code)
    .first<{ id: string; name: string; course_name: string; played_on: string; status: string; created_by: string }>();
  if (!r) return null;
  const { results } = await env.DB.prepare("SELECT id, name, handicap, flight, user_id FROM round_players WHERE round_id = ? ORDER BY flight, name")
    .bind(r.id).all<{ id: string; name: string; handicap: number; flight: number; user_id: string | null }>();
  return {
    id: r.id, name: r.name, course_name: r.course_name, played_on: r.played_on, status: r.status,
    already_member: r.created_by === me.id || results.some((p) => p.user_id === me.id),
    open_slots: results.filter((p) => !p.user_id).map(({ id, name, handicap, flight }) => ({ id, name, handicap, flight })),
  };
});

on("POST", "/api/join/:code", async ({ req, env, params, body }) => {
  const me = await auth(req, env);
  const code = params[0].trim().toUpperCase();
  const r = await env.DB.prepare("SELECT id, status FROM rounds WHERE invite_code = ?").bind(code).first<{ id: string; status: string }>() ?? fail(404, "No round with that code");
  if (await env.DB.prepare("SELECT 1 FROM round_players WHERE round_id = ? AND user_id = ?").bind(r.id, me.id).first()) return { id: r.id };
  if (body.player) {
    // The organiser may already have set how this guest is paid; keep that, otherwise bring the account's own.
    const mine = MONEY_FREE ? NO_PAY : payOf(me);
    const res = await env.DB.prepare(
      `UPDATE round_players SET user_id = ?1,
          paynow = CASE WHEN pay_method IS NULL AND paynow IS NULL THEN ?2 ELSE paynow END,
          pay_detail = CASE WHEN pay_method IS NULL AND paynow IS NULL THEN ?3 ELSE pay_detail END,
          pay_method = CASE WHEN pay_method IS NULL AND paynow IS NULL THEN ?4 ELSE pay_method END
        WHERE id = ?5 AND round_id = ?6 AND user_id IS NULL`)
      .bind(me.id, mine.paynow, mine.pay_detail, mine.pay_method, String(body.player), r.id).run();
    if (!res.meta.changes) fail(409, "That player has already been claimed. Ask the organiser to unlink it if it's you.");
    await bump(env, r.id).run();
  } else {
    // After the round, people may still claim their own player (to mark transfers paid or received), but nobody new joins.
    if (r.status !== "live") fail(409, "This round is finished, so new players can't join. If you played, pick your name from the list.");
    const name = body.name ? str(body.name, 40, "Name")! : me.display_name;
    await env.DB.batch([guestRow(env, r.id, { name, handicap: me.handicap ?? 0, flight: 1 }, me.id, MONEY_FREE ? NO_PAY : payOf(me)), bump(env, r.id)]);
  }
  return { id: r.id };
});

// --- course library
on("GET", "/api/courses", async ({ req, env, url }) => {
  await auth(req, env);
  const q = (url.searchParams.get("q") || "").trim().slice(0, 60);
  const { results } = await env.DB.prepare(
    `SELECT c.id, c.name, c.par, c.si, c.holes, c.tees, c.source, (SELECT count(*) FROM rounds r WHERE r.course_id = c.id) AS uses
       FROM courses c WHERE ?1 = '' OR c.name LIKE '%' || ?1 || '%' ORDER BY uses DESC, c.created_at DESC LIMIT 30`).bind(q).all<Record<string, string>>();
  return results.map((c) => ({ ...c, par: JSON.parse(c.par), si: JSON.parse(c.si), tees: JSON.parse(c.tees) }));
});

// --- scorecard scan: photo in, par / SI / tees out. The organiser checks the result before the round is created.
const SCAN_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const SCANS_PER_DAY = 20; // per phone account; each scan costs an AI call
const SCAN_PATH = "/api/scan-card";

// Is scanning switched on? Says nothing else about the Worker's settings.
on("GET", "/api/scan-status", async ({ req, env }) => {
  await auth(req, env);
  return { switched_on: !!scanKey(env) };
});

const SCANS_PER_IP = 40;        // per network per day: a clubhouse Wi-Fi can carry a few groups, a script can't run free
const SCANS_ALL_DEFAULT = 300; // whole app per day; override with the SCAN_DAILY_CAP variable

/** Counts one reader call against the daily limits. Check and count happen in one statement, so parallel requests can't slip past. */
async function useScan(env: Env, userId: string, req: Request) {
  if (!scanKey(env)) fail(503, "Scorecard reading isn't switched on yet. Type the card in for now.");
  const since = new Date(Date.now() - 86_400_000).toISOString();
  const ip = req.headers.get("cf-connecting-ip") || "unknown";
  const cap = Number(env.SCAN_DAILY_CAP) > 0 ? Number(env.SCAN_DAILY_CAP) : SCANS_ALL_DEFAULT;
  const res = await env.DB.prepare(
    `INSERT INTO scans (id, user_id, ip, created_at) SELECT ?1, ?2, ?3, ?4
      WHERE (SELECT count(*) FROM scans WHERE user_id = ?2 AND created_at > ?5) < ?6
        AND (SELECT count(*) FROM scans WHERE ip = ?3 AND created_at > ?5) < ?7
        AND (SELECT count(*) FROM scans WHERE created_at > ?5) < ?8`)
    .bind(uuid(), userId, ip, now(), since, SCANS_PER_DAY, SCANS_PER_IP, cap).run();
  if (!res.meta.changes) fail(429, "That's a lot of scorecards today. Type the card in, or try again tomorrow.");
}

/** Sends a photo, PDF or page text to the reader; returns what it read, or null if it found no scorecard. */
async function readCard(env: Env, source: unknown, prompt: string): Promise<RawCard | null> {
  let res: Response;
  try {
    res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": scanKey(env), "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({
        model: env.SCAN_MODEL || "claude-sonnet-5-5",
        max_tokens: 2500,
        tools: [SCORECARD_TOOL],
        tool_choice: { type: "auto" }, // newer models refuse a forced tool; the prompt asks for it
        messages: [{ role: "user", content: [source, { type: "text", text: prompt }] }],
      }),
    });
  } catch (e) { console.error("reader fetch", e); return fail(500, "Couldn't reach the scorecard reader. Try again, or type the card in."); }
  if (!res.ok) {
    const detail = (await res.text().catch(() => "")).slice(0, 500);
    console.error("reader", res.status, detail);
    throw new HttpError(500, "The scorecard reader is busy. Try again in a minute, or type the card in.", `${res.status} ${detail}`);
  }
  const out = await res.json() as { content?: { type: string; name?: string; input?: RawCard; text?: string }[] };
  let raw = out.content?.find((c) => c.type === "tool_use" && c.name === SCORECARD_TOOL.name)?.input;
  if (!raw) { // fallback: the model answered in text; take the first JSON object in it
    const text = (out.content || []).map((c) => c.text || "").join("\n");
    const m = text.match(/\{[\s\S]*\}/);
    if (m) { try { raw = JSON.parse(m[0]) as RawCard; } catch { /* not JSON */ } }
    if (!raw) console.error("reader: no tool call", text.slice(0, 300));
  }
  const read = Array.isArray(raw?.par) ? raw!.par!.filter((v) => v != null).length : 0;
  return raw && read >= (Number(raw.holes) === 9 ? 5 : 9) ? raw : null;
}

on("POST", SCAN_PATH, async ({ req, env, body }) => {
  const me = await auth(req, env);
  const type = String(body.media_type || ""), data = typeof body.image === "string" ? body.image : "";
  if (!SCAN_TYPES.has(type) || data.length < 1000 || !/^[A-Za-z0-9+/=]+$/.test(data.slice(0, 200))) fail(400, "Send a photo of the scorecard");
  await useScan(env, me.id, req);
  const raw = await readCard(env, { type: "image", source: { type: "base64", media_type: type, data } }, SCORECARD_PROMPT);
  if (!raw) fail(422, "Couldn't read a scorecard in that photo. Lay the card flat in good light with the par and index rows in frame.");
  return normaliseScorecard(raw!);
});

// --- scorecard from a club's web page, PDF or image link. Only the one address the organiser pastes is fetched
// (plus, at most, one scorecard link found on that page).
const IMPORT_PATH = "/api/import-card";
const FETCH_LIMIT = 4_500_000; // bytes; the reader takes images and PDFs up to about 5 MB
const PAGE_PROMPT = "Below is the text of a golf club's web page. Find the scorecard for the course named or implied, and record exactly what is printed by calling the record_scorecard tool (always call it). " +
  "Use null for anything not on the page; never fill values from memory or guess. If there is no scorecard, leave par empty and say so in unreadable.";

function safeUrl(text: unknown): URL | null {
  try {
    const u = new URL(String(text || "").trim());
    if (!/^https?:$/.test(u.protocol)) return null;
    const h = u.hostname.toLowerCase();
    if (h === "localhost" || h.endsWith(".local") || h.endsWith(".internal") || /^[\d.]+$/.test(h) || h.includes(":")) return null;
    return u;
  } catch { return null; }
}

const MAX_REDIRECTS = 4;

async function fetchCapped(start: URL): Promise<{ type: string; bytes: Uint8Array; url: URL }> {
  let res: Response, u = start;
  // Redirects are followed by hand so every hop passes the same address check as the first.
  for (let hop = 0; ; hop++) {
    try {
      res = await fetch(u.toString(), { redirect: "manual", headers: { "user-agent": "GolfShou scorecard import (+https://golfshou.com)", accept: "text/html,application/pdf,image/*;q=0.9,*/*;q=0.5" }, signal: AbortSignal.timeout(12_000) });
    } catch { return fail(422, "Couldn't open that link. Check it opens in your browser, or scan the card instead."); }
    const loc = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
    if (!loc) break;
    if (hop >= MAX_REDIRECTS) fail(422, "That link redirects too many times. Open it in your browser and paste the final address.");
    const next = safeUrl(new URL(loc, u).toString());
    if (!next) fail(422, "That link redirects somewhere GolfShou can't open. Scan the card instead.");
    u = next!;
  }
  if (!res.ok) fail(422, `The club's site answered ${res.status}. Check the link, or scan the card instead.`);
  const type = (res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  const reader = res.body?.getReader();
  const chunks: Uint8Array[] = []; let size = 0;
  if (reader) for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > FETCH_LIMIT) { await reader.cancel(); fail(413, "That file is too large to read. Screenshot the scorecard and scan the screenshot instead."); }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size); let o = 0;
  chunks.forEach((c) => { bytes.set(c, o); o += c.length; });
  return { type, bytes, url: u };
}

const b64 = (bytes: Uint8Array) => { let s = ""; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); };

function pageText(html: string): string {
  return html
    .replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<\/(td|th)>/gi, " | ").replace(/<\/(tr|p|div|li|h\d)>|<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&")
    .replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim().slice(0, 60_000);
}

/** A link on the page that looks like the scorecard itself (PDF or image), if any. */
function scorecardLink(html: string, base: URL): URL | null {
  const re = /(?:href|src)\s*=\s*["']([^"']+)["']/gi;
  let m: RegExpExecArray | null, best: URL | null = null;
  while ((m = re.exec(html))) {
    if (!/score.?card|scorecard|card/i.test(m[1]) || !/\.(pdf|jpe?g|png|webp)(\?|$)/i.test(m[1])) continue;
    const u = safeUrl(new URL(m[1], base).toString());
    if (u) { best = u; if (/score.?card/i.test(m[1])) break; }
  }
  return best;
}

async function readFetched(env: Env, f: { type: string; bytes: Uint8Array }, prompt: string): Promise<RawCard | null> {
  if (f.type === "application/pdf") return readCard(env, { type: "document", source: { type: "base64", media_type: "application/pdf", data: b64(f.bytes) } }, prompt);
  if (SCAN_TYPES.has(f.type)) return readCard(env, { type: "image", source: { type: "base64", media_type: f.type, data: b64(f.bytes) } }, prompt);
  return null;
}

on("POST", IMPORT_PATH, async ({ req, env, body }) => {
  const me = await auth(req, env);
  const u = safeUrl(body.url);
  if (!u) fail(400, "Paste the full link to the club's scorecard page, starting with https://");
  await useScan(env, me.id, req);
  const first = await fetchCapped(u!);
  const prompt = `${SCORECARD_PROMPT} This scorecard came from ${first.url.hostname}.`;
  let raw: RawCard | null = null;
  if (first.type === "text/html" || first.type === "application/xhtml+xml" || first.type === "text/plain") {
    const html = new TextDecoder().decode(first.bytes);
    const text = pageText(html);
    if ((text.match(/\b[3-5]\b/g) || []).length >= 18) raw = await readCard(env, { type: "text", text: `Page: ${first.url}\n\n${text}` }, PAGE_PROMPT);
    if (!raw) {
      const link = scorecardLink(html, first.url);
      if (link) raw = await readFetched(env, await fetchCapped(link), prompt);
    }
  } else {
    raw = await readFetched(env, first, prompt);
  }
  if (!raw) fail(422, "Couldn't find a scorecard at that link. Try the link to the scorecard PDF or image itself, or scan a photo of the card.");
  const card = normaliseScorecard(raw!);
  card.warnings.unshift(`Read from ${first.url.hostname}. Check it against the card at the course.`);
  if (card.confidence === "high") card.confidence = "medium";
  return card;
});

/* ------------------------------------------------------------------ entry */

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(req);
    try {
      await ensureSchema(env.DB);
      for (const [method, re, h] of routes) {
        if (method !== req.method) continue;
        const m = url.pathname.match(re);
        if (!m) continue;
        let body: any = {};
        if (req.method !== "GET" && req.method !== "DELETE") {
          const text = await req.text();
          if (text.length > (url.pathname === SCAN_PATH ? 6_000_000 : 200_000)) fail(413, "Request too large");
          try { body = text ? JSON.parse(text) : {}; } catch { fail(400, "Bad JSON"); }
        }
        const out = await h({ req, env, params: m.slice(1).map(decodeURIComponent), body, url });
        return out instanceof Response ? out : json(MONEY_FREE ? scrub(out) : out);
      }
      return json({ error: "Not found" }, 404);
    } catch (e) {
      if (e instanceof HttpError) return json(e.detail ? { error: e.message, detail: e.detail } : { error: e.message }, e.status);
      console.error(e);
      return json({ error: "Something went wrong on the server. Try again." }, 500);
    }
  },
} satisfies ExportedHandler<Env>;
