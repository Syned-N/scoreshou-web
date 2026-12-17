// Checks the sign-in proof a phone brings back from Google, Apple or Facebook.
// Google and Apple give a signed ID token (a JWT): we check its signature against the provider's published
// keys, who issued it, who it is for (our app id), that it hasn't expired, and the one-time nonce.
// Facebook gives an access token: we ask Facebook's own debug_token endpoint whether it was issued to our app.

export interface Identity { sub: string; name: string | null }
export type Fetcher = (url: string) => Promise<Response>;

const b64uBytes = (s: string) => {
  const b = s.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b + "===".slice((b.length + 3) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};
const b64uJson = (s: string) => JSON.parse(new TextDecoder().decode(b64uBytes(s)));

export class AuthError extends Error {}
const bad = (m: string): never => { throw new AuthError(m); };

interface Jwk { kid?: string; kty: string; n: string; e: string; alg?: string }
const jwksCache = new Map<string, { at: number; keys: Jwk[] }>();

async function keysFor(url: string, get: Fetcher, fresh = false): Promise<Jwk[]> {
  const hit = jwksCache.get(url);
  if (hit && !fresh && Date.now() - hit.at < 3600_000) return hit.keys;
  const r = await get(url);
  if (!r.ok) bad("Couldn't reach the sign-in provider. Try again.");
  const keys = ((await r.json()) as { keys?: Jwk[] }).keys || [];
  jwksCache.set(url, { at: Date.now(), keys });
  return keys;
}

export interface JwtRules { jwksUrl: string; issuers: string[]; audience: string; nonceHash?: (nonce: string) => Promise<boolean> }

/** Verifies an RS256 ID token and returns its claims. Throws AuthError on anything wrong. */
export async function verifyIdToken(token: string, rules: JwtRules, get: Fetcher = fetch, nowSec = Math.floor(Date.now() / 1000)) {
  const parts = typeof token === "string" ? token.split(".") : [];
  if (parts.length !== 3) bad("That sign-in didn't come through. Try again.");
  const [h, p, s] = parts;
  let header: { alg?: string; kid?: string }, claims: Record<string, unknown>;
  try { header = b64uJson(h); claims = b64uJson(p); } catch { return bad("That sign-in didn't come through. Try again."); }
  if (header.alg !== "RS256") bad("Unsupported sign-in token.");
  let key = (await keysFor(rules.jwksUrl, get)).find((k) => k.kid === header.kid);
  if (!key) key = (await keysFor(rules.jwksUrl, get, true)).find((k) => k.kid === header.kid); // provider rotated its keys
  if (!key) bad("Sign-in key not recognised.");
  const ck = await crypto.subtle.importKey("jwk", { kty: key!.kty, n: key!.n, e: key!.e, alg: "RS256", ext: true }, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", ck, b64uBytes(s), new TextEncoder().encode(`${h}.${p}`));
  if (!ok) bad("Sign-in token signature is wrong.");
  if (!rules.issuers.includes(String(claims.iss))) bad("Sign-in token is from the wrong issuer.");
  const aud = claims.aud;
  if (!(aud === rules.audience || (Array.isArray(aud) && aud.includes(rules.audience)))) bad("Sign-in token is for a different app.");
  if (typeof claims.exp !== "number" || claims.exp < nowSec - 60) bad("That sign-in has expired. Try again.");
  if (typeof claims.iat === "number" && claims.iat > nowSec + 300) bad("Sign-in token is from the future.");
  if (typeof claims.sub !== "string" || !claims.sub) bad("Sign-in token has no account id.");
  if (rules.nonceHash) {
    if (typeof claims.nonce !== "string" || !(await rules.nonceHash(claims.nonce))) bad("That sign-in was already used or is too old. Try again.");
  }
  return claims as { sub: string; name?: string; email?: string; nonce?: string };
}

export const GOOGLE = { jwksUrl: "https://www.googleapis.com/oauth2/v3/certs", issuers: ["accounts.google.com", "https://accounts.google.com"] };
export const APPLE = { jwksUrl: "https://appleid.apple.com/auth/keys", issuers: ["https://appleid.apple.com"] };

/** Facebook: ask Facebook whether this access token was issued to our app, then read the person's id and name. */
export async function verifyFacebook(accessToken: string, appId: string, appSecret: string, get: Fetcher = fetch): Promise<Identity> {
  if (typeof accessToken !== "string" || accessToken.length < 20) bad("That sign-in didn't come through. Try again.");
  const G = "https://graph.facebook.com/v21.0";
  const dr = await get(`${G}/debug_token?input_token=${encodeURIComponent(accessToken)}&access_token=${encodeURIComponent(`${appId}|${appSecret}`)}`);
  if (!dr.ok) bad("Couldn't check the Facebook sign-in. Try again.");
  const d = ((await dr.json()) as { data?: { is_valid?: boolean; app_id?: string; user_id?: string } }).data;
  if (!d || !d.is_valid || String(d.app_id) !== String(appId) || !d.user_id) return bad("That Facebook sign-in isn't valid for GolfShou.");
  const me = await get(`${G}/me?fields=id,name&access_token=${encodeURIComponent(accessToken)}`);
  const m = me.ok ? ((await me.json()) as { id?: string; name?: string }) : {};
  if (m.id && m.id !== d.user_id) bad("That Facebook sign-in doesn't match.");
  return { sub: String(d.user_id), name: m.name || null };
}
