import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, errMsg } from "../lib/api";
import { useSession } from "../lib/session";
import { sportName } from "../lib/sport";
import type { Session } from "../lib/types";
import { TopBar, APP_NAME } from "../App";
import Avatar from "../lib/Avatar";

export default function Home() {
  const { profile, toast } = useSession();
  const [list, setList] = useState<Session[] | null>(null);
  const [code, setCode] = useState("");
  const nav = useNavigate();
  useEffect(() => { api<Session[]>("GET", "/sessions").then(setList).catch((e) => { toast(errMsg(e)); setList([]); }); }, [toast]);
  return (
    <>
      <TopBar title={APP_NAME} right={<Link to="/profile" className="chip"><Avatar name={profile?.display_name || "?"} /><span className="ellipsis">{profile?.display_name || "Profile"}</span></Link>} />
      <div className="page">
        {profile && !profile.paynow && <Link to="/profile" className="notice block">Add your PayNow number so people can pay you after a session.</Link>}
        <Link to="/new" className="btn primary block">New session</Link>
        <form className="card row gap" onSubmit={(e) => { e.preventDefault(); if (code.trim()) nav(`/join/${code.trim().toUpperCase()}`); }}>
          <label htmlFor="joincode" className="sr">Invite code</label>
          <input id="joincode" placeholder="Invite code" value={code} maxLength={6} onChange={(e) => setCode(e.target.value.toUpperCase())} className="grow code-sm" />
          <button disabled={code.trim().length < 6}>Join</button>
        </form>
        <h2>Your sessions</h2>
        {list == null ? <p className="muted">Loading…</p> : list.length === 0 ? (
          <div className="card muted">No sessions yet. Start one, or open the invite link a friend sent you.</div>
        ) : (
          <div className="list">
            {list.map((s) => (
              <Link key={s.id} to={`/s/${s.id}`} className="list-item">
                <div className="grow min0">
                  <b className="ellipsis">{s.name}</b>
                  <span className="small muted ellipsis">{sportName(s.sport)} · {new Date(s.played_on + "T00:00").toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}</span>
                </div>
                <span className={`pill ${s.status}`}>{s.status === "live" ? "Live" : "Finished"}</span>
              </Link>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
