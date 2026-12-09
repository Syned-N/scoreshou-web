import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, errMsg } from "../lib/api";
import { useSession } from "../lib/session";
import { BLANK, PRESETS, siValid } from "../lib/courses";
import { TopBar } from "../App";
import type { ScannedCourse, TeeInfo } from "../engine/scorecard";
import { shrinkPhoto } from "../lib/photo";

interface Guest { name: string; handicap: number; flight: number }

export function parseGuests(text: string): Guest[] {
  return text.split(/\n+/).map((l) => l.trim()).filter(Boolean).map((l) => {
    const [n, h, f] = l.split(/\s*[,\t]\s*/);
    return { name: (n || "").slice(0, 40), handicap: isNaN(Number(h)) ? 0 : Number(h || 0), flight: Math.max(1, Math.min(20, parseInt(f) || 1)) };
  }).filter((g) => g.name);
}

interface LibCourse { id: string; name: string; par: number[]; si: number[]; holes: number; tees: TeeInfo[]; source: string; uses: number }
interface Draft { name: string; par: number[]; si: number[]; holes: number; tees: TeeInfo[]; source: "scan" | "manual"; libraryId: string | null; warnings: string[]; confidence?: string }

const draftFrom = (c: { name: string; par: number[]; si: number[]; holes?: number; tees?: TeeInfo[] }, source: "scan" | "manual", libraryId: string | null, warnings: string[] = [], confidence?: string): Draft =>
  ({ name: c.name, par: [...c.par], si: [...c.si], holes: c.holes ?? 18, tees: c.tees ?? [], source, libraryId, warnings, confidence });

