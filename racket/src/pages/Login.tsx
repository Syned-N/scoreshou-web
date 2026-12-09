import { useState } from "react";
import { useLocation } from "react-router-dom";
import { useSession } from "../lib/session";
import { errMsg } from "../lib/api";
import { BRAND } from "../lib/sport";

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
        <div className="ball" aria-hidden="true" />
        <h1 className="brand">{BRAND.a}<b>{BRAND.b}</b></h1>
        <p>Live {BRAND.noun} scoring on everyone's phone, mixed-partner rotations across your courts, standings, and who pays whom at the end.</p>
      </div>
      <div className="page narrow">
        <form className="card stack" onSubmit={go}>
          <b>{joining ? "Joining a session?" : "Welcome"}</b>
          <label className="lbl" htmlFor="wname">Your name, as your group knows you</label>
          <input id="wname" autoFocus value={name} maxLength={40} autoComplete="nickname" onChange={(e) => setName(e.target.value)} placeholder="e.g. Denys" />
          <button className="primary" disabled={busy || !name.trim()}>{busy ? "One moment…" : joining ? "Continue to the session" : "Start"}</button>
          <p className="small muted">No email or password. This phone remembers you. To use another phone later, open Profile and copy your phone link.</p>
          {err && <p className="err">{err}</p>}
        </form>
        <p className="small muted fine">{BRAND.name} keeps score and works out settlements. It never holds or moves money. Players pay each other directly.</p>
      </div>
    </div>
  );
}
