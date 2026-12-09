import { useState } from "react";
import { useNavigate } from "react-router-dom";
import type { SData } from "./SessionPage";
import type { SPlayer } from "../lib/types";
import { api, errMsg } from "../lib/api";
import { APP_NAME } from "../App";
import Avatar from "../lib/Avatar";
import RulesForm from "./RulesForm";
import type { Rules } from "../engine/rally";

export default function PlayersTab({ d }: { d: SData }) {
  const nav = useNavigate();
  const s = d.session!;
  const [names, setNames] = useState("");
  const [armed, setArmed] = useState<string | null>(null);
  const link = `${window.location.origin}/join/${s.invite_code}`;
  const wa = `https://wa.me/?text=${encodeURIComponent(`Scores for ${s.name} on ${APP_NAME}. Tap to join: ${link}`)}`;
  function arm(k: string) { setArmed(k); setTimeout(() => setArmed((x) => (x === k ? null : x)), 3500); }
  async function copy() { try { await navigator.clipboard.writeText(link); d.toast("Invite link copied"); } catch { d.toast(link); } }
  async function add() {
    const list = names.split(/[\n,]+/).map((x) => x.trim()).filter(Boolean);
    if (!list.length) return;
    try { await api("POST", `/sessions/${s.id}/players`, { players: list }); setNames(""); d.reload(); } catch (e) { d.toast(errMsg(e)); }
  }
  async function deleteSession() {
    if (armed !== "s") return arm("s");
    try { await api("DELETE", `/sessions/${s.id}`); nav("/", { replace: true }); } catch (e) { d.toast(errMsg(e)); }
  }
  return (
    <div className="stack">
      <div className="card stack">
        <b>Invite the group</b>
        <span className="small muted">Send this link to the group chat. Each person taps it, types their name once, then picks themselves from the list. Code <b className="mono">{s.invite_code}</b></span>
        <div className="row gap wrap"><a className="btn primary" href={wa} target="_blank" rel="noreferrer">Share on WhatsApp</a><button onClick={copy}>Copy link</button></div>
      </div>
      <h2>Players ({d.players.length})</h2>
      <div className="card">{d.players.map((p) => <PlayerRow key={p.id} p={p} d={d} armed={armed} arm={arm} />)}</div>
      {d.isOwner && d.live && (
        <div className="card stack">
          <label className="lbl" htmlFor="addp">Add players, one per line</label>
          <textarea id="addp" rows={3} value={names} onChange={(e) => setNames(e.target.value)} placeholder="Wei" />
          <button onClick={add} disabled={!names.trim()}>Add</button>
        </div>
      )}
      {d.isOwner && d.live && <Settings d={d} />}
      {d.isOwner && <button className={armed === "s" ? "armed" : "ghost danger"} onClick={deleteSession}>{armed === "s" ? "Tap again to delete this session for everyone" : "Delete session"}</button>}
    </div>
  );
}

function Settings({ d }: { d: SData }) {
  const s = d.session!;
  const [rules, setRules] = useState<Rules>(s.rules);
  const [stake, setStake] = useState(String(s.stake));
  const [courts, setCourts] = useState(s.courts);
  async function save() {
    try { await api("PATCH", `/sessions/${s.id}`, { rules, stake: Number(stake) || 0, courts }); d.toast("Saved. New matches use these settings."); d.reload(); } catch (e) { d.toast(errMsg(e)); }
  }
  return (
    <details className="card">
      <summary><b>Session settings</b></summary>
      <div className="stack top-s">
        <RulesForm rules={rules} set={setRules} />
        <span className="lbl">Courts</span>
        <div className="seg" role="group" aria-label="Courts">{[1, 2, 3, 4].map((n) => <button key={n} aria-pressed={courts === n} onClick={() => setCourts(n)}>{n}</button>)}</div>
        <label className="lbl" htmlFor="st_stake">$ per match, each player</label>
        <input id="st_stake" inputMode="decimal" value={stake} onChange={(e) => setStake(e.target.value)} />
        <span className="small muted">Changes apply to matches added from now on. Matches already set up keep their rules and stake.</span>
        <button className="primary" onClick={save}>Save settings</button>
      </div>
    </details>
  );
}

function PlayerRow({ p, d, armed, arm }: { p: SPlayer; d: SData; armed: string | null; arm: (k: string) => void }) {
  const [edit, setEdit] = useState(false);
  const [name, setName] = useState(p.name);
  const [paynow, setPaynow] = useState(p.paynow || "");
  const canEdit = d.isOwner || p.user_id === d.uid;
  async function save() { try { await api("PATCH", `/splayers/${p.id}`, { name: name.trim() || p.name, paynow: paynow.trim() || null }); setEdit(false); d.reload(); } catch (e) { d.toast(errMsg(e)); } }
  async function remove() { if (armed !== "p" + p.id) return arm("p" + p.id); try { await api("DELETE", `/splayers/${p.id}`); d.reload(); } catch (e) { d.toast(errMsg(e)); } }
  async function unlink() { if (armed !== "u" + p.id) return arm("u" + p.id); try { await api("PATCH", `/splayers/${p.id}`, { unlink: true }); setEdit(false); d.reload(); } catch (e) { d.toast(errMsg(e)); } }
  if (edit) {
    return (
      <div className="prow edit">
        <label className="fld"><span className="lbl">Name</span><input value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label className="fld"><span className="lbl">PayNow mobile or UEN</span><input placeholder="9123 4567" inputMode="tel" value={paynow} onChange={(e) => setPaynow(e.target.value)} /></label>
        <div className="row gap-s wrap">
          <button className="primary small" onClick={save}>Save</button>
          <button className="ghost small" onClick={() => setEdit(false)}>Cancel</button>
          {d.isOwner && p.user_id && p.user_id !== d.uid && <button className={`small ${armed === "u" + p.id ? "armed" : "ghost"}`} onClick={unlink}>{armed === "u" + p.id ? "Unlink phone?" : "Unlink phone"}</button>}
          {d.isOwner && d.live && p.user_id !== d.uid && <button className={`small ${armed === "p" + p.id ? "armed" : "ghost danger"}`} onClick={remove}>{armed === "p" + p.id ? "Remove?" : "Remove"}</button>}
        </div>
      </div>
    );
  }
  return (
    <div className="prow">
      <Avatar name={p.name} />
      <div className="grow min0">
        <b className="ellipsis">{p.name}{p.user_id === d.uid && <span className="you">you</span>}</b>
        <span className="small muted">{p.user_id ? "joined" : "guest"}{p.paynow ? " · PayNow ✓" : ""}</span>
      </div>
      {canEdit && <button className="ghost small" onClick={() => setEdit(true)}>Edit</button>}
    </div>
  );
}
