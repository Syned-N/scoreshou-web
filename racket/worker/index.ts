/// <reference types="@cloudflare/workers-types" />
/**
 * PickleShou / PadelShou API: Cloudflare Worker + D1. Everything under /api/*; every other path is the app.
 * Same model as GolfShou: each phone holds a secret token (only its hash is stored), sessions are joined by invite code,
 * every change bumps sessions.rev so phones poll cheaply. A live match is a list of rally winners; the server replays it
 * with the same engine as the phones and rejects a rally that was entered against an out-of-date score.
 */
import { replay, checkResult, outcomeOf, DEFAULT_PADEL, DEFAULT_PICKLE, type Rules, type Side } from "../src/engine/rally";

export interface Env { DB: D1Database; ASSETS: Fetcher }

class HttpError extends Error { constructor(public status: number, msg: string, public extra?: unknown) { super(msg); } }
const fail = (status: number, msg: string, extra?: unknown): never => { throw new HttpError(status, msg, extra); };
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
const now = () => new Date().toISOString();
const uuid = () => crypto.randomUUID();
async function sha256(s: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function randomString(len: number, alphabet: string): string {
  return [...crypto.getRandomValues(new Uint8Array(len))].map((b) => alphabet[b % alphabet.length]).join("");
}
const CODE_ALPHA = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const TOKEN_ALPHA = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

/* ------------------------------------------------------------------ schema */

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE, display_name TEXT NOT NULL, paynow TEXT, created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS sessions (
     id TEXT PRIMARY KEY, sport TEXT NOT NULL, name TEXT NOT NULL, played_on TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'live',
     invite_code TEXT NOT NULL UNIQUE, created_by TEXT NOT NULL, created_at TEXT NOT NULL,
     rules TEXT NOT NULL, stake REAL NOT NULL DEFAULT 0, courts INTEGER NOT NULL DEFAULT 1, rev INTEGER NOT NULL DEFAULT 1)`,
  `CREATE TABLE IF NOT EXISTS splayers (
     id TEXT PRIMARY KEY, session_id TEXT NOT NULL, user_id TEXT, name TEXT NOT NULL, paynow TEXT, created_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS sp_session ON splayers (session_id)`,
  `CREATE INDEX IF NOT EXISTS sp_user ON splayers (user_id)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS sp_session_user ON splayers (session_id, user_id) WHERE user_id IS NOT NULL`,
  `CREATE TABLE IF NOT EXISTS matches (
     id TEXT PRIMARY KEY, session_id TEXT NOT NULL, round_no INTEGER NOT NULL DEFAULT 0, court INTEGER NOT NULL DEFAULT 1,
     team_a TEXT NOT NULL, team_b TEXT NOT NULL, rules TEXT NOT NULL, first_server TEXT NOT NULL DEFAULT 'A',
     log TEXT NOT NULL DEFAULT '[]', result TEXT, status TEXT NOT NULL DEFAULT 'scheduled', stake REAL NOT NULL DEFAULT 0,
     created_by TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS matches_session ON matches (session_id)`,
  `CREATE TABLE IF NOT EXISTS payments (
     id TEXT PRIMARY KEY, session_id TEXT NOT NULL, from_player TEXT NOT NULL, to_player TEXT NOT NULL, amount REAL NOT NULL,
     status TEXT NOT NULL DEFAULT 'pending', paid_by TEXT, paid_at TEXT, confirmed_by TEXT, confirmed_at TEXT, created_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS payments_session ON payments (session_id)`,
];
let schemaReady: Promise<unknown> | null = null;
const ensureSchema = (db: D1Database) =>
  (schemaReady ||= db.batch(SCHEMA.map((s) => db.prepare(s))).catch((e) => { schemaReady = null; throw e; }));

/* ------------------------------------------------------------------ validation */

const str = (v: unknown, max: number, field: string, required = true): string | null => {
  if (v == null || (typeof v === "string" && v.trim() === "")) return required ? fail(400, `${field} is required`) : null;
  if (typeof v !== "string") return fail(400, `${field} must be text`);
  return v.trim().slice(0, max);
};
const money = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && n >= 0 && n <= 100000 ? Math.round(n * 100) / 100 : 0; };

/** Accept only rule sets the engine knows; fill gaps with the sport's defaults. */
function cleanRules(sport: string, r: any): Rules {
  if (sport === "pickleball") {
    const d = DEFAULT_PICKLE;
    return {
      sport: "pickleball",
      scoring: r?.scoring === "rally" ? "rally" : "sideout",
      to: [11, 15, 21].includes(Number(r?.to)) ? Number(r.to) : d.to,
      winBy: Number(r?.winBy) === 1 ? 1 : 2,
      games: [1, 3, 5].includes(Number(r?.games)) ? (Number(r.games) as 1 | 3 | 5) : d.games,
      doubles: r?.doubles === false ? false : true,
    };
  }
  return {
    sport: "padel",
    deuce: r?.deuce === "advantage" ? "advantage" : DEFAULT_PADEL.deuce,
    sets: Number(r?.sets) === 1 ? 1 : 3,
    finalSet: r?.finalSet === "super" ? "super" : "set",
  };
}

/* ------------------------------------------------------------------ data access */

interface User { id: string; display_name: string; paynow: string | null }
interface Sess { id: string; created_by: string; status: string; rev: number; sport: string; member: boolean; owner: boolean }

async function auth(req: Request, env: Env): Promise<User> {
  const h = req.headers.get("authorization") || "";
  const token = h.startsWith("Bearer ") ? h.slice(7).trim() : "";
  if (token.length < 20) fail(401, "Not signed in on this phone");
  const u = await env.DB.prepare("SELECT id, display_name, paynow FROM users WHERE token_hash = ?").bind(await sha256(token)).first<User>();
  return u ?? fail(401, "This phone's sign-in isn't recognised. Set your name again.");
}

async function sessionFor(env: Env, sid: string, me: User): Promise<Sess> {
  const s = await env.DB.prepare(
    `SELECT s.id, s.created_by, s.status, s.rev, s.sport, EXISTS (SELECT 1 FROM splayers p WHERE p.session_id = s.id AND p.user_id = ?) AS member
       FROM sessions s WHERE s.id = ?`).bind(me.id, sid).first<Omit<Sess, "owner" | "member"> & { member: number }>();
  if (!s) fail(404, "Session not found, or you're not in it.");
  const owner = s!.created_by === me.id;
  if (!s!.member && !owner) fail(404, "Session not found, or you're not in it.");
  return { ...s!, member: !!s!.member, owner };
}
const needLive = (s: Sess) => { if (s.status !== "live") fail(409, "This session is finished. The organiser can reopen it."); };
const needOwner = (s: Sess, what: string) => { if (!s.owner) fail(403, `Only the organiser can ${what}`); };
const bump = (env: Env, sid: string) => env.DB.prepare("UPDATE sessions SET rev = rev + 1 WHERE id = ?").bind(sid);

async function newCode(env: Env): Promise<string> {
  for (let i = 0; i < 8; i++) {
    const c = randomString(6, CODE_ALPHA);
    if (!(await env.DB.prepare("SELECT 1 FROM sessions WHERE invite_code = ?").bind(c).first())) return c;
  }
  return fail(500, "Couldn't make an invite code. Try again.");
}
const playerRow = (env: Env, sid: string, name: unknown, userId: string | null = null, paynow: string | null = null) =>
  env.DB.prepare("INSERT INTO splayers (id, session_id, user_id, name, paynow, created_at) VALUES (?,?,?,?,?,?)")
    .bind(uuid(), sid, userId, str(name, 40, "Name"), paynow, now());

interface MatchRow { id: string; session_id: string; team_a: string; team_b: string; rules: string; first_server: string; log: string; result: string | null; status: string; created_by: string }

async function matchFor(env: Env, mid: string, me: User) {
  const m = await env.DB.prepare("SELECT * FROM matches WHERE id = ?").bind(mid).first<MatchRow>() ?? fail(404, "Match not found");
  const s = await sessionFor(env, m.session_id, me);
  return { m, s };
}

async function sessionState(env: Env, sid: string) {
  const [s, p, m, pay] = await env.DB.batch([
    env.DB.prepare("SELECT * FROM sessions WHERE id = ?").bind(sid),
    env.DB.prepare("SELECT * FROM splayers WHERE session_id = ? ORDER BY created_at, rowid").bind(sid),
    env.DB.prepare("SELECT * FROM matches WHERE session_id = ? ORDER BY round_no, court, created_at, rowid").bind(sid),
    env.DB.prepare("SELECT * FROM payments WHERE session_id = ? ORDER BY created_at, rowid").bind(sid),
  ]);
  const sess = s.results[0] as Record<string, unknown>;
  const parse = (v: unknown) => (v == null ? null : JSON.parse(v as string));
  return {
    rev: sess.rev,
    session: { ...sess, rules: parse(sess.rules) },
    players: p.results,
    matches: (m.results as Record<string, unknown>[]).map((x) => ({ ...x, team_a: parse(x.team_a), team_b: parse(x.team_b), rules: parse(x.rules), log: parse(x.log), result: parse(x.result) })),
    payments: pay.results,
  };
}

/* ------------------------------------------------------------------ routes */

type Handler = (ctx: { req: Request; env: Env; params: string[]; body: any; url: URL }) => Promise<unknown>;
const routes: [string, RegExp, Handler][] = [];
const on = (method: string, pattern: string, h: Handler) => routes.push([method, new RegExp("^" + pattern.replace(/:[a-z]+/g, "([^/]+)") + "$"), h]);

// --- account
on("POST", "/api/me", async ({ env, body }) => {
  const name = str(body?.name, 40, "Name")!;
  const token = randomString(40, TOKEN_ALPHA);
  const user = { id: uuid(), display_name: name, paynow: str(body?.paynow, 20, "PayNow", false), handicap: null };
  await env.DB.prepare("INSERT INTO users (id, token_hash, display_name, paynow, created_at) VALUES (?,?,?,?,?)")
    .bind(user.id, await sha256(token), name, user.paynow, now()).run();
  return { token, profile: user };
});
on("GET", "/api/me", async ({ req, env }) => ({ ...(await auth(req, env)), handicap: null }));
on("PATCH", "/api/me", async ({ req, env, body }) => {
  const me = await auth(req, env);
  const name = body.display_name !== undefined ? str(body.display_name, 40, "Name")! : me.display_name;
  const pn = body.paynow !== undefined ? str(body.paynow, 20, "PayNow", false) : me.paynow;
  await env.DB.prepare("UPDATE users SET display_name = ?, paynow = ? WHERE id = ?").bind(name, pn, me.id).run();
  if (pn) await env.DB.prepare(`UPDATE splayers SET paynow = ? WHERE user_id = ? AND paynow IS NULL AND session_id IN (SELECT id FROM sessions WHERE status = 'live')`).bind(pn, me.id).run();
  return { id: me.id, display_name: name, paynow: pn, handicap: null };
});

// --- sessions
on("GET", "/api/sessions", async ({ req, env }) => {
  const me = await auth(req, env);
  const { results } = await env.DB.prepare(
    `SELECT id, sport, name, played_on, status, invite_code, created_by, created_at FROM sessions
      WHERE created_by = ?1 OR id IN (SELECT session_id FROM splayers WHERE user_id = ?1) ORDER BY played_on DESC, created_at DESC LIMIT 50`).bind(me.id).all();
  return results;
});

on("POST", "/api/sessions", async ({ req, env, body }) => {
  const me = await auth(req, env);
  const sport = body.sport === "padel" ? "padel" : "pickleball";
  const sid = uuid(), code = await newCode(env);
  const names: unknown[] = Array.isArray(body.players) ? body.players.slice(0, 64) : [];
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO sessions (id, sport, name, played_on, status, invite_code, created_by, created_at, rules, stake, courts) VALUES (?,?,?,?,'live',?,?,?,?,?,?)`)
      .bind(sid, sport, str(body.name, 60, "Session name"), /^\d{4}-\d{2}-\d{2}$/.test(body.played_on) ? body.played_on : now().slice(0, 10),
        code, me.id, now(), JSON.stringify(cleanRules(sport, body.rules)), money(body.stake), Math.max(1, Math.min(20, Math.round(Number(body.courts) || 1)))),
    playerRow(env, sid, me.display_name, me.id, me.paynow),
    ...names.filter((n) => typeof n === "string" && n.trim()).map((n) => playerRow(env, sid, n)),
  ]);
  return { id: sid, invite_code: code };
});

