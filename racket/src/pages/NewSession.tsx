import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, errMsg } from "../lib/api";
import { useSession } from "../lib/session";
import { SPORT, defaultRules, type Sport } from "../lib/sport";
import { TopBar } from "../App";
import RulesForm from "../session/RulesForm";
import type { Rules } from "../engine/rally";

const today = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };

export default function NewSession() {
  const { profile, toast } = useSession();
  const nav = useNavigate();
  const [sport, setSport] = useState<Sport>(SPORT);
  const [name, setName] = useState(() => new Date().toLocaleDateString(undefined, { weekday: "long" }) + (SPORT === "padel" ? " padel" : " pickleball"));
  const [date, setDate] = useState(today);
  const [rules, setRules] = useState<Rules>(() => defaultRules(SPORT));
  const [courts, setCourts] = useState(1);
  const [stake, setStake] = useState("0");
  const [names, setNames] = useState("");
  const [busy, setBusy] = useState(false);
  const list = names.split(/[\n,]+/).map((x) => x.trim()).filter(Boolean);

  function pickSport(s: Sport) { setSport(s); setRules(defaultRules(s)); setName((n) => n.replace(/ (padel|pickleball)$/, s === "padel" ? " padel" : " pickleball")); }
  async function create() {
    setBusy(true);
    try {
      const r = await api<{ id: string }>("POST", "/sessions", { sport, name: name.trim(), played_on: date, rules, courts, stake: Number(stake) || 0, players: list });
      nav(`/s/${r.id}?tab=matches`, { replace: true });
    } catch (e) { toast(errMsg(e)); } finally { setBusy(false); }
  }

  return (
    <>
      <TopBar title="New session" back="/" />
      <div className="page">
        <div className="card stack">
          <div className="seg" role="group" aria-label="Sport">
            <button aria-pressed={sport === "pickleball"} onClick={() => pickSport("pickleball")}>Pickleball</button>
            <button aria-pressed={sport === "padel"} onClick={() => pickSport("padel")}>Padel</button>
          </div>
          <label className="lbl" htmlFor="sname">Session name</label>
          <input id="sname" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
          <label className="lbl" htmlFor="sdate">Date</label>
          <input id="sdate" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>

        <h2>Scoring</h2>
        <div className="card"><RulesForm rules={rules} set={setRules} /></div>
        <p className="small muted">You can change the rules for any single match later.</p>

        <h2>Courts and money</h2>
        <div className="card stack">
          <span className="lbl">Courts you have</span>
          <div className="seg" role="group" aria-label="Courts">
            {[1, 2, 3, 4].map((n) => <button key={n} aria-pressed={courts === n} onClick={() => setCourts(n)}>{n}</button>)}
          </div>
          <label className="lbl" htmlFor="sstake">$ per match, each player (0 for none)</label>
          <input id="sstake" inputMode="decimal" value={stake} onChange={(e) => setStake(e.target.value)} />
          <span className="small muted">Each player on the losing side pays one player on the winning side.</span>
        </div>

        <h2>Players</h2>
        <div className="card stack">
          <span><b>{profile?.display_name}</b> <span className="small muted">(you)</span></span>
          <label className="lbl" htmlFor="snames">Everyone else, one per line</label>
          <textarea id="snames" rows={6} value={names} onChange={(e) => setNames(e.target.value)} placeholder={"Wei\nJason\nMarcus"} />
          <p className="small muted">{list.length + 1} players. Friends tap the invite link and pick their name, so they can score on their own phone.</p>
        </div>

        <button className="primary block" disabled={!name.trim() || busy} onClick={create}>{busy ? "Creating…" : "Create session"}</button>
      </div>
    </>
  );
}
