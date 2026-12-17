import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { INSTALL_PARAM, isIOS, isStandalone } from "../lib/install";
import { api, errMsg } from "../lib/api";
import { useSession } from "../lib/session";
import type { GameDb, Round, RoundPlayer } from "../lib/types";
import { gameFlows, netBalances, playOrder, type Scores } from "../engine";
import { TopBar } from "../App";
import Avatar from "../lib/Avatar";
import Shou from "../lib/Shou";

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

  const liveRound = rounds?.find((r) => r.status === "live");
  const past = rounds?.filter((r) => r !== liveRound);
  const lastDone = past?.find((r) => r.status === "finished");
  const [joining, setJoining] = useState(false);
  const needsProfile = profile && (!profile.paynow || profile.handicap == null);

  return (
    <>
      <TopBar title="Rounds" right={<Link to="/profile" className="chip"><Avatar name={profile?.display_name || "?"} /><span className="ellipsis">{profile?.display_name || "Profile"}</span></Link>} />
      <div className="page">
        {/* The round in progress always comes first. */}
        {liveRound && <LiveCard r={liveRound} uid={profile!.id} />}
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
        <Clubhouse name={profile?.display_name || ""} />
        {lastDone && <PlayAgain r={lastDone} uid={profile!.id} />}
        <div className="grid2">
          <Link to="/new" className={`btn big ${liveRound ? "solid" : "primary"}`}>New round</Link>
          <button className="ghost big" aria-expanded={joining} onClick={() => setJoining(!joining)}>Join by code</button>
        </div>
        {joining && <form className="card row gap" onSubmit={(e) => { e.preventDefault(); if (code.trim()) nav(`/join/${code.trim().toUpperCase()}`); }}>
          <label htmlFor="joincode" className="sr">Invite code</label>
          <input id="joincode" placeholder="Invite code" value={code} maxLength={6} onChange={(e) => setCode(e.target.value.toUpperCase())} className="grow code-sm" />
          <button className="primary" disabled={code.trim().length < 6}>Join</button>
        </form>}

        <h2>{liveRound ? "Other rounds" : "Your rounds"}</h2>
        {past == null ? <p className="muted">Loading…</p> : past.length === 0 ? (liveRound ? <div className="card muted">No other rounds yet.</div> :
          <div className="card muted">No rounds yet. Start one, or open the invite link a friend sent you.</div>
        ) : (
          <div className="list">
            {past.map((r) => (
              <Link key={r.id} to={`/r/${r.id}`} className="list-item">
                <div className="grow min0">
                  <b className="ellipsis">{r.name}</b>
                  <span className="small muted ellipsis">{r.course_name} · {new Date(r.played_on + "T00:00").toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}</span>
                </div>
                {r.status === "finished" && r.my_net != null
                  ? <span className={`num pastnet ${r.my_net > 0 ? "pos" : r.my_net < 0 ? "neg" : "muted"}`}>{r.my_net > 0 ? "+" : r.my_net < 0 ? "−" : ""}${Math.abs(r.my_net).toLocaleString()}</span>
                  : <span className={`pill ${r.status}`}>{r.status === "live" ? "Live" : "Finished"}</span>}
              </Link>
            ))}
          </div>
        )}
      </div>
    </>
  );
}

interface Snap { round: Round; players: RoundPlayer[]; games: GameDb[]; scores: { player_id: string; hole: number; strokes: number }[] }