on("GET", "/api/sessions/:id", async ({ req, env, params, url }) => {
  const me = await auth(req, env);
  const s = await sessionFor(env, params[0], me);
  if (url.searchParams.get("rev") === String(s.rev)) return { rev: s.rev, same: true };
  return sessionState(env, s.id);
});

on("PATCH", "/api/sessions/:id", async ({ req, env, params, body }) => {
  const me = await auth(req, env);
  const s = await sessionFor(env, params[0], me);
  needOwner(s, "change the session");
  const cur = await env.DB.prepare("SELECT name, rules, stake, courts FROM sessions WHERE id = ?").bind(s.id).first<{ name: string; rules: string; stake: number; courts: number }>();
  await env.DB.batch([
    env.DB.prepare("UPDATE sessions SET name = ?, rules = ?, stake = ?, courts = ? WHERE id = ?").bind(
      body.name !== undefined ? str(body.name, 60, "Session name") : cur!.name,
      body.rules !== undefined ? JSON.stringify(cleanRules(s.sport, body.rules)) : cur!.rules,
      body.stake !== undefined ? money(body.stake) : cur!.stake,
      body.courts !== undefined ? Math.max(1, Math.min(20, Math.round(Number(body.courts) || 1))) : cur!.courts, s.id),
    bump(env, s.id),
  ]);
  return { ok: true };
});

