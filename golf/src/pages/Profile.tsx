import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useSession } from "../lib/session";
import { api, errMsg, getToken } from "../lib/api";
import { parsePayNow } from "../engine/paynow";
import { TopBar } from "../App";

export default function Profile() {
  const { profile, refreshProfile, toast, signOut } = useSession();
  const [name, setName] = useState("");
  const [hcp, setHcp] = useState("");
  const [paynow, setPaynow] = useState("");
  const [busy, setBusy] = useState(false);
  const [armed, setArmed] = useState(false);
  const nav = useNavigate();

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
