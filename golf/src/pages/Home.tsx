import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { INSTALL_PARAM, isIOS, isStandalone } from "../lib/install";
import { api, errMsg } from "../lib/api";
import { useSession } from "../lib/session";
import type { Round } from "../lib/types";
import { TopBar } from "../App";
import Avatar from "../lib/Avatar";

export default function Home() {
  const { profile, toast } = useSession();
  const [rounds, setRounds] = useState<Round[] | null>(null);
  const [code, setCode] = useState("");
  const nav = useNavigate();
  const loc = useLocation();
  const [installBusy, setInstallBusy] = useState(false);
  const [hideInstall, setHideInstall] = useState(() => { try { return localStorage.getItem("gs_hide_install") === "1"; } catch { return false; } });
  const showInstall = isIOS() && !isStandalone() && !hideInstall;
  const installReady = new URLSearchParams(loc.search).has(INSTALL_PARAM);

  async function prepareInstall() {
    setInstallBusy(true);
    try {
      const r = await api<{ code: string }>("POST", "/install-code");
      nav(`/?${INSTALL_PARAM}=${r.code}`, { replace: true });
    } catch (e) { toast(errMsg(e)); } finally { setInstallBusy(false); }
  }
  function dismissInstall() {
    setHideInstall(true);
    try { localStorage.setItem("gs_hide_install", "1"); } catch { /* storage blocked */ }
    if (installReady) nav("/", { replace: true });
  }

  useEffect(() => {
    api<Round[]>("GET", "/rounds").then(setRounds).catch((e) => { toast(errMsg(e)); setRounds([]); });
  }, [toast]);

  const needsProfile = profile && (!profile.paynow || profile.handicap == null);

  return (
    <>
      <TopBar title="Rounds" right={<Link to="/profile" className="chip"><Avatar name={profile?.display_name || "?"} /><span className="ellipsis">{profile?.display_name || "Profile"}</span></Link>} />
      <div className="page">
        {needsProfile && (
          <Link to="/profile" className="notice block">Add your handicap and PayNow number so rounds can set strokes and payouts for you.</Link>
        )}
        {showInstall && (
          <div className="card stack">
            {!installReady ? (
              <>
                <b>Put GolfShou on your Home Screen</b>
                <p className="small muted">Opens like an app and keeps you signed in. Tap below first, so the icon knows it's you.</p>
                <div className="row gap">
                  <button className="primary grow" disabled={installBusy} onClick={prepareInstall}>{installBusy ? "One moment…" : "Add to Home Screen"}</button>
                  <button className="ghost" onClick={dismissInstall}>Not now</button>
                </div>
              </>
            ) : (
              <>
                <b>Now add it</b>
                <span>1. Tap <b>Share</b> (the square with an arrow) in Safari's toolbar.</span>
                <span>2. Scroll down and tap <b>Add to Home Screen</b>, then <b>Add</b>.</span>
                <span>3. Open GolfShou from the Home Screen. You'll be signed in as {profile?.display_name}.</span>
                <p className="small muted">Do it within 30 minutes. Don't share this page's address: it signs in as you. Already added the old icon? Delete it and add this one.</p>
                <button className="ghost" onClick={dismissInstall}>Done</button>
              </>
            )}
          </div>
        )}
        <div className="row gap">
          <Link to="/new" className="btn primary grow">New round</Link>
        </div>
        <form className="card row gap" onSubmit={(e) => { e.preventDefault(); if (code.trim()) nav(`/join/${code.trim().toUpperCase()}`); }}>
          <label htmlFor="joincode" className="sr">Invite code</label>
          <input id="joincode" placeholder="Invite code" value={code} maxLength={6} onChange={(e) => setCode(e.target.value.toUpperCase())} className="grow code-sm" />
          <button disabled={code.trim().length < 6}>Join</button>
        </form>

        <h2>Your rounds</h2>
        {rounds == null ? <p className="muted">Loading…</p> : rounds.length === 0 ? (
          <div className="card muted">No rounds yet. Start one, or open the invite link a friend sent you.</div>
        ) : (
          <div className="list">
            {rounds.map((r) => (
              <Link key={r.id} to={`/r/${r.id}`} className="list-item">
                <div className="grow min0">
                  <b className="ellipsis">{r.name}</b>
                  <span className="small muted ellipsis">{r.course_name} · {new Date(r.played_on + "T00:00").toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}</span>
                </div>
                <span className={`pill ${r.status}`}>{r.status === "live" ? "Live" : "Finished"}</span>
              </Link>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
