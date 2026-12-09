import { useEffect } from "react";
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { SessionProvider, useSession } from "./lib/session";
import { BRAND } from "./lib/sport";
import Login from "./pages/Login";
import Home from "./pages/Home";
import Profile from "./pages/Profile";
import NewSession from "./pages/NewSession";
import Join from "./pages/Join";
import SessionPage from "./session/SessionPage";
import MatchPage from "./session/MatchPage";

export const APP_NAME = BRAND.name;
const NEXT_KEY = "rs_next";

function Gate() {
  const { profile, loading } = useSession();
  const loc = useLocation();
  const nav = useNavigate();
  useEffect(() => { document.title = APP_NAME; }, []);
  useEffect(() => {
    if (!profile) return;
    let next: string | null = null;
    try { next = localStorage.getItem(NEXT_KEY); localStorage.removeItem(NEXT_KEY); } catch { /* storage blocked */ }
    if (next && next !== loc.pathname) nav(next, { replace: true });
  }, [profile]); // eslint-disable-line react-hooks/exhaustive-deps

  if (loading) return <div className="center muted">Loading…</div>;
  if (!profile) {
    if (loc.pathname !== "/") { try { localStorage.setItem(NEXT_KEY, loc.pathname); } catch { /* ignore */ } }
    return <Login />;
  }
  return (
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/profile" element={<Profile />} />
      <Route path="/new" element={<NewSession />} />
      <Route path="/join/:code" element={<Join />} />
      <Route path="/s/:id" element={<SessionPage />} />
      <Route path="/s/:id/m/:mid" element={<MatchPage />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export function TopBar({ title, back, right, children }: { title: string; back?: string; right?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <header className="topbar">
      <div className="topbar-in">
        {back ? <Link to={back} className="back" aria-label="Back">‹</Link> : <span className="brand-sm" aria-hidden="true"><i /></span>}
        <h1 className="title">{title}</h1>
        <div className="right">{right}</div>
      </div>
      {children}
    </header>
  );
}

export default function App() {
  return (
    <SessionProvider>
      <Gate />
    </SessionProvider>
  );
}