on("DELETE", "/api/sessions/:id", async ({ req, env, params }) => {
  const me = await auth(req, env);
  const s = await sessionFor(env, params[0], me);
  needOwner(s, "delete the session");
  await env.DB.batch([
    ...["matches", "payments", "splayers"].map((t) => env.DB.prepare(`DELETE FROM ${t} WHERE session_id = ?`).bind(s.id)),
    env.DB.prepare("DELETE FROM sessions WHERE id = ?").bind(s.id),
  ]);
  return { ok: true };
});

// --- players
on("POST", "/api/sessions/:id/players", async ({ req, env, params, body }) => {
  const me = await auth(req, env);
  const s = await sessionFor(env, params[0], me);
  needOwner(s, "add players"); needLive(s);
  const names: unknown[] = Array.isArray(body.players) ? body.players.slice(0, 64) : [];
  if (!names.length) fail(400, "Add at least one name");
  await env.DB.batch([...names.map((n) => playerRow(env, s.id, n)), bump(env, s.id)]);
  return { ok: true };
});

on("PATCH", "/api/splayers/:id", async ({ req, env, params, body }) => {
  const me = await auth(req, env);
  const p = await env.DB.prepare("SELECT id, session_id, user_id FROM splayers WHERE id = ?").bind(params[0]).first<{ id: string; session_id: string; user_id: string | null }>() ?? fail(404, "Player not found");
  const s = await sessionFor(env, p.session_id, me);
  if (!(s.owner || p.user_id === me.id)) fail(403, "You can only edit yourself");
  if (body.unlink) {
    needOwner(s, "unlink a phone");
    await env.DB.batch([env.DB.prepare("UPDATE splayers SET user_id = NULL WHERE id = ?").bind(p.id), bump(env, s.id)]);
    return { ok: true };
  }
  await env.DB.batch([
    env.DB.prepare("UPDATE splayers SET name = ?, paynow = ? WHERE id = ?").bind(str(body.name, 40, "Name"), str(body.paynow, 20, "PayNow", false), p.id),
    bump(env, s.id),
  ]);
  return { ok: true };
});