/** The round in progress: where the group is and how the signed-in player stands. */
function LiveCard({ r, uid }: { r: Round; uid: string }) {
  const [d, setD] = useState<Snap | null>(null);
  useEffect(() => { api<Snap>("GET", `/rounds/${r.id}`).then(setD).catch(() => setD(null)); }, [r.id]);
  let hole: number | null = null, mine: number | null = null;
  if (d) {
    const scores: Scores = {};
    d.players.forEach((p) => { scores[p.id] = Array(18).fill(null); });
    d.scores.forEach((x) => { if (scores[x.player_id]) scores[x.player_id][x.hole - 1] = x.strokes; });
    const course = { par: d.round.par.map(Number), si: d.round.si.map(Number), start: (d.round.start_hole === 10 ? 10 : 1) as 1 | 10 };
    const me = d.players.find((p) => p.user_id === uid);
    const group = d.players.filter((p) => !me || p.flight === me.flight);
    const order = playOrder(course);
    const open = order.find((h) => group.some((p) => scores[p.id][h] == null));
    hole = open == null ? null : open + 1;
    if (me) {
      const lite = d.players.map((p) => ({ id: p.id, name: p.name, handicap: Number(p.handicap) }));
      const nameOf = (id: string) => lite.find((p) => p.id === id)?.name || "";
      const flows = d.games.flatMap((g) => gameFlows(g, lite, course, scores, nameOf));
      mine = netBalances(flows, lite.map((p) => p.id), false)[me.id] ?? 0;
    }
  }
  const money = (v: number) => { const a = Math.round(Math.abs(v) * 100) / 100; return (v > 0 ? "+" : v < 0 ? "−" : "") + "$" + a.toLocaleString(undefined, { minimumFractionDigits: a % 1 ? 2 : 0, maximumFractionDigits: 2 }); };
  return (
    <section className="hero">
      <div className="row between">
        <span className="pill live">Live now</span>
        {d && <span className="dim small">{d.players.length} players</span>}
      </div>
      <div className="min0">
        <b className="big ellipsis" style={{ fontSize: 26 }}>{r.name}</b>
        <span className="dim ellipsis">{r.course_name}</span>
      </div>
      {d && (
        <div className="grid2">
          <div className="stat"><div className="k">{hole ? "On hole" : "Holes"}</div><div className="v">{hole ?? "All in"}{hole && <span style={{ fontSize: 18 }}> of 18</span>}</div></div>
          {mine != null && <div className="stat"><div className="k">You, so far</div><div className="v">{money(mine) || "$0"}</div></div>}
        </div>
      )}
      <Link to={`/r/${r.id}?tab=score`} className="btn onhero">Continue scoring</Link>
    </section>
  );
}

const greeting = () => { const h = new Date().getHours(); return h < 12 ? "Morning" : h < 18 ? "Afternoon" : "Evening"; };

/** The clubhouse welcome: Shou, a greeting and the player's record so far. */
function Clubhouse({ name }: { name: string }) {
  const [st, setSt] = useState<{ rounds: number; net: number; won: number; lost: number } | null>(null);
  useEffect(() => { api<{ rounds: number; net: number; won: number; lost: number }>("GET", "/stats").then(setSt).catch(() => setSt(null)); }, []);
  const n = st ? Math.round(st.net * 100) / 100 : 0;
  return (
    <section className="clubhouse">
      <Shou size={52} />
      <div className="min0">
        <b className="ellipsis">{greeting()}, {name.split(" ")[0]}</b>
        <span className="small muted">{st && st.rounds > 0
          ? <>{st.rounds} round{st.rounds === 1 ? "" : "s"} · <span className={n > 0 ? "pos b" : n < 0 ? "neg b" : "b"}>{n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n).toLocaleString(undefined, { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}</span> overall · {st.won} up, {st.lost} down</>
          : "Shou keeps the score. You play golf."}</span>
      </div>
    </section>
  );
}

/** Quick start for a returning group: same course, tees and players as the last finished round. */
function PlayAgain({ r, uid }: { r: Round; uid: string }) {
  const [ps, setPs] = useState<RoundPlayer[] | null>(null);
  useEffect(() => { api<{ players: RoundPlayer[] }>("GET", `/rounds/${r.id}`).then((d) => setPs(d.players)).catch(() => setPs(null)); }, [r.id]);
  if (!ps || ps.length < 2) return null;
  const others = ps.filter((p) => p.user_id !== uid);
  return (
    <Link to={`/new?again=${r.id}`} className="card again">
      <span className="small muted">Play again</span>
      <b className="ellipsis">{r.course_name}</b>
      <span className="row gap-s">
        <span className="avs">{others.slice(0, 5).map((p) => <Avatar key={p.id} name={p.name} />)}</span>
        <span className="small ellipsis grow min0">with {others.map((p) => p.name.split(" ")[0]).join(", ")}</span>
        <span className="go" aria-hidden="true">›</span>
      </span>
    </Link>
  );
}
