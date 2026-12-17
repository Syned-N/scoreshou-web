import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import type { GameDb, Round, RoundPlayer } from "../lib/types";
import { api, errMsg } from "../lib/api";
import { useSession } from "../lib/session";
import { BLANK, PRESETS, countryOf, siValid } from "../lib/courses";
import { CURRENCIES, currencyForCountry, currencyForLocale, currencyOr, fmtLength, toUnit, type LengthUnit } from "../engine/money";
import { Keeper } from "../lib/brand";
import BottomNav from "../lib/BottomNav";
import { getUnit, saveUnit } from "../lib/units";
import { TopBar } from "../App";
import { estimateSi, type ScannedCourse, type TeeInfo } from "../engine/scorecard";
import { shrinkPhoto } from "../lib/photo";

import GuestFields, { blankGuest, toGuests, guestsInvalid, type GuestRow } from "../lib/GuestFields";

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
  const [guests, setGuests] = useState<GuestRow[]>(() => [blankGuest()]);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState<1 | 2>(1);
  const [scanning, setScanning] = useState(false);
  const [photo, setPhoto] = useState<string | null>(null);
  const [webOpen, setWebOpen] = useState(false);
  const [webUrl, setWebUrl] = useState("");
  const [params] = useSearchParams();
  const againId = params.get("again");
  const [again, setAgain] = useState<{ round: Round; games: number; live: Round | null; changed: boolean } | null>(null);
  const [againState, setAgainState] = useState<"off" | "loading" | "ready" | "failed">(againId ? "loading" : "off");
  // Round currency: the phone's home currency until a course with a known country is picked. Can be changed.
  const home = profile?.home_currency || currencyForLocale(navigator.language);
  const [currency, setCurrency] = useState(home);
  const [curTouched, setCurTouched] = useState(false);
  const [unit, setUnitRaw] = useState<LengthUnit>(getUnit);
  const setUnit = (u: LengthUnit) => { setUnitRaw(u); saveUnit(u); };

  // Play again: bring the last round's course, tees, starting hole and players across for checking.
  // Scores, payments, settlement and the old round's ids are never copied; the date stays today.
  useEffect(() => {
    if (!againId || !profile) return;
    let live = true;
    (async () => {
      try {
        const [old, mine] = await Promise.all([
          api<{ round: Round; players: RoundPlayer[]; games: GameDb[] }>("GET", `/rounds/${againId}`),
          api<Round[]>("GET", "/rounds").catch(() => [] as Round[]),
        ]);
        const libHits = await api<LibCourse[]>("GET", `/courses?q=${encodeURIComponent(old.round.course_name)}`).catch(() => [] as LibCourse[]);
        if (!live) return;
        const r = old.round, par = r.par.map(Number), si = r.si.map(Number);
        const same = libHits.find((c) => c.name.toLowerCase() === r.course_name.toLowerCase() && c.par.map(Number).join() === par.join() && c.si.map(Number).join() === si.join());
        pickCourse(draftFrom({ name: r.course_name, par, si, tees: same?.tees ?? [] }, "manual", same?.id ?? null));
        setTee(r.tee_name || ""); setCr(r.course_rating == null ? "" : String(r.course_rating)); setSlope(r.slope == null ? "" : String(r.slope));
        setStart(r.start_hole === 10 ? 10 : 1);
        if (r.currency) { setCurrency(currencyOr(r.currency)); setCurTouched(true); }
        const me = old.players.find((p) => p.user_id === profile.id) || old.players.find((p) => p.name.trim().toLowerCase() === profile.display_name.trim().toLowerCase());
        if (me) setMyFlight(Number(me.flight) || 1);
        const rows = old.players.filter((p) => p !== me).map((p) => ({ ...blankGuest(String(p.flight || 1)), name: p.name, hcp: String(Number(p.handicap)), user_id: p.user_id }));
        setGuests(rows.length ? [...rows, blankGuest(rows[rows.length - 1].flight)] : [blankGuest()]);
        const changed = !!me && profile.handicap != null && Number(me.handicap) !== Number(profile.handicap);
        setAgain({ round: r, games: old.games.length, live: mine.find((x) => x.status === "live") ?? null, changed });
        setAgainState("ready"); setStep(2);
      } catch (e) { if (live) { setAgainState("failed"); toast(errMsg(e)); } }
    })();
    return () => { live = false; };
  }, [againId, profile?.id]); // eslint-disable-line react-hooks/exhaustive-deps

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
    const c = currencyForCountry(countryOf(d.name));
    if (c && !curTouched) setCurrency(c);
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

  const list = useMemo(() => toGuests(guests), [guests]);
  const courseOk = !!course && !!course.name.trim() && siValid(course.si) && course.par.every((p) => p >= 3 && p <= 6);
  const ok = name.trim() && courseOk && !guestsInvalid(guests, [profile?.display_name || ""]);

  async function create() {
    if (!profile || !ok || !course) return;
    setBusy(true);
    const crN = parseFloat(cr), slN = parseInt(slope);
    const rating = crN > 50 && crN < 90 ? crN : null, sl = slN >= 55 && slN <= 155 ? slN : null;
    try {
      const r = await api<{ id: string }>("POST", "/rounds", {
        name: name.trim(), played_on: date, course_name: course.name.trim(), par: course.par, si: course.si,
        tee_name: tee.trim() || null, course_rating: rating, slope: sl, tees: course.tees, source: course.siEstimated ? "estimated" : course.source,
        my_flight: myFlight, guests: list, start_hole: start, currency,
      });
      toast("Round created. The invite link is on the Players tab.");
      nav(`/r/${r.id}?tab=games&add=1${again ? `&from=${again.round.id}` : ""}`, { replace: true });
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
      <BottomNav active={null} />
      <div className="page">
        <div className="steps" aria-label={`Step ${step} of 3`}>
          <div className={step === 1 ? "on" : "done"}>1 Course</div>
          <div className={step === 2 ? "on" : ""}>2 Players</div>
          <div>3 Games</div>
        </div>
        {againState === "loading" && <div className="card muted">Bringing across last round's course and players…</div>}
        {againState === "failed" && <div className="notice">Couldn't open that round, so nothing was filled in. Set the round up below.</div>}
        {again && <AgainNote a={again} hcp={profile?.handicap ?? null} />}
        {againState === "loading" ? null : step === 1 ? (
          <>
            <div className="titlerow"><h1 className="pagetitle">Where are you playing?</h1><Keeper mood="curious" size={64} /></div>
        {!course ? (
          <div className="card stack">
            <label className="lbl" htmlFor="csearch">Pick a course</label>
            <input id="csearch" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search courses" />
            <div className="row between">
              <span className="small muted">Lengths in</span>
              <div className="seg unitseg" role="group" aria-label="Show lengths in">
                <button aria-pressed={unit === "m"} onClick={() => setUnit("m")}>Metres</button>
                <button aria-pressed={unit === "yd"} onClick={() => setUnit("yd")}>Yards</button>
              </div>
            </div>
            <div className="list">
              {choices.lib.map((c) => (
                <button key={c.id} className="list-item" onClick={() => pickCourse(draftFrom(c, "manual", c.id))}>
                  <span className="grow min0" style={{ textAlign: "left" }}>
                    <b className="ellipsis">{c.name}</b>
                    <span className="small muted">Par {c.par.reduce((a, b) => a + b, 0)}{lengthNote(c.tees, unit)} · {c.tees.length ? `${c.tees.length} tee${c.tees.length > 1 ? "s" : ""}` : "no tee ratings yet"}{c.source === "estimated" ? " · SI estimated" : c.source === "web" ? " · from club website" : ""}</span>
                  </span>
                  <span className={`pill ${c.uses >= 3 ? "good" : ""}`}>{c.uses ? `${c.uses} round${c.uses > 1 ? "s" : ""}` : "New"}</span>
                </button>
              ))}
              {choices.presets.map((p) => (
                <button key={p.name} className="list-item" onClick={() => pickCourse(draftFrom(p, "manual", null))}>
                  <span className="grow min0" style={{ textAlign: "left" }}><b className="ellipsis">{p.name}</b><span className="small muted">Par {p.par.reduce((a, b) => a + b, 0)}{lengthNote(p.tees || [], unit)} · {p.note}</span></span>
                </button>
              ))}
              {lib && !choices.lib.length && !choices.presets.length && <p className="small muted">No course by that name yet. Type the card in.</p>}
            </div>
            <label className={`btn ghost block${scanning ? " disabled" : ""}`} aria-busy={scanning}>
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
            <details open={!course.libraryId || !courseOk || course.warnings.length > 0}>
              <summary>Edit course scorecard</summary>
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
            </details>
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
            {course.tees.some((t) => t.length) && (
              <div className="row between wrap gap-s">
                <span className="small">Lengths on this card are in</span>
                <div className="seg unitseg" role="group" aria-label="Lengths on this card are in">
                  {(["m", "yd"] as const).map((u) => (
                    <button key={u} aria-pressed={course.tees.every((t) => !t.length || t.unit === u)}
                      onClick={() => setCourse({ ...course, tees: course.tees.map((t) => ({ ...t, unit: u })) })}>{u === "m" ? "Metres" : "Yards"}</button>
                  ))}
                </div>
              </div>
            )}
            <p className="small muted">Rating and slope are optional. The course is saved for everyone on GolfShou when you create the round.</p>
          </div>
        )}
        {course && (
          <div className="card stack-s">
            <label className="lbl" htmlFor="rcurrency"><b>Round currency</b></label>
            <select id="rcurrency" value={currency} onChange={(e) => { setCurrency(e.target.value); setCurTouched(true); }}>
              {CURRENCIES.map((c) => <option key={c.code} value={c.code}>{c.code} · {c.name}</option>)}
            </select>
            <span className="small muted">{countryOf(course.name) && !curTouched ? "Set from the course's country." : "Every stake and payout in this round is in this currency."} Change it if your group plays in another.</span>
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
          <b>Everyone else</b>
          <GuestFields rows={guests} onChange={setGuests} taken={[profile?.display_name || ""]} currency={currency} />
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

function AgainNote({ a, hcp }: { a: { round: Round; games: number; live: Round | null; changed: boolean }; hcp: number | null }) {
  const when = new Date(a.round.played_on + "T00:00").toLocaleDateString(undefined, { day: "numeric", month: "short" });
  return (
    <div className="stack-s">
      {a.live && (
        <div className="notice stack-s" role="status">
          <span><b>{a.live.name}</b> is still live. Setting this one up doesn't change it.</span>
          <Link to={`/r/${a.live.id}?tab=score`} className="b">Continue scoring that round</Link>
        </div>
      )}
      <div className="card stack-s again">
        <b>Playing again from {a.round.name}, {when}</b>
        <span className="small muted">Course, tees, starting hole and players are filled in from that round. Check them, and each handicap, before you go on. Today's date is set. No scores, payments or results come across.</span>
        {a.changed && <span className="small">Your handicap is now {hcp}. This round uses it.</span>}
        <span className="small muted">{a.games ? `You'll review its ${a.games} game${a.games === 1 ? "" : "s"} next, before any are added.` : "That round had no games. You'll pick games next."}</span>
      </div>
    </div>
  );
}

/** " · 6,271 m" (converted to the chosen unit) for the longest tee, or " · 6,271 on the card" when the card's unit isn't known. */
function lengthNote(tees: TeeInfo[], unit: LengthUnit): string {
  const t = tees.filter((x) => x.length).sort((a, b) => (b.length || 0) - (a.length || 0))[0];
  if (!t?.length) return "";
  return t.unit ? ` · ${fmtLength(toUnit(t.length, t.unit, unit), unit)}` : ` · ${t.length.toLocaleString("en-US")} on the card`;
}
