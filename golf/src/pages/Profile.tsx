import { useEffect, useState } from "react";
import { getTheme, setTheme, type ThemeChoice } from "../lib/theme";
import { useNavigate } from "react-router-dom";
import { useSession } from "../lib/session";
import { api, errMsg, getToken } from "../lib/api";
import { parsePayNow } from "../engine/paynow";
import { TopBar } from "../App";
import { SocialButtons, authConfig, type AuthConfig, type Provider } from "../lib/social";

interface Stats { rounds: number; net: number; won: number; lost: number; best: number; worst: number; prizes: { prize: string; won: number; bought: number }[] }
const cash = (v: number) => (v > 0 ? "+" : v < 0 ? "−" : "") + "$" + Math.abs(v).toLocaleString();

export default function Profile() {
  const { profile, refreshProfile, toast, signOut } = useSession();
  const [name, setName] = useState("");
  const [hcp, setHcp] = useState("");
  const [paynow, setPaynow] = useState("");
  const [busy, setBusy] = useState(false);
  const [armed, setArmed] = useState(false);
  const nav = useNavigate();
  const [stats, setStats] = useState<Stats | null>(null);
  useEffect(() => { api<Stats>("GET", "/stats").then(setStats).catch(() => setStats(null)); }, []);

  useEffect(() => {
    if (!profile) return;
    setName(profile.display_name || "");
    setHcp(profile.handicap == null ? "" : String(profile.handicap));
    setPaynow(profile.paynow || "");
  }, [profile]);

  const pnOk = !paynow.trim() || parsePayNow(paynow) != null;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!profile) return;
    setBusy(true);
    try {
      await api("PATCH", "/me", {
        display_name: name.trim().slice(0, 40),
        handicap: hcp.trim() === "" ? null : Number(hcp),
        paynow: paynow.trim() || null,
      });
      await refreshProfile();
      toast("Saved");
      nav("/");
    } catch (x) { toast(errMsg(x)); } finally { setBusy(false); }
  }

  const link = `${window.location.origin}/device#${getToken() || ""}`;
  async function copyLink() {
    try { await navigator.clipboard.writeText(link); toast("Phone link copied. Keep it private."); } catch { toast(link); }
  }
  function out() {
    if (!armed) { setArmed(true); setTimeout(() => setArmed(false), 3500); return; }
    signOut(); nav("/", { replace: true });
  }

  return (
    <>
      <TopBar title="Profile" back="/" />
      <div className="page narrow">
        {stats && stats.rounds > 0 && (
          <div className="card">
            <h2>Your record</h2>
            <div className="linerow"><span>Finished rounds</span><span className="v">{stats.rounds}</span></div>
            <div className="linerow"><span>Overall</span><span className={`v ${stats.net > 0 ? "pos" : stats.net < 0 ? "neg" : ""}`}>{cash(stats.net) || "$0"}</span></div>
            <div className="linerow"><span>Days up / down</span><span className="v">{stats.won} / {stats.lost}</span></div>
            {stats.best > 0 && <div className="linerow"><span>Best day</span><span className="v pos">{cash(stats.best)}</span></div>}
            {stats.prizes.map((p) => (
              <div className="linerow" key={p.prize}><span><span className="pill prize">{p.prize}</span></span><span className="small b">won {p.won} · bought {p.bought}</span></div>
            ))}
            <p className="small muted top-s">Counts rounds the organiser has finished. Lunch and other non-money games are kept separate from the money.</p>
          </div>
        )}
        <form className="card stack" onSubmit={save}>
          <label className="lbl" htmlFor="pname">Name your group knows you by</label>
          <input id="pname" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} required />
          <label className="lbl" htmlFor="phcp">Handicap index</label>
          <input id="phcp" type="number" step="0.1" inputMode="decimal" value={hcp} onChange={(e) => setHcp(e.target.value)} placeholder="e.g. 14.2" />
          <label className="lbl" htmlFor="ppn">PayNow mobile or UEN</label>
          <input id="ppn" inputMode="tel" value={paynow} onChange={(e) => setPaynow(e.target.value)} placeholder="9123 4567" />
          {!pnOk && <p className="err">Enter an 8-digit Singapore mobile (starting 8 or 9) or a UEN.</p>}
          <p className="small muted">Only players in your rounds see it, so they can pay you. It's added to rounds you're in.</p>
          <button className="primary" disabled={busy || !pnOk}>{busy ? "Saving…" : "Save"}</button>
        </form>

        <SignInCard />
        <ThemeCard />

        <div className="card stack">
          <b>Use GolfShou on another phone</b>
          <p className="small muted">Open this link on the other phone (or another browser) to sign in as you there. Anyone with it can act as you, so send it only to yourself.</p>
          <button onClick={copyLink}>Copy my phone link</button>
        </div>

        <div className="card row between">
          <span className="small muted">Signing out forgets you on this phone. Copy your phone link first.</span>
          <button className={armed ? "armed" : "ghost"} onClick={out}>{armed ? "Tap again" : "Sign out"}</button>
        </div>
      </div>
    </>
  );
}