export default function NewRound() {
  const { profile, toast } = useSession();
  const nav = useNavigate();
  const [name, setName] = useState(() => new Date().toLocaleDateString(undefined, { weekday: "long" }) + " golf");
  const [date, setDate] = useState(() => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); });
  const [query, setQuery] = useState("");
  const [lib, setLib] = useState<LibCourse[] | null>(null);
  const [course, setCourse] = useState<Draft | null>(null);
  const [myFlight, setMyFlight] = useState(1);
  const [start, setStart] = useState<1 | 10>(1);
  const [tee, setTee] = useState("");
  const [cr, setCr] = useState("");
  const [slope, setSlope] = useState("");
  const [guests, setGuests] = useState("");
  const [busy, setBusy] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [photo, setPhoto] = useState<string | null>(null);

  // Shared course library, most-played first.
  useEffect(() => {
    const t = setTimeout(() => {
      api<LibCourse[]>("GET", `/courses?q=${encodeURIComponent(query.trim())}`)
        .then((data) => setLib(data.map((c) => ({ ...c, par: c.par.map(Number), si: c.si.map(Number), uses: Number(c.uses) }))))
        .catch(() => setLib([]));
    }, 250);
    return () => clearTimeout(t);
  }, [query]);

  const choices = useMemo(() => {
    const have = new Set((lib || []).map((c) => c.name.toLowerCase()));
    const presets = PRESETS.filter((p) => !have.has(p.name.toLowerCase()) && (!query.trim() || p.name.toLowerCase().includes(query.trim().toLowerCase())));
    return { lib: lib || [], presets };
  }, [lib, query]);

  function chooseTee(t: TeeInfo) {
    setTee(t.name); setCr(t.rating == null ? "" : String(t.rating)); setSlope(t.slope == null ? "" : String(t.slope));
  }
  function pickCourse(d: Draft) {
    setCourse(d); setTee(""); setCr(""); setSlope("");
    if (d.tees.length === 1) chooseTee(d.tees[0]);
  }

  async function scan(file: File | undefined) {
    if (!file) return;
    setScanning(true);
    try {
      const p = await shrinkPhoto(file);
      setPhoto((old) => { if (old) URL.revokeObjectURL(old); return p.url; });
      const c = await api<ScannedCourse>("POST", "/scan-card", { image: p.data, media_type: p.media_type });
      const known = (lib || []).find((l) => c.name && l.name.toLowerCase() === c.name.toLowerCase());
      pickCourse(draftFrom({ name: c.name || query.trim(), par: c.par, si: c.si, holes: c.holes, tees: c.tees.length ? c.tees : known?.tees ?? [] }, "scan", null, c.warnings, c.confidence));
    } catch (e) { toast(errMsg(e)); } finally { setScanning(false); }
  }
  function changeCourse() {
    setCourse(null);
    setPhoto((old) => { if (old) URL.revokeObjectURL(old); return null; });
  }

  const list = useMemo(() => parseGuests(guests), [guests]);
  const ok = name.trim() && course && course.name.trim() && siValid(course.si) && course.par.every((p) => p >= 3 && p <= 6);

  async function create() {
    if (!profile || !ok || !course) return;
    setBusy(true);
    const crN = parseFloat(cr), slN = parseInt(slope);
    const rating = crN > 50 && crN < 90 ? crN : null, sl = slN >= 55 && slN <= 155 ? slN : null;
    try {
      const r = await api<{ id: string }>("POST", "/rounds", {
        name: name.trim(), played_on: date, course_name: course.name.trim(), par: course.par, si: course.si,
        tee_name: tee.trim() || null, course_rating: rating, slope: sl, tees: course.tees, source: course.source,
        my_flight: myFlight, guests: list, start_hole: start,
      });
      nav(`/r/${r.id}?tab=players`, { replace: true });
    } catch (e) { toast(errMsg(e)); } finally { setBusy(false); }
  }

  const setHole = (k: "par" | "si", i: number, v: string) => {
    const n = parseInt(v);
    setCourse((c) => { if (!c) return c; const arr = [...c[k]]; arr[i] = isNaN(n) ? 0 : n; return { ...c, [k]: arr }; });
  };

  return (
    <>
      <TopBar title="New round" back="/" />
      <div className="page">
        <div className="card stack">
          <label className="lbl" htmlFor="rname">Round name</label>
          <input id="rname" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
          <label className="lbl" htmlFor="rdate">Date</label>
          <input id="rdate" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          <span className="lbl">Starting hole</span>
          <div className="seg" role="group" aria-label="Starting hole">
            <button aria-pressed={start === 1} onClick={() => setStart(1)}>Hole 1</button>
            <button aria-pressed={start === 10} onClick={() => setStart(10)}>Hole 10</button>
          </div>
        </div>

        <h2>Course</h2>
        {!course ? (
          <div className="card stack">
            <label className="lbl" htmlFor="csearch">Pick a course</label>
            <input id="csearch" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search courses" />
            <div className="list">
              {choices.lib.map((c) => (
                <button key={c.id} className="list-item" onClick={() => pickCourse(draftFrom(c, "manual", c.id))}>
                  <span className="grow min0" style={{ textAlign: "left" }}>
                    <b className="ellipsis">{c.name}</b>
                    <span className="small muted">Par {c.par.reduce((a, b) => a + b, 0)} · {c.tees.length ? `${c.tees.length} tee${c.tees.length > 1 ? "s" : ""}` : "no tee ratings yet"}</span>
                  </span>
                  <span className={`pill ${c.uses >= 3 ? "good" : ""}`}>{c.uses ? `${c.uses} round${c.uses > 1 ? "s" : ""}` : "New"}</span>
                </button>
              ))}
              {choices.presets.map((p) => (
                <button key={p.name} className="list-item" onClick={() => pickCourse(draftFrom(p, "manual", null))}>
                  <span className="grow min0" style={{ textAlign: "left" }}><b className="ellipsis">{p.name}</b><span className="small muted">Par {p.par.reduce((a, b) => a + b, 0)} · {p.note}</span></span>
                </button>
              ))}
              {lib && !choices.lib.length && !choices.presets.length && <p className="small muted">No course by that name yet. Type the card in.</p>}
            </div>
            <label className={`btn primary block${scanning ? " disabled" : ""}`} aria-busy={scanning}>
              {scanning ? "Reading the card…" : "Scan the scorecard"}
              <input type="file" accept="image/*" hidden disabled={scanning} onChange={(e) => { scan(e.target.files?.[0]); e.target.value = ""; }} />
            </label>
            {scanning ? <p className="small muted">Takes about 10 seconds.</p> : <p className="small muted">Lay the card flat in good light so the par and index rows are sharp.</p>}
            <button className="ghost" onClick={() => pickCourse(draftFrom({ ...BLANK, name: query.trim() }, "manual", null))}>Type the card in</button>
          </div>
        ) : (
          <div className="card stack">
            <div className="row between">
              <span className="row gap-s">
                {course.source === "scan" && <span className={`pill ${course.warnings.length ? "gold" : "good"}`}>{course.warnings.length ? "Scanned · check" : "Scanned"}</span>}
                {course.libraryId && <span className="pill good">From library</span>}
              </span>
              <button className="ghost small" onClick={changeCourse}>Change course</button>
            </div>
            <label className="lbl" htmlFor="cname">Course name</label>
            <input id="cname" value={course.name} onChange={(e) => setCourse({ ...course, name: e.target.value })} placeholder="e.g. Tanah Merah Garden" />
            {course.warnings.length > 0 && (
              <div className="notice stack-s">
                <b>Check these against the card</b>
                {course.warnings.map((w, i) => <span key={i} className="small">· {w}</span>)}
              </div>
            )}
            {course.source === "scan" && !course.warnings.length && <p className="small muted">Read cleanly. Glance over par and SI before you start.</p>}
            {photo && (
              <details open={course.warnings.length > 0}>
                <summary className="small">Your photo</summary>
                <img src={photo} alt="Scorecard photo" className="scan-photo" />
              </details>
            )}
            <div className="scroll-x">
              <table className="grid">
                <thead><tr><th className="sticky">Hole</th>{course.par.map((_, i) => <th key={i}>{i + 1}</th>)}</tr></thead>
                <tbody>
                  <tr><td className="sticky">Par</td>{course.par.map((v, i) => <td key={i}><input id={`par${i}`} className="cell" inputMode="numeric" value={v || ""} onChange={(e) => setHole("par", i, e.target.value)} /></td>)}</tr>
                  <tr><td className="sticky">SI</td>{course.si.map((v, i) => <td key={i}><input id={`si${i}`} className="cell" inputMode="numeric" value={v || ""} onChange={(e) => setHole("si", i, e.target.value)} /></td>)}</tr>
                </tbody>
              </table>
            </div>
            <p className="small">Par {course.par.reduce((a, b) => a + b, 0)}{!siValid(course.si) && <span className="err"> · SI must use each number 1–18 once</span>}</p>
            {course.tees.length > 0 && (
              <div className="stack-s">
                <span className="lbl">Which tees are you playing?</span>
                <div className="seg">
                  {course.tees.map((t) => (
                    <button key={t.name} aria-pressed={tee === t.name} onClick={() => chooseTee(t)}>
                      {t.name}{t.rating != null && t.slope != null ? ` · ${t.rating}/${t.slope}` : ""}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="row gap wrap">
              <label className="small">Tees <input id="rtee" className="w70" value={tee} onChange={(e) => setTee(e.target.value)} placeholder="Blue" /></label>
              <label className="small">Course rating <input id="rcr" className="w70" inputMode="decimal" value={cr} onChange={(e) => setCr(e.target.value)} placeholder="71.2" /></label>
              <label className="small">Slope <input id="rslope" className="w70" inputMode="numeric" value={slope} onChange={(e) => setSlope(e.target.value)} placeholder="128" /></label>
            </div>
            <p className="small muted">Rating and slope are optional. The course is saved for everyone on GolfShou when you create the round.</p>
          </div>
        )}

        <h2>Players</h2>
        <div className="card stack">
          <div className="row between">
            <span><b>{profile?.display_name || "You"}</b> <span className="muted small">hcp {profile?.handicap ?? "not set"}</span></span>
            <label className="small row gap-s">Flight <input id="myflight" type="number" min={1} max={20} className="cell" value={myFlight} onChange={(e) => setMyFlight(Math.max(1, parseInt(e.target.value) || 1))} /></label>
          </div>
          <label className="lbl" htmlFor="guests">Everyone else · name, handicap, flight</label>
          <textarea id="guests" rows={6} value={guests} onChange={(e) => setGuests(e.target.value)} placeholder={"Wei, 18, 1\nJason, 9, 2\nMarcus, 22, 2"} />
          <p className="small muted">{list.length ? `${list.length + 1} players. ` : ""}Friends tap the invite link and pick their name, so they can score on their own phone. Anyone who never joins stays a guest you score for.</p>
        </div>

        <button className="primary block" disabled={!ok || busy} onClick={create}>{busy ? "Creating…" : "Create round"}</button>
      </div>
    </>
  );
}