on("DELETE", "/api/splayers/:id", async ({ req, env, params }) => {
  const me = await auth(req, env);
  const p = await env.DB.prepare("SELECT id, session_id FROM splayers WHERE id = ?").bind(params[0]).first<{ id: string; session_id: string }>() ?? fail(404, "Player not found");
  const s = await sessionFor(env, p.session_id, me);
  needOwner(s, "remove players"); needLive(s);
  const used = await env.DB.prepare("SELECT 1 FROM matches WHERE session_id = ? AND (team_a LIKE ?2 OR team_b LIKE ?2) LIMIT 1").bind(s.id, `%"${p.id}"%`).first();
  if (used) fail(409, "This player is in a match. Delete their matches first.");
  await env.DB.batch([env.DB.prepare("DELETE FROM splayers WHERE id = ?").bind(p.id), bump(env, s.id)]);
  return { ok: true };
});

// --- matches
on("POST", "/api/sessions/:id/matches", async ({ req, env, params, body }) => {
  const me = await auth(req, env);
  const s = await sessionFor(env, params[0], me);
  needLive(s);
  const list: any[] = Array.isArray(body.matches) ? body.matches.slice(0, 200) : [];
  if (!list.length) fail(400, "No matches to add");
  const { results } = await env.DB.prepare("SELECT id FROM splayers WHERE session_id = ?").bind(s.id).all<{ id: string }>();
  const ids = new Set(results.map((x) => x.id));
  const sess = await env.DB.prepare("SELECT rules, stake FROM sessions WHERE id = ?").bind(s.id).first<{ rules: string; stake: number }>();
  const t = now();
  const stmts = list.map((m) => {
    const a: string[] = Array.isArray(m.a) ? m.a : [], b: string[] = Array.isArray(m.b) ? m.b : [];
    const all = [...a, ...b];
    if (!a.length || a.length !== b.length || a.length > 2) fail(400, "Each side needs one or two players");
    if (!all.every((x) => ids.has(x)) || new Set(all).size !== all.length) fail(400, "Pick different players from this session");
    const rules = cleanRules(s.sport, m.rules ?? JSON.parse(sess!.rules));
    if (rules.sport === "pickleball") rules.doubles = a.length === 2;
    return env.DB.prepare(`INSERT INTO matches (id, session_id, round_no, court, team_a, team_b, rules, first_server, log, status, stake, created_by, created_at, updated_at)
                           VALUES (?,?,?,?,?,?,?,?,'[]','scheduled',?,?,?,?)`)
      .bind(uuid(), s.id, Math.max(0, Math.round(Number(m.round_no) || 0)), Math.max(1, Math.round(Number(m.court) || 1)), JSON.stringify(a), JSON.stringify(b),
        JSON.stringify(rules), m.first_server === "B" ? "B" : "A", m.stake !== undefined ? money(m.stake) : sess!.stake, me.id, t, t);
  });
  await env.DB.batch([...stmts, bump(env, s.id)]);
  return { ok: true };
});

