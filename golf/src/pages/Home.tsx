import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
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