/** Auto follows the phone's light or dark setting; Light and Night stay put. Saved on this phone only. */
const PNAME: Record<Provider, string> = { google: "Google", apple: "Apple", facebook: "Facebook" };

/** Link Google, Apple or Facebook to this player, so signing in on a new phone brings everything back. */
function SignInCard() {
  const { toast } = useSession();
  const [cfg, setCfg] = useState<AuthConfig | null>(null);
  const [mine, setMine] = useState<Provider[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [armed, setArmed] = useState<Provider | null>(null);
  const load = () => api<{ provider: Provider }[]>("GET", "/auth/identities").then((r) => setMine(r.map((x) => x.provider))).catch(() => setMine([]));
  useEffect(() => { authConfig().then(setCfg); load(); }, []);
  if (!cfg) return null;
  const on = (Object.keys(PNAME) as Provider[]).filter((p) => cfg[p]);
  const staging = import.meta.env.VITE_STAGE === "staging";
  if (!on.length && !mine.length && !staging) return null;
  async function unlink(p: Provider) {
    if (armed !== p) { setArmed(p); setTimeout(() => setArmed(null), 3500); return; }
    try { await api("DELETE", `/auth/identities/${p}`); setArmed(null); load(); toast(`${PNAME[p]} unlinked`); } catch (e) { toast(errMsg(e)); }
  }
  const left = on.filter((p) => !mine.includes(p));
  return (
    <div className="card stack">
      <b>Sign-in</b>
      <span className="small muted">Link an account you already have. Then on a new phone, sign in with it and your rounds come back. GolfShou only keeps the account's id, not your email or password.</span>
      {mine.map((p) => (
        <div className="idrow" key={p}><span>✓ {PNAME[p]}</span>
          <button className={`small ${armed === p ? "armed" : "ghost"}`} onClick={() => unlink(p)}>{armed === p ? "Unlink?" : "Unlink"}</button></div>
      ))}
      {left.length > 0 && <SocialButtons mode="link" only={left} onError={setErr} onDone={(r) => { setErr(null); if (r.linked) { toast(`${PNAME[r.linked]} linked`); load(); } }} />}
      {err && <p className="err">{err}</p>}
      {!on.length && staging && <span className="small muted">Staging: Google, Apple and Facebook sign-in are built but switched off until their app ids are added.</span>}
    </div>
  );
}

function ThemeCard() {
  const [t, setT] = useState<ThemeChoice>(getTheme);
  const pick = (v: ThemeChoice) => { setTheme(v); setT(v); };
  return (
    <div className="card stack">
      <b>Screen</b>
      <div className="seg themepick" role="group" aria-label="Screen theme">
        {(["auto", "light", "night"] as const).map((v) => (
          <button key={v} aria-pressed={t === v} onClick={() => pick(v)}>{{ auto: "Auto", light: "Light", night: "Night" }[v]}</button>
        ))}
      </div>
      <p className="small muted">{t === "auto" ? "Follows your phone's light or dark setting." : t === "light" ? "Always light. Easiest to read in sunshine." : "Always dark. Easier on the eyes at night."} Saved on this phone only.</p>
    </div>
  );
}