/** Change who's playing, the court, who serves first or the stake: only before the first rally. */
on("PATCH", "/api/matches/:id", async ({ req, env, params, body }) => {
  const me = await auth(req, env);
  const { m, s } = await matchFor(env, params[0], me);
  needLive(s);
  const started = JSON.parse(m.log).length > 0 || m.result;
  if (started && (body.a || body.b || body.first_server)) fail(409, "This match has started. Reset it first to change players or the server.");
  await env.DB.batch([
    env.DB.prepare("UPDATE matches SET first_server = COALESCE(?, first_server), court = COALESCE(?, court), stake = COALESCE(?, stake), updated_at = ? WHERE id = ?")
      .bind(body.first_server === "A" || body.first_server === "B" ? body.first_server : null, body.court ? Math.max(1, Math.round(Number(body.court))) : null,
        body.stake !== undefined ? money(body.stake) : null, now(), m.id),
    bump(env, s.id),
  ]);
  return { ok: true };
});

on("DELETE", "/api/matches/:id", async ({ req, env, params }) => {
  const me = await auth(req, env);
  const { m, s } = await matchFor(env, params[0], me);
  needLive(s);
  if (m.status === "done" && !s.owner) fail(403, "Only the organiser can delete a finished match");
  await env.DB.batch([env.DB.prepare("DELETE FROM matches WHERE id = ?").bind(m.id), bump(env, s.id)]);
  return { ok: true };
});

/** One rally. n = how many rallies the phone had already seen: stops a double tap or two phones scoring the same point. */
on("POST", "/api/matches/:id/rally", async ({ req, env, params, body }) => {
  const me = await auth(req, env);
  const { m, s } = await matchFor(env, params[0], me);
  needLive(s);
  if (m.result && JSON.parse(m.log).length === 0) fail(409, "A final score was typed in for this match. Reset it to score live.");
  const log: Side[] = JSON.parse(m.log);
  if (Number(body.n) !== log.length) fail(409, "The score changed on another phone.", { log });
  if (body.winner !== "A" && body.winner !== "B") fail(400, "Winner must be A or B");
  const rules: Rules = JSON.parse(m.rules);
  if (replay(rules, log, m.first_server as Side).done) fail(409, "This match is already over.", { log });
  log.push(body.winner);
  const st = replay(rules, log, m.first_server as Side);
  const out = outcomeOf(rules, st);
  const res = await env.DB.prepare("UPDATE matches SET log = ?, status = ?, result = ?, updated_at = ? WHERE id = ? AND log = ?")
    .bind(JSON.stringify(log), out ? "done" : "live", out ? JSON.stringify(out) : null, now(), m.id, m.log).run();
  if (!res.meta.changes) fail(409, "The score changed on another phone.");
  await bump(env, s.id).run();
  return { log, done: !!out };
});

