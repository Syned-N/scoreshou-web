import { useState } from "react";
import { useLocation } from "react-router-dom";
import { useSession } from "../lib/session";
import { errMsg } from "../lib/api";

/** First visit on a phone: just a name. No email, no password. */
export default function Login() {
  const { signUp } = useSession();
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
        <div className="flag" aria-hidden="true" />
        <h1 className="brand">Golf<b>Shou</b></h1>
        <p>Every side game, one scorecard. Match play and skins worked out as you go, and one tidy list of who pays whom at the 19th hole.</p>
      </div>
      <div className="page narrow">
        <form className="card stack" onSubmit={go}>
          <b>{joining ? "Joining a round?" : "Welcome"}</b>
          <label className="lbl" htmlFor="wname">Your name, as your group knows you</label>
          <input id="wname" autoFocus value={name} maxLength={40} autoComplete="nickname" onChange={(e) => setName(e.target.value)} placeholder="e.g. Denys" />
          <button className="primary" disabled={busy || !name.trim()}>{busy ? "One moment…" : joining ? "Continue to the round" : "Start"}</button>
          <p className="small muted">No email or password. This phone remembers you. To use another phone later, open Profile and copy your phone link.</p>
          {err && <p className="err">{err}</p>}
        </form>
        <p className="small muted fine">GolfShou keeps score and works out settlements. It never holds or moves money. Players pay each other directly.</p>
      </div>
    </div>
  );
}
