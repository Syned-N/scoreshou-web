import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import Avatar from "../lib/Avatar";
import type { Round, RoundPlayer } from "../lib/types";
import { api, errMsg } from "../lib/api";
import { useSession } from "../lib/session";
import { BLANK, PRESETS, siValid } from "../lib/courses";
import { TopBar } from "../App";
import { estimateSi, type ScannedCourse, type TeeInfo } from "../engine/scorecard";
import { shrinkPhoto } from "../lib/photo";

interface Guest { name: string; handicap: number; flight: number }
/** A player row being edited: handicap kept as typed, so "12." can become "12.4". */
interface PlayerDraft { name: string; hcp: string; flight: number }

export function parseGuests(text: string): Guest[] {
  return text.split(/\n+/).map((l) => l.trim()).filter(Boolean).map((l) => {
    const [n, h, f] = l.split(/\s*[,\t]\s*/);
    return { name: (n || "").slice(0, 40), handicap: isNaN(Number(h)) ? 0 : Number(h || 0), flight: Math.max(1, Math.min(20, parseInt(f) || 1)) };
  }).filter((g) => g.name);
}

interface LibCourse { id: string; name: string; par: number[]; si: number[]; holes: number; tees: TeeInfo[]; source: string; uses: number }
type Source = "scan" | "manual" | "web";
interface Draft {
  name: string; par: number[]; si: number[]; holes: number; tees: TeeInfo[]; source: Source; libraryId: string | null;
  warnings: string[]; confidence?: string; lengths: number[] | null; siEstimated: boolean;
}

const draftFrom = (c: { name: string; par: number[]; si: number[]; holes?: number; tees?: TeeInfo[]; lengths?: number[] | null; siEstimated?: boolean },
  source: Source, libraryId: string | null, warnings: string[] = [], confidence?: string): Draft =>
  ({ name: c.name, par: [...c.par], si: [...c.si], holes: c.holes ?? 18, tees: c.tees ?? [], source, libraryId, warnings, confidence,
     lengths: c.lengths ? [...c.lengths] : null, siEstimated: !!c.siEstimated });

