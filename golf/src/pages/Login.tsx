import Icon from "../lib/Icon";
import { useState } from "react";
import { useLocation } from "react-router-dom";
import { useSession } from "../lib/session";
import { errMsg } from "../lib/api";
import { Keeper, Scene, Wordmark } from "../lib/brand";
import { SETUP_KEY } from "./Setup";
import { isStandalone, tokenFromLink } from "../lib/install";
import { SocialButtons } from "../lib/social";
import type { Profile } from "../lib/types";

/** First visit on a phone: just a name. No email, no password. */
export default function Login() {
  const { signUp, signInWithToken, adopt, notice } = useSession();
  const [socialErr, setSocialErr] = useState<string | null>(null);
  const [hasSocial, setHasSocial] = useState(false);
  const [link, setLink] = useState("");
  const [linkErr, setLinkErr] = useState<string | null>(null);
  const homeScreen = isStandalone();

  async function useLink(e: React.FormEvent) {
    e.preventDefault();
    const t = tokenFromLink(link);
    if (!t) { setLinkErr("That doesn't look like a phone link. Copy it again from Profile."); return; }
    setBusy(true); setLinkErr(null);
    if (!(await signInWithToken(t))) setLinkErr("That phone link didn't work. Copy it again from Profile in Safari.");
    setBusy(false);
  }
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const joining = useLocation().pathname.startsWith("/join/");

  async function go(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true); setErr(null);
    // A new player goes through the profile steps next (skippable). Set first, so the switch to signed-in shows them.
    try { localStorage.setItem(SETUP_KEY, "1"); } catch { /* storage blocked: Home straight away */ }
    try { await signUp(name.trim()); } catch (x) { try { localStorage.removeItem(SETUP_KEY); } catch { /* */ } setErr(errMsg(x)); } finally { setBusy(false); }
  }

  return (
    <div className="login">
      <Scene name="home" />
      <div className="login-hero">
        <h1 className="sr">GolfShou</h1>
        <Wordmark size="lg" tagline />
        <Keeper mood="cheeky" size={280} className="hero-keeper" />
      </div>
      <div className="page narrow">
        {notice && <div className="notice">{notice}</div>}
        <form className="welcome-form stack" onSubmit={go}>
          {(joining || homeScreen) && <b>{joining ? "Joining a round?" : "New to GolfShou?"}</b>}
          <label className="sr" htmlFor="wname">Your name, as your group knows you</label>
          <div className="name-entry">
            <Icon name="person" />
            <input id="wname" value={name} maxLength={40} autoComplete="nickname" onChange={(e) => setName(e.target.value)} placeholder="Enter your name" />
          </div>
          <button className="primary" disabled={busy || !name.trim()}>{busy ? "One moment…" : joining ? "Continue to the round" : "Continue"}</button>
          <p className="signin-help">No email or password. This phone remembers you.</p>
          {err && <p className="err">{err}</p>}
        </form>
        {homeScreen && (
          <form className="card stack" onSubmit={useLink}>
            <b>Already using GolfShou in Safari?</b>
            <p className="small muted">In Safari, open GolfShou → your name (top left) → Copy my phone link. Then paste it here to carry on as you.</p>
            <label className="lbl" htmlFor="plink">Phone link</label>
            <input id="plink" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://golfshou.com/device#…" autoComplete="off" autoCapitalize="off" />
            <button className="primary" disabled={busy || !link.trim()}>Sign in as me</button>
            {linkErr && <p className="err">{linkErr}</p>}
          </form>
        )}
        <div className="card stack" hidden={!hasSocial}>
          <b>Been here before?</b>
          <span className="small muted">Sign in with an account you already have. On a new phone, the same account brings back your rounds.</span>
          <SocialButtons mode="signin" onError={setSocialErr} onDone={(r) => { setHasSocial(true); if (r.token) adopt(r.token, r.profile as Profile); }} onShown={setHasSocial} />
          {socialErr && <p className="err">{socialErr}</p>}
        </div>
        <p className="small muted fine">GolfShou keeps score and works out settlements. It never holds or moves money. Players pay each other directly.</p>
      </div>
    </div>
  );
}
