import { describe, it, expect } from "vitest";
import { verifyIdToken, verifyFacebook, AuthError } from "./oidc";

const enc = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
async function setup() {
  const kp = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
  const jwk = { ...(await crypto.subtle.exportKey("jwk", kp.publicKey)), kid: "k1" };
  const sign = async (claims: Record<string, unknown>, kid = "k1") => {
    const h = enc({ alg: "RS256", kid }), p = enc(claims);
    const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", kp.privateKey, new TextEncoder().encode(`${h}.${p}`));
    return `${h}.${p}.${Buffer.from(sig).toString("base64url")}`;
  };
  const url = "https://example.test/jwks-" + Math.random();
  const get = async () => new Response(JSON.stringify({ keys: [jwk] }));
  return { sign, url, get };
}
const now = 1_800_000_000;
const good = { iss: "https://accounts.google.com", aud: "client-1", sub: "g-123", exp: now + 600, iat: now, nonce: "n1", name: "Wei Ling" };

describe("ID token check (Google / Apple)", () => {
  it("accepts a correctly signed token for our app, with the right nonce", async () => {
    const { sign, url, get } = await setup();
    const c = await verifyIdToken(await sign(good), { jwksUrl: url, issuers: ["https://accounts.google.com"], audience: "client-1", nonceHash: async (n) => n === "n1" }, get, now);
    expect(c.sub).toBe("g-123");
  });
  const reject = async (claims: Record<string, unknown>, opts: Partial<{ audience: string; kid: string; tamper: boolean; nonce: boolean }> = {}) => {
    const { sign, url, get } = await setup();
    let t = await sign(claims, opts.kid);
    if (opts.tamper) { const [h, , s] = t.split("."); t = `${h}.${enc({ ...claims, sub: "someone-else" })}.${s}`; }
    await expect(verifyIdToken(t, { jwksUrl: url, issuers: ["https://accounts.google.com"], audience: opts.audience ?? "client-1", nonceHash: async (n) => opts.nonce !== false && n === "n1" }, get, now)).rejects.toBeInstanceOf(AuthError);
  };
  it("rejects a token for another app", () => reject(good, { audience: "client-2" }));
  it("rejects a token from another issuer", () => reject({ ...good, iss: "https://evil.example" }));
  it("rejects an expired token", () => reject({ ...good, exp: now - 3600 }));
  it("rejects a token whose body was changed", () => reject(good, { tamper: true }));
  it("rejects a token signed with an unknown key", () => reject(good, { kid: "other" }));
  it("rejects a reused or unknown nonce", () => reject(good, { nonce: false }));
  it("rejects junk", async () => {
    await expect(verifyIdToken("not.a.token", { jwksUrl: "x", issuers: [], audience: "a" }, async () => new Response("{}"), now)).rejects.toBeInstanceOf(AuthError);
  });
});

describe("Facebook check", () => {
  const fb = (data: object, me: object = { id: "f-9", name: "Raj" }) => async (u: string) =>
    new Response(JSON.stringify(u.includes("debug_token") ? { data } : me));
  const T = "EAAB".padEnd(40, "x");
  it("accepts a token Facebook says was issued to our app", async () => {
    expect(await verifyFacebook(T, "app1", "sec", fb({ is_valid: true, app_id: "app1", user_id: "f-9" }))).toEqual({ sub: "f-9", name: "Raj" });
  });
  it("rejects a token issued to another app", async () => {
    await expect(verifyFacebook(T, "app1", "sec", fb({ is_valid: true, app_id: "app2", user_id: "f-9" }))).rejects.toBeInstanceOf(AuthError);
  });
  it("rejects an invalid token", async () => {
    await expect(verifyFacebook(T, "app1", "sec", fb({ is_valid: false }))).rejects.toBeInstanceOf(AuthError);
  });
});
