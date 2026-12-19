import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { INSTALL_PARAM, isIOS, isStandalone } from "../lib/install";
import { api, errMsg } from "../lib/api";
import { useSession } from "../lib/session";
import type { GameDb, Round, RoundPlayer } from "../lib/types";
import { playOrder, type Scores } from "../engine";
import { settleView } from "../engine/settle";
import { currencyOr, signedMoney } from "../engine/money";
import { EmptyState, Keeper, Scene, Wordmark } from "../lib/brand";
import BottomNav, { rememberLiveRound } from "../lib/BottomNav";
import Icon from "../lib/Icon";

function HomeShortcuts() {
  const sheet = useRef<HTMLDialogElement>(null);
  const [title, setTitle] = useState("Activity");

  return (
    <>
      <div className="home-shortcuts">
        {(["Activity", "Messages"] as const).map((name) => (
          <button key={name} aria-label={name} aria-haspopup="dialog" onClick={() => {
            setTitle(name);
            sheet.current?.showModal();
          }}>
            <Icon name={name === "Activity" ? "bell" : "message"} size={24} />
          </button>
        ))}
      </div>
      <dialog ref={sheet} className="shortcut-sheet" aria-labelledby="shortcut-title">
        <h2 id="shortcut-title">{title}</h2>
        <p>Coming soon</p>
        <form method="dialog"><button className="primary">Close</button></form>
      </dialog>
    </>
  );
}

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
  useEffect(() => { if (rounds) rememberLiveRound(liveRound?.id ?? null); }, [rounds, liveRound?.id]);
  const past = rounds?.filter((r) => r !== liveRound);
  const [joining, setJoining] = useState(false);
  const needsProfile = profile && ((!profile.paynow && !profile.pay_method) || profile.handicap == null);

  return (
    <>
      <header className="home-landscape">
        <Scene name="home" />
        <Link to="/profile" className="profile-link" aria-label="Your profile and settings">
          <Icon name="person" size={25} />
          <span className="ellipsis">{profile?.display_name || "Profile"}</span>
          <Icon name="down" size={16} />
        </Link>
        <HomeShortcuts />
        <Wordmark size="md" tagline />
        <Keeper mood="focused" size={212} />
      </header>
      <main className="page has-nav home-sheet">
        <div className="rounds-title">
          <h1>Rounds</h1>
          <Link to="/rounds">View all <Icon name="next" size={16} /></Link>
        </div>
        {/* The round in progress always comes first. */}
        {liveRound && <LiveCard r={liveRound} uid={profile!.id} />}
        <div className="home-actions">
          <Link to="/new" className="btn primary big"><Icon name="plus" />New round</Link>
          <button className="ghost big" aria-expanded={joining} onClick={() => setJoining(!joining)}><Icon name="players" />Join by code</button>
        </div>
        {joining && <form className="card row gap" onSubmit={(e) => { e.preventDefault(); if (code.trim()) nav(`/join/${code.trim().toUpperCase()}`); }}>
          <label htmlFor="joincode" className="sr">Invite code</label>
          <input id="joincode" placeholder="Invite code" value={code} maxLength={6} onChange={(e) => setCode(e.target.value.toUpperCase())} className="grow code-sm" />
          <button className="primary" disabled={code.trim().length < 6}>Join</button>
        </form>}

        {needsProfile && (
          <Link to="/profile" className="notice block">Add your handicap and how friends pay you, so rounds can set strokes and payouts for you.</Link>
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
        {past && past.length > 0 && <PlayAgain r={past[0]} uid={profile!.id} live={liveRound} />}

        {past && past.length > 0 && <h2>Other rounds</h2>}
        {past == null ? <EmptyState mood="focused" title="Loading your rounds…" /> : past.length === 0 ? (liveRound ? null :
          <EmptyState title="Shou up.">Start one with New round, or open the invite link a friend sent you.</EmptyState>
        ) : (
          <div className="list">
            {past.slice(0, 5).map((r) => (
              <Link key={r.id} to={`/r/${r.id}`} className="list-item">
                <div className="grow min0">
                  <b className="ellipsis">{r.name}</b>
                  <span className="small muted ellipsis">{r.course_name} · {new Date(r.played_on + "T00:00").toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}</span>
                </div>
                {r.status === "finished" && r.my_net != null
                  ? <span className={`num pastnet ${r.my_net > 0 ? "pos" : r.my_net < 0 ? "neg" : "muted"}`}>{signedMoney(r.my_net, currencyOr(r.currency))}</span>
                  : <span className={`pill ${r.status}`}>{r.status === "live" ? "Live" : "Finished"}</span>}
              </Link>
            ))}
          </div>
        )}
      </main>
      <BottomNav active="home" roundId={liveRound?.id} />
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
      mine = settleView(d.games, lite, course, scores, nameOf, currencyOr(d.round.currency), false).balances[me.id] ?? 0;
    }
  }
  const money = (v: number) => signedMoney(v, currencyOr(d?.round.currency ?? r.currency));
  return (
    <section className="live-round">
      <div className="row between">
        <div className="min0">
          <div className="row gap-s"><span className="live-badge">Live</span><b className="ellipsis">{r.name}</b></div>
          <span className="ellipsis">{r.course_name}</span>
          {d && <span className="player-count"><Icon name="players" size={18} />{d.players.length} players</span>}
        </div>
        {d && <div className="hole-count">{hole ? "Hole" : "Holes"}<b>{hole ? `${hole} of 18` : "All in"}</b></div>}
      </div>
      <div className="resume">
        {mine != null && <div>You so far<b className="num" data-sign={Math.sign(mine)}>{money(mine)}</b></div>}
        <Link to={`/r/${r.id}?tab=score`} className="btn primary">Continue scoring <Icon name="next" size={16} /></Link>
      </div>
    </section>
  );
}

/** Start the next round with the same group: course, tees and players come across for checking; nothing else does. */
function PlayAgain({ r, uid, live }: { r: Round; uid: string; live?: Round }) {
  const [d, setD] = useState<Snap | null>(null);
  useEffect(() => { api<Snap>("GET", `/rounds/${r.id}`).then(setD).catch(() => setD(null)); }, [r.id]);
  const others = d?.players.filter((p) => p.user_id !== uid).map((p) => p.name) ?? [];
  const when = new Date(r.played_on + "T00:00").toLocaleDateString(undefined, { day: "numeric", month: "short" });
  return (
    <section className="card stack again" aria-labelledby="again-h">
      <div className="min0">
        <b id="again-h">Play again</b>
        <div className="small muted ellipsis">{r.course_name}{d?.round.tee_name ? ` · ${d.round.tee_name} tees` : ""} · last played {when}</div>
      </div>
      {d && others.length > 0 && <div className="small">With {others.length <= 4 ? others.join(", ") : `${others.slice(0, 3).join(", ")} and ${others.length - 3} more`}</div>}
      {d && <span className="small muted">{d.games.length ? `${d.games.length} game${d.games.length === 1 ? "" : "s"} from last time to review` : "No games last time"}</span>}
      <Link to={`/new?again=${r.id}`} className="btn ghost big">{live ? "Set up the next round" : "Play again"}</Link>
      {!live && <span className="small muted">The Shou must go on.</span>}
    </section>
  );
}
