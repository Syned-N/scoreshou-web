import { useCallback, useMemo, useRef } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { useSession } from "../lib/session";
import { useRound } from "../lib/useRound";
import { TopBar } from "../App";
import ScoreTab from "./ScoreTab";
import GamesTab from "./GamesTab";
import SettleTab from "./SettleTab";
import PlayersTab from "./PlayersTab";

export type RoundData = ReturnType<typeof useRound> & {
  uid: string;
  isOwner: boolean;
  meId: string | null;
  live: boolean;
  nameOf: (pid: string) => string;
  toast: (m: string) => void;
};

const TABS = [["players", "Players"], ["games", "Games"], ["score", "Score"], ["settle", "Settle"]] as const;
const ICONS = {
  players: <><circle cx="12" cy="8" r="4" /><path d="M4 20c1.500-4 4.500-6 8-6s6.500 2 8 6" /></>,
  games: <><path d="M6 21V4" /><path d="M6 4l11 4-11 4" /></>,
  score: <><rect x="4" y="4" width="16" height="16" rx="3" /><path d="M4 10h16M10 4v16" /></>,
  settle: <path d="M4 8h14l-4-4M20 16H6l4 4" />,
};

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
  const tab = tabParam || firstTab.current || "games";
  if (!R.loaded) return <><TopBar title="Round" back="/" /><div className="center muted">Loading round…</div></>;
  if (R.error || !R.round) return <><TopBar title="Round" back="/" /><div className="page"><div className="card">{R.error || "Round not found."}</div></div></>;

  const r = R.round;
  return (
    <>
      <TopBar
        title={r.name}
        back="/"
        right={<span className={`pill ${r.status}`}>{r.status === "live" ? "Live" : "Finished"}</span>}
      >
        <div className="subline small muted ellipsis">{r.course_name}{r.tee_name ? ` · ${r.tee_name} tees` : ""} · Par {r.par.reduce((a, b) => a + b, 0)} · {R.players.length} players · {R.games.length} games</div>
      </TopBar>
      <main className="page in-round">
        {tab === "score" && <ScoreTab d={data} />}
        {tab === "games" && <GamesTab d={data} />}
        {tab === "settle" && <SettleTab d={data} />}
        {tab === "players" && <PlayersTab d={data} />}
      </main>
      <nav className="tabbar" aria-label="Round sections">
        <div className="tabbar-in">
          {TABS.map(([k, label]) => (
            <button key={k} aria-current={tab === k ? "page" : undefined} onClick={() => { setSp({ tab: k }, { replace: true }); window.scrollTo(0, 0); }}>
              <svg viewBox="0 0 24 24" aria-hidden="true">{ICONS[k]}</svg>{label}
            </button>
          ))}
        </div>
      </nav>
    </>
  );
}