const fromScan = (c: ScannedCourse, fallbackName: string, knownTees: TeeInfo[], source: Source) =>
  draftFrom({ name: c.name || fallbackName, par: c.par, si: c.si, holes: c.holes, tees: c.tees.length ? c.tees : knownTees, lengths: c.lengths, siEstimated: c.siEstimated }, source, null, c.warnings, c.confidence);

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
  const [players, setPlayers] = useState<PlayerDraft[]>([]);
  const [pasting, setPasting] = useState(false);
  const [paste, setPaste] = useState("");
  const [sp] = useSearchParams();
  const again = sp.get("again");
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState<1 | 2>(1);
  const [scanning, setScanning] = useState(false);
  const [photo, setPhoto] = useState<string | null>(null);
  const [webOpen, setWebOpen] = useState(false);
  const [webUrl, setWebUrl] = useState("");

  // "Play again": same course, tees and group as an earlier round; straight to the players step.
  useEffect(() => {
    if (!again || !profile) return;
    api<{ round: Round & { course_name: string; par: number[]; si: number[]; tee_name?: string | null; course_rating?: number | null; slope?: number | null; course_id?: string | null }; players: RoundPlayer[] }>("GET", `/rounds/${encodeURIComponent(again)}`)
      .then(({ round: r, players: ps }) => {
        const me = ps.find((p) => p.user_id === profile.id);
        pickCourse(draftFrom({ name: r.course_name, par: r.par.map(Number), si: r.si.map(Number) }, "manual", r.course_id ?? null));
        setTee(r.tee_name || ""); setCr(r.course_rating == null ? "" : String(r.course_rating)); setSlope(r.slope == null ? "" : String(r.slope));
        if (me) setMyFlight(Number(me.flight) || 1);
        setPlayers(ps.filter((p) => p !== me).map((p) => ({ name: p.name, hcp: String(Number(p.handicap)), flight: Number(p.flight) || 1 })));
        if (r.start_hole === 10) setStart(10);
        setStep(2);
      })
      .catch((e) => toast(errMsg(e)));
  }, [again, profile?.id]); // eslint-disable-line react-hooks/exhaustive-deps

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
      pickCourse(fromScan(c, query.trim(), knownTees(c.name), "scan"));
    } catch (e) { toast(errMsg(e)); } finally { setScanning(false); }
  }
  const knownTees = (n: string) => (lib || []).find((l) => n && l.name.toLowerCase() === n.toLowerCase())?.tees ?? [];
  async function importWeb() {
    if (!webUrl.trim()) return;
    setScanning(true);
    try {
      const url = /^https?:\/\//i.test(webUrl.trim()) ? webUrl.trim() : `https://${webUrl.trim()}`;
      const c = await api<ScannedCourse>("POST", "/import-card", { url });
      pickCourse(fromScan(c, query.trim(), knownTees(c.name), "web"));
      setWebOpen(false);
    } catch (e) { toast(errMsg(e)); } finally { setScanning(false); }
  }
  function estimate() {
    setCourse((c) => {
      if (!c) return c;
      const lens = c.lengths && c.lengths.filter((v) => v > 50).length >= 16 ? c.lengths : null;
      const note = `SI is estimated from ${lens ? "hole lengths and par" : "par only"}. Agree it with your group before you tee off, or ask the caddie or starter and type it in.`;
      return { ...c, si: estimateSi(c.par, lens), siEstimated: true, lengths: c.lengths ?? Array(18).fill(0),
        warnings: [...c.warnings.filter((w) => !/stroke index|SI is estimated/i.test(w)), note] };
    });
  }
  function changeCourse() {
    setCourse(null);
    setPhoto((old) => { if (old) URL.revokeObjectURL(old); return null; });
  }

  const list: Guest[] = useMemo(() => players.filter((g) => g.name.trim()).map((g) => ({ name: g.name.trim(), handicap: Number(g.hcp.replace(",", ".")) || 0, flight: g.flight })), [players]);
  const setP = (k: number, patch: Partial<PlayerDraft>) => setPlayers((ps) => ps.map((g, j) => (j === k ? { ...g, ...patch } : g)));
  const addPlayer = () => setPlayers((ps) => [...ps, { name: "", hcp: "", flight: ps.length ? ps[ps.length - 1].flight : myFlight }]);
  function addPasted() {
    const more = parseGuests(paste);
    if (more.length) setPlayers((ps) => [...ps.filter((g) => g.name.trim()), ...more.map((g) => ({ name: g.name, hcp: String(g.handicap), flight: g.flight }))]);
    setPaste(""); setPasting(false);
  }
  const courseOk = !!course && !!course.name.trim() && siValid(course.si) && course.par.every((p) => p >= 3 && p <= 6);
  const ok = name.trim() && courseOk;

  async function create() {
    if (!profile || !ok || !course) return;
    setBusy(true);
    const crN = parseFloat(cr), slN = parseInt(slope);
    const rating = crN > 50 && crN < 90 ? crN : null, sl = slN >= 55 && slN <= 155 ? slN : null;
    try {
      const r = await api<{ id: string }>("POST", "/rounds", {
        name: name.trim(), played_on: date, course_name: course.name.trim(), par: course.par, si: course.si,
        tee_name: tee.trim() || null, course_rating: rating, slope: sl, tees: course.tees, source: course.siEstimated ? "estimated" : course.source,
        my_flight: myFlight, guests: list, start_hole: start,
      });
      toast("Round created. The invite link is on the Players tab.");
      nav(`/r/${r.id}?tab=games&add=1`, { replace: true });
    } catch (e) { toast(errMsg(e)); } finally { setBusy(false); }
  }

  const setHole = (k: "par" | "si" | "lengths", i: number, v: string) => {
    const n = parseInt(v);
    setCourse((c) => {
      if (!c) return c;
      const arr = [...(c[k] ?? Array(18).fill(0))]; arr[i] = isNaN(n) ? 0 : n;
      // Typing an index yourself means it's no longer an estimate.
      return { ...c, [k]: arr, ...(k === "si" ? { siEstimated: false } : {}) };
    });
  };

  return (
    <>
      <TopBar title="New round" back="/" />
      <div className="page">
        <div className="steps" aria-label={`Step ${step} of 3`}>
          <div className={step === 1 ? "on" : "done"}>1 Course</div>
          <div className={step === 2 ? "on" : ""}>2 Players</div>
          <div>3 Games</div>
        </div>
        {step === 1 ? (
          <>
            <h1 className="pagetitle">Where are you playing?</h1>
        {!course ? (
          <div className="card stack">
            <label className="lbl" htmlFor="csearch">Pick a course</label>
            <input id="csearch" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search courses" />
            <div className="list">
              {choices.lib.map((c) => (
                <button key={c.id} className="list-item" onClick={() => pickCourse(draftFrom(c, "manual", c.id))}>
                  <span className="grow min0" style={{ textAlign: "left" }}>
                    <b className="ellipsis">{c.name}</b>
                    <span className="small muted">Par {c.par.reduce((a, b) => a + b, 0)} · {c.tees.length ? `${c.tees.length} tee${c.tees.length > 1 ? "s" : ""}` : "no tee ratings yet"}{c.source === "estimated" ? " · SI estimated" : c.source === "web" ? " · from club website" : ""}</span>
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
            {!webOpen ? (
              <button className="ghost" disabled={scanning} onClick={() => setWebOpen(true)}>From the club's website</button>
            ) : (
              <form className="stack-s" onSubmit={(e) => { e.preventDefault(); importWeb(); }}>
                <label className="lbl" htmlFor="weburl">Link to the club's scorecard page, PDF or image</label>
                <input id="weburl" inputMode="url" autoCapitalize="off" autoCorrect="off" value={webUrl} onChange={(e) => setWebUrl(e.target.value)} placeholder="https://club.com.sg/scorecard" />
                <div className="row gap">
                  <button className="primary grow" disabled={scanning || !webUrl.trim()}>{scanning ? "Reading…" : "Read scorecard"}</button>
                  <button type="button" className="ghost" onClick={() => setWebOpen(false)}>Cancel</button>
                </div>
                <p className="small muted">Search “[club name] scorecard”, open the result, then copy its link here.</p>
              </form>
            )}
            <button className="ghost" onClick={() => pickCourse(draftFrom({ ...BLANK, name: query.trim() }, "manual", null))}>Type the card in</button>
          </div>
        ) : (
          <div className="card stack">
            <div className="row between">
              <span className="row gap-s">
                {course.source === "scan" && <span className={`pill ${course.warnings.length ? "gold" : "good"}`}>{course.warnings.length ? "Scanned · check" : "Scanned"}</span>}
                {course.source === "web" && <span className="pill gold">From website · check</span>}
                {course.siEstimated && <span className="pill gold">SI estimated</span>}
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
                  {course.lengths && <tr><td className="sticky">Length</td>{course.lengths.map((v, i) => <td key={i}><input id={`len${i}`} className="cell" inputMode="numeric" value={v || ""} onChange={(e) => setHole("lengths", i, e.target.value)} /></td>)}</tr>}
                </tbody>
              </table>
            </div>
            <p className="small">Par {course.par.reduce((a, b) => a + b, 0)}{!siValid(course.si) && <span className="err"> · SI must use each number 1–18 once</span>}</p>
            <div className="row gap wrap">
              <button className="ghost small" onClick={estimate}>{course.siEstimated ? "Re-estimate SI" : "No SI on the card? Estimate it"}</button>
              {course.siEstimated && <span className="small muted">{course.lengths && course.lengths.filter((v) => v > 50).length >= 16 ? "Uses the hole lengths above." : "Type each hole's length in the Length row, then re-estimate for a closer result."}</span>}
            </div>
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

            {course && <button className="primary big block" disabled={!courseOk} onClick={() => { setStep(2); window.scrollTo(0, 0); }}>Next: players</button>}
          </>
        ) : (
          <>
            <h1 className="pagetitle">Who's playing?</h1>
            <button className="list-item card" onClick={() => { setStep(1); window.scrollTo(0, 0); }}>
              <span className="grow min0"><b className="ellipsis">{course?.name}</b><span className="small muted">Par {course?.par.reduce((a, b) => a + b, 0)}{tee ? ` · ${tee} tees` : ""}</span></span>
              <span className="small b">Change</span>
            </button>
        <div className="card stack">
          <div className="row between">
            <span><b>{profile?.display_name || "You"}</b> <span className="muted small">hcp {profile?.handicap ?? "not set"}</span></span>
            <label className="small row gap-s">Flight <input id="myflight" type="number" min={1} max={20} className="cell" value={myFlight} onChange={(e) => setMyFlight(Math.max(1, parseInt(e.target.value) || 1))} /></label>
          </div>
        </div>
        <div className="stack-s">
          {players.map((g, k) => (
            <div className="pcard" key={k}>
              <Avatar name={g.name || "?"} />
              <input aria-label={`Player ${k + 2} name`} className="grow min0" value={g.name} maxLength={40} placeholder="Name" onChange={(e) => setP(k, { name: e.target.value })} autoFocus={!g.name && k === players.length - 1} />
              <label className="pfield"><span>Hcp</span><input inputMode="decimal" value={g.hcp} placeholder="0" maxLength={5} onChange={(e) => setP(k, { hcp: e.target.value })} /></label>
              <div className="pfield"><span>Flight</span>
                <div className="stepper">
                  <button type="button" aria-label={`${g.name || "Player"} earlier flight`} onClick={() => setP(k, { flight: Math.max(1, g.flight - 1) })}>−</button>
                  <b>{g.flight}</b>
                  <button type="button" aria-label={`${g.name || "Player"} later flight`} onClick={() => setP(k, { flight: Math.min(20, g.flight + 1) })}>+</button>
                </div>
              </div>
              <button type="button" className="x" aria-label={`Remove ${g.name || "player"}`} onClick={() => setPlayers((ps) => ps.filter((_, j) => j !== k))}>✕</button>
            </div>
          ))}
          <div className="grid2">
            <button type="button" className="ghost" onClick={addPlayer}>+ Add player</button>
            <button type="button" className="ghost" aria-expanded={pasting} onClick={() => setPasting(!pasting)}>Paste a list</button>
          </div>
          {pasting && (
            <div className="card stack">
              <label className="lbl" htmlFor="guests">One per line · name, handicap, flight</label>
              <textarea id="guests" rows={5} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder={"Wei, 18, 1\nJason, 9, 2\nMarcus, 22, 2"} />
              <button type="button" className="primary" disabled={!parseGuests(paste).length} onClick={addPasted}>Add {parseGuests(paste).length || ""} player{parseGuests(paste).length === 1 ? "" : "s"}</button>
            </div>
          )}
          <p className="small muted">{list.length ? `${list.length + 1} players. ` : ""}Friends tap the invite link and pick their name, so they can score on their own phone. Anyone who never joins stays a guest you score for.</p>
        </div>

            <h2>Round details</h2>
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

            <button className="primary big block" disabled={!ok || busy} onClick={create}>{busy ? "Creating…" : "Next: games"}</button>
          </>
        )}
      </div>
    </>
  );
}
