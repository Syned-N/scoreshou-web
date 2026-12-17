import { useEffect, useState } from "react";
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { SessionProvider, useSession } from "./lib/session";
import Login from "./pages/Login";
import Home from "./pages/Home";
import Profile from "./pages/Profile";
import NewRound from "./pages/NewRound";
import Join from "./pages/Join";
import PastRounds from "./pages/PastRounds";
import RoundPage from "./round/RoundPage";
import { Pin } from "./lib/brand";
import Setup, { setupPending } from "./pages/Setup";

export const APP_NAME = "GolfShou";
const NEXT_KEY = "gs_next";

function Gate() {
  const { profile, loading } = useSession();
  const loc = useLocation();
  const nav = useNavigate();

  // After signing in, return to the page the person was trying to open (e.g. a join link).
  useEffect(() => {
    if (!profile) return;
    let next: string | null = null;
    try { next = localStorage.getItem(NEXT_KEY); localStorage.removeItem(NEXT_KEY); } catch { /* storage blocked */ }
    if (next && next !== loc.pathname) nav(next, { replace: true });
  }, [profile]); // eslint-disable-line react-hooks/exhaustive-deps

  const [setup, setSetup] = useState(setupPending);
  useEffect(() => { if (profile) setSetup(setupPending()); }, [profile?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (loading) return <div className="center muted">Loading…</div>;
  if (!profile) {
    if (loc.pathname !== "/") { try { localStorage.setItem(NEXT_KEY, loc.pathname); } catch { /* ignore */ } }
    return <Login />;
  }
  if (setup) return <Setup onDone={() => setSetup(false)} />;
  return (
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/profile" element={<Profile />} />
      <Route path="/new" element={<NewRound />} />
      <Route path="/rounds" element={<PastRounds />} />
      <Route path="/join/:code" element={<Join />} />
      <Route path="/r/:id" element={<RoundPage />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export function TopBar({ title, back, right, children }: { title: string; back?: string; right?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <header className="topbar">
      <div className="topbar-in">
        {back ? <Link to={back} className="back" aria-label="Back">‹</Link> : <span className="brand-sm" aria-hidden="true"><Pin size={22} /></span>}
        <h1 className="title">{title}</h1>
        <div className="right">{right}</div>
      </div>
      {children}
    </header>
  );
}

/** True only in `npm run build:staging` builds (see .env.staging). Live builds never set it. */
export const IS_STAGING = import.meta.env.VITE_STAGE === "staging";

export default function App() {
  return (
    <SessionProvider>
      {IS_STAGING && <div className="staging-bar" role="status">STAGING · test data only · not golfshou.com</div>}
      <Gate />
    </SessionProvider>
  );
}
