import { Link } from "react-router-dom";
import { useSession } from "./session";

/** The round the bottom bar's Players / Games / Score / Settle open from outside a round: the live one, remembered on this phone. */
const KEY = "gs_live_round";
export function rememberLiveRound(id: string | null) {
  try { if (id) localStorage.setItem(KEY, id); else localStorage.removeItem(KEY); } catch { /* storage blocked */ }
}
function liveRound(): string | null { try { return localStorage.getItem(KEY); } catch { return null; } }

export type NavTab = "home" | "players" | "games" | "score" | "settle";
const TABS: [NavTab, string][] = [["home", "Home"], ["players", "Players"], ["games", "Games"], ["score", "Score"], ["settle", "Settle"]];
const ICONS: Record<NavTab, React.ReactNode> = {
  home: <><path d="M4 11l8-7 8 7" /><path d="M6 10v10h12V10" /></>,
  players: <><circle cx="12" cy="8" r="4" /><path d="M4 20c1.5-4 4.5-6 8-6s6.5 2 8 6" /></>,
  games: <><path d="M6 21V4" /><path d="M6 4l11 4-11 4" /></>,
  score: <><rect x="4" y="4" width="16" height="16" rx="3" /><path d="M4 10h16M10 4v16" /></>,
  settle: <path d="M4 8h14l-4-4M20 16H6l4 4" />,
};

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
          const icon = <svg viewBox="0 0 24 24" aria-hidden="true">{ICONS[k]}</svg>;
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