on("POST", "/api/matches/:id/undo", async ({ req, env, params, body }) => {
  const me = await auth(req, env);
  const { m, s } = await matchFor(env, params[0], me);
  needLive(s);
  const log: Side[] = JSON.parse(m.log);
  if (!log.length) fail(409, "Nothing to undo.");
  if (Number(body.n) !== log.length) fail(409, "The score changed on another phone.", { log });
  log.pop();
  const res = await env.DB.prepare("UPDATE matches SET log = ?, status = ?, result = NULL, updated_at = ? WHERE id = ? AND log = ?")
    .bind(JSON.stringify(log), log.length ? "live" : "scheduled", now(), m.id, m.log).run();
  if (!res.meta.changes) fail(409, "The score changed on another phone.");
  await bump(env, s.id).run();
  return { log };
});

/** Type in a final score instead of scoring live. */
on("PUT", "/api/matches/:id/result", async ({ req, env, params, body }) => {
  const me = await auth(req, env);
  const { m, s } = await matchFor(env, params[0], me);
  needLive(s);
  const units = Array.isArray(body.units) ? body.units.slice(0, 5).map((u: any) => ({ a: Number(u?.a), b: Number(u?.b) })) : [];
  const out = checkResult(JSON.parse(m.rules), units);
  if (typeof out === "string") fail(400, out);
  await env.DB.batch([
    env.DB.prepare("UPDATE matches SET log = '[]', result = ?, status = 'done', updated_at = ? WHERE id = ?").bind(JSON.stringify(out), now(), m.id),
    bump(env, s.id),
  ]);
  return { ok: true };
});

on("POST", "/api/matches/:id/reset", async ({ req, env, params }) => {
  const me = await auth(req, env);
  const { m, s } = await matchFor(env, params[0], me);
  needLive(s);
  if (!(s.owner || m.created_by === me.id)) fail(403, "Only whoever added this match, or the organiser, can reset it");
  await env.DB.batch([
    env.DB.prepare("UPDATE matches SET log = '[]', result = NULL, status = 'scheduled', updated_at = ? WHERE id = ?").bind(now(), m.id),
    bump(env, s.id),
  ]);
  return { ok: true };
});

// --- settle (same rules as GolfShou)
on("POST", "/api/sessions/:id/finalize", async ({ req, env, params, body }) => {
  const me = await auth(req, env);
  const s = await sessionFor(env, params[0], me);
  needOwner(s, "finish the session");
  const { results } = await env.DB.prepare("SELECT id FROM splayers WHERE session_id = ?").bind(s.id).all<{ id: string }>();
  const ids = new Set(results.map((x) => x.id));
  const list: { from: string; to: string; amount: number }[] = Array.isArray(body.transfers) ? body.transfers : [];
  const t = now();
  const inserts = list.map((x) => {
    if (!ids.has(x.from) || !ids.has(x.to)) fail(400, "Transfer names a player outside this session");
    const amt = Math.round(Number(x.amount) * 100) / 100;
    if (!(amt > 0)) fail(400, "Transfer amounts must be positive");
    return env.DB.prepare("INSERT INTO payments (id, session_id, from_player, to_player, amount, status, created_at) VALUES (?,?,?,?,?,'pending',?)").bind(uuid(), s.id, x.from, x.to, amt, t);
  });
  await env.DB.batch([
    env.DB.prepare("DELETE FROM payments WHERE session_id = ?").bind(s.id),
    ...inserts,
    env.DB.prepare("UPDATE sessions SET status = 'finished' WHERE id = ?").bind(s.id),
    bump(env, s.id),
  ]);
  return { ok: true };
});

on("POST", "/api/sessions/:id/reopen", async ({ req, env, params }) => {
  const me = await auth(req, env);
  const s = await sessionFor(env, params[0], me);
  needOwner(s, "reopen the session");
  if (await env.DB.prepare("SELECT 1 FROM payments WHERE session_id = ? AND status <> 'pending'").bind(s.id).first()) fail(409, "Some transfers are already marked paid. Undo those first.");
  await env.DB.batch([
    env.DB.prepare("DELETE FROM payments WHERE session_id = ?").bind(s.id),
    env.DB.prepare("UPDATE sessions SET status = 'live' WHERE id = ?").bind(s.id),
    bump(env, s.id),
  ]);
  return { ok: true };
});

