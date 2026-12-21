import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { useSession } from "../lib/session";
import { useRound } from "../lib/useRound";
import { TopBar } from "../App";
import ScoreTab from "./ScoreTab";
import GamesTab from "./GamesTab";
import ResultsTab from "./ResultsTab";
import PlayersTab from "./PlayersTab";
import FinishedTab from "./FinishedTab";
import BottomNav, { rememberLiveRound } from "../lib/BottomNav";
import { EmptyState, Scene } from "../lib/brand";
import { currencyOr } from "../engine/money";

export type RoundData = ReturnType<typeof useRound> & {
  uid: string;
  isOwner: boolean;
  meId: string | null;
  live: boolean;
  nameOf: (pid: string) => string;
  toast: (m: string) => void;
};

type Tab = "players" | "games" | "score" | "settle" | "done";
// "done" is Round finished: reached from Score after the last hole, not from the bar.
const ROUND_TABS: Tab[] = ["players", "games", "score", "settle", "done"];

// A local welcome only. Never write to the round or replace a sync message.
const welcomed = new Set<string>();
function RoundWelcome({ roundId }: { roundId: string }) {
  const key = `gs_welcome_${roundId}`;
  const [visible, setVisible] = useState(() => {
    if (welcomed.has(key)) return false;
    try { return !localStorage.getItem(key); } catch { return true; }
  });
  useEffect(() => {
    if (!visible) return;
    welcomed.add(key);
    try { localStorage.setItem(key, "1"); } catch { /* In-memory fallback above. */ }
    const timer = window.setTimeout(() => setVisible(false), 2100);
    return () => window.clearTimeout(timer);
  }, [key, visible]);
  return visible ? <div className="toast round-welcome" role="status">It's Shou-time.</div> : null;
}

export default function RoundPage() {
  const { id = "" } = useParams();
  const [sp, setSp] = useSearchParams();
  const tabParam = sp.get("tab");
  const { profile, toast } = useSession();
  const onErr = useCallback((m: string) => toast(m), [toast]);
  const R = useRound(id, onErr);
  const uid = profile!.id;

  const data: RoundData = useMemo(() => {
    const names = new Map(R.players.map((p) => [p.id, p.name]));
    return {
      ...R,
      uid,
      isOwner: R.round?.created_by === uid,
      meId: R.players.find((p) => p.user_id === uid)?.id ?? null,
      live: R.round?.status === "live",
      nameOf: (pid: string) => names.get(pid) || "Removed player",
      toast,
    };
  }, [R, uid, toast]);

  // Open on Games until the round has games, then on Score. Decided once per visit so it doesn't jump mid-setup.
  const firstTab = useRef<string | null>(null);
  if (R.loaded && firstTab.current == null) firstTab.current = R.games.length ? "score" : "games";
  const tab = (ROUND_TABS as string[]).includes(tabParam || "") ? tabParam as Tab : (firstTab.current || "games") as Tab;
  // The bottom bar's round tabs open this round from Home while it's live.
  useEffect(() => { if (R.round?.status === "live") rememberLiveRound(R.round.id); }, [R.round?.status, R.round?.id]);
  if (!R.loaded) return <><TopBar title="Round" back="/" /><div className="page">{tab === "settle" ? <span className="muted">Loading the round…</span> : <EmptyState mood="focused" title="Loading the round…">Scores and games come in a moment.</EmptyState>}</div></>;
  if (R.error || !R.round) return <><TopBar title="Round" back="/" /><div className="page"><div className="card">{R.error || "Round not found."}</div></div></>;

  const r = R.round;
  const cur = currencyOr(r.currency);
  return (
    <>
      <Scene name="round" k={r.id} />
      {data.live && <RoundWelcome key={r.id} roundId={r.id} />}
      <TopBar
        title={r.name}
        back="/"
        right={R.saving ? <span className="pill saving" role="status">Saving…</span> : <span className={`pill ${r.status}`}>{r.status === "live" ? "Live" : "Finished"}</span>}
      >
        <div className="subline">
          <span className="small muted ellipsis">{r.course_name}{r.tee_name ? ` · ${r.tee_name} tees` : ""} · Par {r.par.reduce((a, b) => a + b, 0)}</span>
          <button className="infochip" onClick={() => { setSp({ tab: "players" }, { replace: true }); window.scrollTo(0, 0); }}
            aria-label={`${R.players.length} players, ${R.games.length} games, played in ${cur}. Open Players.`}>
            {R.players.length} {R.players.length === 1 ? "player" : "players"} · {R.games.length} {R.games.length === 1 ? "game" : "games"} · {cur}
          </button>
        </div>
      </TopBar>
      <main className="page in-round">
        {tab === "score" && <ScoreTab d={data} />}
        {tab === "games" && <GamesTab d={data} />}
        {tab === "settle" && <ResultsTab d={data} />}
        {tab === "players" && <PlayersTab d={data} />}
        {tab === "done" && <FinishedTab d={data} onSettle={() => { setSp({ tab: "settle" }, { replace: true }); window.scrollTo(0, 0); }} />}
      </main>
      <BottomNav active={tab === "done" ? "score" : tab} roundId={r.id} onPick={(k) => {
        if (k === "home") return;
        setSp({ tab: k }, { replace: true }); window.scrollTo(0, 0);
      }} />
    </>
  );
}
