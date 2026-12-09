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

const TABS = [["games", "Games"], ["score", "Score"], ["settle", "Settle"], ["players", "Players"]] as const;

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
        <nav className="tabs" aria-label="Round sections">
          {TABS.map(([k, label]) => (
            <button key={k} aria-current={tab === k ? "page" : undefined} onClick={() => { setSp({ tab: k }, { replace: true }); window.scrollTo(0, 0); }}>{label}</button>
          ))}
        </nav>
      </TopBar>
      <main className={`page ${tab === "score" && R.players.length ? "with-tray" : ""}`}>
        {tab === "score" && <ScoreTab d={data} />}
        {tab === "games" && <GamesTab d={data} />}
        {tab === "settle" && <SettleTab d={data} />}
        {tab === "players" && <PlayersTab d={data} />}
      </main>
    </>
  );
}