on("POST", "/api/payments/:id/status", async ({ req, env, params, body }) => {
  const me = await auth(req, env);
  const pay = await env.DB.prepare(
    `SELECT pm.id, pm.session_id, f.user_id AS payer, t.user_id AS payee FROM payments pm
       JOIN splayers f ON f.id = pm.from_player JOIN splayers t ON t.id = pm.to_player WHERE pm.id = ?`)
    .bind(params[0]).first<{ id: string; session_id: string; payer: string | null; payee: string | null }>() ?? fail(404, "Unknown transfer");
  const s = await sessionFor(env, pay.session_id, me);
  let stmt: D1PreparedStatement;
  if (body.status === "paid") {
    if (!(pay.payer === me.id || s.owner)) fail(403, "Only the payer or organiser can mark this paid");
    stmt = env.DB.prepare("UPDATE payments SET status = 'paid', paid_by = ?, paid_at = ? WHERE id = ? AND status = 'pending'").bind(me.id, now(), pay.id);
  } else if (body.status === "confirmed") {
    if (!(pay.payee === me.id || (pay.payee == null && s.owner))) fail(403, "Only the person receiving can confirm");
    stmt = env.DB.prepare("UPDATE payments SET status = 'confirmed', confirmed_by = ?, confirmed_at = ? WHERE id = ? AND status IN ('pending','paid')").bind(me.id, now(), pay.id);
  } else if (body.status === "pending") {
    if (!(pay.payer === me.id || pay.payee === me.id || s.owner)) fail(403, "Not your transfer");
    stmt = env.DB.prepare("UPDATE payments SET status = 'pending', paid_by = NULL, paid_at = NULL, confirmed_by = NULL, confirmed_at = NULL WHERE id = ?").bind(pay.id);
  } else return fail(400, "Unknown status");
  await env.DB.batch([stmt, bump(env, s.id)]);
  return { ok: true };
});

// --- joining
on("GET", "/api/join/:code", async ({ req, env, params }) => {
  const me = await auth(req, env);
  const s = await env.DB.prepare("SELECT id, sport, name, played_on, status, created_by FROM sessions WHERE invite_code = ?").bind(params[0].trim().toUpperCase())
    .first<{ id: string; sport: string; name: string; played_on: string; status: string; created_by: string }>();
  if (!s) return null;
  const { results } = await env.DB.prepare("SELECT id, name, user_id FROM splayers WHERE session_id = ? ORDER BY name").bind(s.id).all<{ id: string; name: string; user_id: string | null }>();
  return {
    id: s.id, sport: s.sport, name: s.name, played_on: s.played_on, status: s.status,
    already_member: s.created_by === me.id || results.some((p) => p.user_id === me.id),
    open_slots: results.filter((p) => !p.user_id).map(({ id, name }) => ({ id, name })),
  };
});

on("POST", "/api/join/:code", async ({ req, env, params, body }) => {
  const me = await auth(req, env);
  const s = await env.DB.prepare("SELECT id FROM sessions WHERE invite_code = ?").bind(params[0].trim().toUpperCase()).first<{ id: string }>() ?? fail(404, "No session with that code");
  if (await env.DB.prepare("SELECT 1 FROM splayers WHERE session_id = ? AND user_id = ?").bind(s.id, me.id).first()) return { id: s.id };
  if (body.player) {
    const res = await env.DB.prepare("UPDATE splayers SET user_id = ?, paynow = COALESCE(paynow, ?) WHERE id = ? AND session_id = ? AND user_id IS NULL")
      .bind(me.id, me.paynow, String(body.player), s.id).run();
    if (!res.meta.changes) fail(409, "That player has already been claimed. Ask the organiser to unlink it if it's you.");
    await bump(env, s.id).run();
  } else {
    await env.DB.batch([playerRow(env, s.id, body.name ? body.name : me.display_name, me.id, me.paynow), bump(env, s.id)]);
  }
  return { id: s.id };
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
          if (text.length > 200_000) fail(413, "Request too large");
          try { body = text ? JSON.parse(text) : {}; } catch { fail(400, "Bad JSON"); }
        }
        return json(await h({ req, env, params: m.slice(1).map(decodeURIComponent), body, url }));
      }
      return json({ error: "Not found" }, 404);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message, ...(e.extra ? { extra: e.extra } : {}) }, e.status);
      console.error(e);
      return json({ error: "Something went wrong on the server. Try again." }, 500);
    }
  },
} satisfies ExportedHandler<Env>;
