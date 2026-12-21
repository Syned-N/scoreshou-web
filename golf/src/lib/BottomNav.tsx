import Icon from "./Icon";
import { Link } from "react-router-dom";
import { useSession } from "./session";

/** The round the bottom bar's Players / Games / Score / Results open from outside a round: the live one, remembered on this phone. */
const KEY = "gs_live_round";
export function rememberLiveRound(id: string | null) {
  try { if (id) localStorage.setItem(KEY, id); else localStorage.removeItem(KEY); } catch { /* storage blocked */ }
}
function liveRound(): string | null { try { return localStorage.getItem(KEY); } catch { return null; } }

export type NavTab = "home" | "players" | "games" | "score" | "results";
const TABS: [NavTab, string][] = [["home", "Home"], ["players", "Players"], ["games", "Games"], ["score", "Score"], ["results", "Results"]];
/**
 * One bar on every screen after sign-in. Inside a round the four round tabs switch sections (onPick);
 * elsewhere they open the live round, or say there isn't one.
 */
export default function BottomNav({ active, roundId, onPick }: { active: NavTab | null; roundId?: string; onPick?: (t: NavTab) => void }) {
  const { toast } = useSession();
  const rid = roundId || liveRound();
  return (
    <nav className="tabbar" aria-label="Sections">
      <div className="tabbar-in">
        {TABS.map(([k, label]) => {
          const icon = <Icon name={k} />;
          const cur = active === k ? "page" : undefined;
          if (k === "home") return <Link key={k} to="/" aria-current={cur}>{icon}{label}</Link>;
          if (onPick) return <button key={k} aria-current={cur} onClick={() => onPick(k)}>{icon}{label}</button>;
          if (!rid) return <button key={k} className="off" aria-disabled="true" onClick={() => toast("Start or join a round first.")}>{icon}{label}</button>;
          return <Link key={k} to={`/r/${rid}?tab=${k}`} aria-current={cur}>{icon}{label}</Link>;
        })}
      </div>
    </nav>
  );
}
