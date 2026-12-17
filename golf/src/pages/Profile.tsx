import { useEffect, useState } from "react";
import { getTheme, setTheme, type ThemeChoice } from "../lib/theme";
import { useNavigate } from "react-router-dom";
import { useSession } from "../lib/session";
import { api, errMsg, getToken } from "../lib/api";
import { CURRENCIES, currencyForLocale, signedMoney } from "../engine/money";
import PayFields, { payBody, payError, payFromProfile, type PayValue } from "../lib/PayFields";
import BottomNav from "../lib/BottomNav";
import { getUnit, saveUnit } from "../lib/units";
import { Keeper } from "../lib/brand";
import Avatar from "../lib/Avatar";
import type { LengthUnit } from "../engine/money";
import { TopBar } from "../App";
import { SocialButtons, authConfig, type AuthConfig, type Provider } from "../lib/social";

interface Money { currency: string; rounds: number; net: number; best: number; worst: number }
interface Stats { rounds: number; won: number; lost: number; money: Money[]; prizes: { prize: string; won: number; bought: number }[] }

export default function Profile() {
  const { profile, refreshProfile, toast, signOut } = useSession();
  const [name, setName] = useState("");
  const [hcp, setHcp] = useState("");
  const [pay, setPay] = useState<PayValue>({ method: null, detail: "" });
  const [cur, setCur] = useState("SGD");
  const [busy, setBusy] = useState(false);
  const [armed, setArmed] = useState(false);
  const nav = useNavigate();
  const [stats, setStats] = useState<Stats | null>(null);
  useEffect(() => { api<Stats>("GET", "/stats").then(setStats).catch(() => setStats(null)); }, []);

  useEffect(() => {
    if (!profile) return;
    setName(profile.display_name || "");
    setHcp(profile.handicap == null ? "" : String(profile.handicap));
    setPay(payFromProfile(profile));
    setCur(profile.home_currency || currencyForLocale(navigator.language));
  }, [profile]);

  const pnOk = !payError(pay);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!profile) return;
    setBusy(true);
    try {
      await api("PATCH", "/me", {
        display_name: name.trim().slice(0, 40),
        handicap: hcp.trim() === "" ? null : Number(hcp),
        ...payBody(pay), home_currency: cur,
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
      <BottomNav active={null} />
      <div className="page narrow">
        <div className="profhead">
          <Avatar name={profile?.display_name || "?"} size="lg" />
          <div className="grow min0"><b className="ellipsis big">{profile?.display_name}</b><span className="small muted">Profile and settings</span></div>
          <Keeper mood="content" size={56} />
        </div>
        {stats && stats.rounds > 0 && (
          <div className="card">
            <h2>Your record</h2>
            <div className="linerow"><span>Finished rounds</span><span className="v">{stats.rounds}</span></div>
            {stats.money.map((m) => (
              <div className="linerow" key={m.currency}><span>Overall in {m.currency}{stats.money.length > 1 ? ` · ${m.rounds} round${m.rounds === 1 ? "" : "s"}` : ""}</span>
                <span className={`v num ${m.net > 0 ? "pos" : m.net < 0 ? "neg" : ""}`}>{signedMoney(m.net, m.currency)}</span></div>
            ))}
            <div className="linerow"><span>Days up / down</span><span className="v">{stats.won} / {stats.lost}</span></div>
            {stats.money.filter((m) => m.best > 0).map((m) => <div className="linerow" key={"b" + m.currency}><span>Best day{stats.money.length > 1 ? ` in ${m.currency}` : ""}</span><span className="v num pos">{signedMoney(m.best, m.currency)}</span></div>)}
            {stats.prizes.map((p) => (
              <div className="linerow" key={p.prize}><span><span className="pill prize">{p.prize}</span></span><span className="small b">won {p.won} · bought {p.bought}</span></div>
            ))}
            <p className="small muted top-s">Counts rounds the organiser has finished. Each currency is totalled on its own. Lunch and other non-money games are kept separate from the money.</p>
          </div>
        )}
        <form className="card stack" onSubmit={save}>
          <label className="lbl" htmlFor="pname">Name your group knows you by</label>
          <input id="pname" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} required />
          <label className="lbl" htmlFor="phcp">Handicap index</label>
          <input id="phcp" type="number" step="0.1" inputMode="decimal" value={hcp} onChange={(e) => setHcp(e.target.value)} placeholder="e.g. 14.2" />
          <PayFields value={pay} onChange={setPay} idp="ppay" currency={cur} />
          <p className="small muted">Only players in your rounds see it, so they can pay you. It's added to live rounds where you haven't set one.</p>
          <label className="lbl" htmlFor="pcur">Home currency</label>
          <select id="pcur" value={cur} onChange={(e) => setCur(e.target.value)}>
            {CURRENCIES.map((c) => <option key={c.code} value={c.code}>{c.code} · {c.name}</option>)}
          </select>
          <button className="primary" disabled={busy || !pnOk}>{busy ? "Saving…" : "Save"}</button>
        </form>

        <UnitCard />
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

/** Course lengths in metres or yards. Saved on this phone. */
function UnitCard() {
  const [u, setU] = useState<LengthUnit>(getUnit);
  const pick = (v: LengthUnit) => { saveUnit(v); setU(v); };
  return (
    <div className="card stack">
      <b>Course lengths</b>
      <div className="seg" role="group" aria-label="Course lengths in">
        <button aria-pressed={u === "m"} onClick={() => pick("m")}>Metres</button>
        <button aria-pressed={u === "yd"} onClick={() => pick("yd")}>Yards</button>
      </div>
      <p className="small muted">Used on New round. Saved on this phone only.</p>
    </div>
  );
}
