import { useState } from "react";
import { useLocation } from "react-router-dom";
import { useSession } from "../lib/session";
import { errMsg } from "../lib/api";
import Shou from "../lib/Shou";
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
    try { await signUp(name.trim()); } catch (x) { setErr(errMsg(x)); } finally { setBusy(false); }
  }

  return (
    <div className="login">
      <div className="login-hero">
        <Shou size={56} main="#fff" dark="#D5F2E1" accent="#FFB37A" eye="#0E6B45" pole="#fff" />
        <h1 className="brand">Golf<b>Shou</b></h1>
        <p>Every side game, one scorecard. Match play and skins worked out as you go, and one tidy list of who pays whom at the 19th hole.</p>
      </div>
      <div className="page narrow">
        {notice && <div className="notice">{notice}</div>}
        {homeScreen && (
          <form className="card stack" onSubmit={useLink}>
            <b>Already using GolfShou in Safari?</b>
            <p className="small muted">In Safari, open GolfShou → your name (top right) → Copy my phone link. Then paste it here to carry on as you.</p>
            <label className="lbl" htmlFor="plink">Phone link</label>
            <input id="plink" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://golfshou.com/device#…" autoComplete="off" autoCapitalize="off" />
            <button className="primary" disabled={busy || !link.trim()}>Sign in as me</button>
            {linkErr && <p className="err">{linkErr}</p>}
          </form>
        )}
        <div className="card stack" hidden={!hasSocial}>
          <b>{joining ? "Joining a round?" : "Welcome"}</b>
          <span className="small muted">Sign in with an account you already have. On a new phone, the same account brings back your rounds.</span>
          <SocialButtons mode="signin" onError={setSocialErr} onDone={(r) => { setHasSocial(true); if (r.token) adopt(r.token, r.profile as Profile); }} onShown={setHasSocial} />
          {socialErr && <p className="err">{socialErr}</p>}
          <div className="orline">or just your name</div>
        </div>
        <form className="card stack" onSubmit={go}>
          <b>{hasSocial ? "Your name" : joining ? "Joining a round?" : homeScreen ? "New to GolfShou?" : "Welcome"}</b>
          <label className="lbl" htmlFor="wname">Your name, as your group knows you</label>
          <input id="wname" autoFocus={!homeScreen} value={name} maxLength={40} autoComplete="nickname" onChange={(e) => setName(e.target.value)} placeholder="e.g. Denys" />
          <button className="primary" disabled={busy || !name.trim()}>{busy ? "One moment…" : joining ? "Continue to the round" : "Start"}</button>
          <p className="small muted">No email or password. This phone remembers you. To use another phone later, open Profile and copy your phone link.</p>
          {err && <p className="err">{err}</p>}
        </form>
        <p className="small muted fine">GolfShou keeps score and works out settlements. It never holds or moves money. Players pay each other directly.</p>
      </div>
    </div>
  );
}
