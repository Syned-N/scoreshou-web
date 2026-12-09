import { useMemo } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { useSession } from "../lib/session";
import { useSessionData } from "../lib/useSessionData";
import { sportName } from "../lib/sport";
import { TopBar } from "../App";
import MatchesTab from "./MatchesTab";
import StandingsTab from "./StandingsTab";
import SettleTab from "./SettleTab";
import PlayersTab from "./PlayersTab";

export type SData = ReturnType<typeof useSessionData> & {
  uid: string; isOwner: boolean; meId: string | null; live: boolean;
  nameOf: (pid: string) => string; team: (ids: string[]) => string; toast: (m: string) => void;
};

/** Shared helpers for every tab. */
export function useSData(id: string): SData {
  const { profile, toast } = useSession();
  const S = useSessionData(id);
  const uid = profile!.id;
  return useMemo(() => {
    const names = new Map(S.players.map((p) => [p.id, p.name]));
    const nameOf = (pid: string) => names.get(pid) || "Removed player";
    return {
      ...S, uid, toast,
      isOwner: S.session?.created_by === uid,
      meId: S.players.find((p) => p.user_id === uid)?.id ?? null,
      live: S.session?.status === "live",
      nameOf, team: (ids: string[]) => ids.map(nameOf).join(" & "),
    };
  }, [S, uid, toast]);
}

const TABS = [["matches", "Matches"], ["standings", "Standings"], ["settle", "Settle"], ["players", "Players"]] as const;

export default function SessionPage() {
  const { id = "" } = useParams();
  const [sp, setSp] = useSearchParams();
  const tab = sp.get("tab") || "matches";
  const d = useSData(id);
  if (!d.loaded) return <><TopBar title="Session" back="/" /><div className="center muted">Loading…</div></>;
  if (d.error || !d.session) return <><TopBar title="Session" back="/" /><div className="page"><div className="card">{d.error || "Session not found."}</div></div></>;
  const s = d.session;
  const doneN = d.matches.filter((m) => m.status === "done").length;
  return (
    <>
      <TopBar title={s.name} back="/" right={<span className={`pill ${s.status}`}>{s.status === "live" ? "Live" : "Finished"}</span>}>
        <div className="subline small muted ellipsis">{sportName(s.sport)} · {d.players.length} players · {doneN}/{d.matches.length} matches played</div>
        <nav className="tabs" aria-label="Session sections">
          {TABS.map(([k, label]) => (
            <button key={k} aria-current={tab === k ? "page" : undefined} onClick={() => { setSp({ tab: k }, { replace: true }); window.scrollTo(0, 0); }}>{label}</button>
          ))}
        </nav>
      </TopBar>
      <main className="page">
        {tab === "matches" && <MatchesTab d={d} />}
        {tab === "standings" && <StandingsTab d={d} />}
        {tab === "settle" && <SettleTab d={d} />}
        {tab === "players" && <PlayersTab d={d} />}
      </main>
    </>
  );
}
