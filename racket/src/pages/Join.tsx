import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { api, errMsg } from "../lib/api";
import { useSession } from "../lib/session";
import { TopBar } from "../App";

interface Preview {
  id: string; name: string; played_on: string; status: string; already_member: boolean;
  open_slots: { id: string; name: string }[]; sport: string;
}

export default function Join() {
  const { code = "" } = useParams();
  const { toast, profile } = useSession();
  const nav = useNavigate();
  const [pv, setPv] = useState<Preview | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [myName, setMyName] = useState(profile?.display_name || "");
  useEffect(() => { if (profile?.display_name) setMyName((n) => n || profile.display_name); }, [profile]);

  useEffect(() => {
    api<Preview | null>("GET", `/join/${encodeURIComponent(code)}`).then((data) => {
      setPv(data);
      if (data && data.already_member) nav(`/s/${data.id}`, { replace: true });
    }).catch((e) => { toast(errMsg(e)); setPv(null); });
  }, [code, nav, toast]);

  async function join(player: string | null) {
    if (!player && !myName.trim()) { toast("Type your name first."); return; }
    setBusy(true);
    try {
      const r = await api<{ id: string }>("POST", `/join/${encodeURIComponent(code)}`, { player, name: myName.trim() });
      nav(`/s/${r.id}`, { replace: true });
    } catch (e) { toast(errMsg(e)); } finally { setBusy(false); }
  }

  return (
    <>
      <TopBar title="Join session" back="/" />
      <div className="page narrow">
        {pv === undefined ? <p className="muted">Looking up {code}…</p> : pv === null ? (
          <div className="card stack"><b>No session with code {code}</b><p className="muted">Check the code with whoever sent it. Codes are 6 letters and numbers.</p></div>
        ) : (
          <div className="stack">
            <div className="card">
              <b className="big">{pv.name}</b>
              <div className="muted small">{pv.sport === "padel" ? "Padel" : "Pickleball"} · {new Date(pv.played_on + "T00:00").toLocaleDateString()}</div>
            </div>
            {pv.open_slots.length > 0 && (
              <div className="card stack">
                <b>Which one are you?</b>
                {pv.open_slots.map((s) => (
                  <button key={s.id} className="slot" disabled={busy} onClick={() => join(s.id)}>
                    <span>{s.name}</span>
                  </button>
                ))}
              </div>
            )}
            <div className="card stack">
              <label className="lbl" htmlFor="myname">{pv.open_slots.length ? "Not listed? Your name" : "Your name"}</label>
              <input id="myname" value={myName} maxLength={40} onChange={(e) => setMyName(e.target.value)} placeholder="Name your group knows you by" />
              <button className={pv.open_slots.length ? "" : "primary"} disabled={busy || !myName.trim()} onClick={() => join(null)}>Join as {myName.trim() || "new player"}</button>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
