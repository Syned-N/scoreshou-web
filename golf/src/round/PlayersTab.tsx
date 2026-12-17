import { useState } from "react";
import { useNavigate } from "react-router-dom";
import type { RoundData } from "./RoundPage";
import type { RoundPlayer } from "../lib/types";
import { api, errMsg } from "../lib/api";
import { gamePlayers } from "../engine";
import GuestFields, { blankGuest, toGuests, guestsInvalid, hcpError, type GuestRow } from "../lib/GuestFields";
import Avatar from "../lib/Avatar";
import { EmptyState } from "../lib/brand";
import PayFields, { payBody, payError, payFromProfile, type PayValue } from "../lib/PayFields";
import { CURRENCIES, currencyOr, payLabel, payMethodOf } from "../engine/money";

export default function PlayersTab({ d }: { d: RoundData }) {
  const nav = useNavigate();
  const [guests, setGuests] = useState<GuestRow[]>(() => [blankGuest()]);
  const [armed, setArmed] = useState<string | null>(null);
  const link = `${window.location.origin}/join/${d.round!.invite_code}`;
  const wa = `https://wa.me/?text=${encodeURIComponent(`Scores and side games for ${d.round!.name} on GolfShou. Tap to join: ${link}`)}`;

  function arm(k: string) { setArmed(k); setTimeout(() => setArmed((x) => (x === k ? null : x)), 3500); }

  async function copy() {
    try { await navigator.clipboard.writeText(link); d.toast("Invite link copied"); } catch { d.toast(link); }
  }
  async function addGuests() {
    const list = toGuests(guests);
    if (!list.length || guestsInvalid(guests, d.players.map((p) => p.name))) return;
    try { await api("POST", `/rounds/${d.round!.id}/players`, { players: list }); setGuests([blankGuest()]); d.reload(); }
    catch (e) { d.toast(errMsg(e)); }
  }
  async function deleteRound() {
    if (armed !== "round") return arm("round");
    try { await api("DELETE", `/rounds/${d.round!.id}`); nav("/", { replace: true }); }
    catch (e) { d.toast(errMsg(e)); }
  }

  return (
    <div className="stack">
      <div className="card stack">
        <b>Invite the group</b>
        <span className="small muted">Send this link to the group chat. Each person taps it, types their name once, then picks themselves from the list. Code <b className="mono">{d.round!.invite_code}</b></span>
        <div className="row gap wrap">
          <a className="btn primary" href={wa} target="_blank" rel="noreferrer">Share on WhatsApp</a>
          <button onClick={copy}>Copy link</button>
        </div>
      </div>

      {d.isOwner && d.live && <StartHole d={d} />}
      {d.isOwner && d.live && <RoundCurrency d={d} />}

      <h2>Players</h2>
      {d.players.length <= 1 && (
        <EmptyState title="No players yet" mood="curious">
          {d.isOwner && d.live ? "Share the invite link above, or add guests below and pick how each one is paid." : "Waiting for the organiser to add the group."}
        </EmptyState>
      )}
      <div className="card">
        {d.players.map((p) => <PlayerRow key={p.id} p={p} d={d} armed={armed} arm={arm} />)}
      </div>

      {d.isOwner && d.live && (
        <div className="card stack">
          <b>Add players</b>
          <GuestFields rows={guests} onChange={setGuests} first={d.players.length + 1} currency={currencyOr(d.round!.currency)} taken={d.players.map((p) => p.name)} takenIds={d.players.map((p) => p.user_id).filter((x): x is string => !!x)} />
          <button className="primary" onClick={addGuests} disabled={!toGuests(guests).length || guestsInvalid(guests, d.players.map((p) => p.name))}>
            {toGuests(guests).length > 1 ? `Add ${toGuests(guests).length} players` : "Add player"}</button>
        </div>
      )}

      {d.isOwner && (
        <button className={armed === "round" ? "armed" : "ghost danger"} onClick={deleteRound}>{armed === "round" ? "Tap again to delete this round for everyone" : "Delete round"}</button>
      )}
    </div>
  );
}

/** The round's currency. Every amount in the round is shown in it; it can change until the round is finished. */
function RoundCurrency({ d }: { d: RoundData }) {
  const cur = currencyOr(d.round!.currency);
  async function set(c: string) {
    if (c === cur) return;
    try { await api("PATCH", `/rounds/${d.round!.id}`, { currency: c }); d.reload(); } catch (e) { d.toast(errMsg(e)); }
  }
  return (
    <div className="card stack-s">
      <label className="lbl" htmlFor="rcur"><b>Round currency</b></label>
      <select id="rcur" value={cur} onChange={(e) => set(e.target.value)}>
        {CURRENCIES.map((c) => <option key={c.code} value={c.code}>{c.code} · {c.name}</option>)}
      </select>
      <span className="small muted">Stakes and settle-up are shown in {cur}. Changing it doesn't convert amounts already set.</span>
    </div>
  );
}

function StartHole({ d }: { d: RoundData }) {
  const cur = d.round!.start_hole === 10 ? 10 : 1;
  async function set(h: 1 | 10) {
    if (h === cur) return;
    try { await api("PATCH", `/rounds/${d.round!.id}`, { start_hole: h }); d.reload(); } catch (e) { d.toast(errMsg(e)); }
  }
  return (
    <div className="card stack-s">
      <b>Starting hole</b>
      <div className="seg" role="group" aria-label="Starting hole">
        <button aria-pressed={cur === 1} onClick={() => set(1)}>Hole 1</button>
        <button aria-pressed={cur === 10} onClick={() => set(10)}>Hole 10</button>
      </div>
      <span className="small muted">Skins carryovers and match closeouts follow the order you play the holes.</span>
    </div>
  );
}

function PlayerRow({ p, d, armed, arm }: { p: RoundPlayer; d: RoundData; armed: string | null; arm: (k: string) => void }) {
  const [edit, setEdit] = useState(false);
  const [name, setName] = useState(p.name);
  const [hcp, setHcp] = useState(String(p.handicap));
  const [flight, setFlight] = useState(String(p.flight));
  const [pay, setPay] = useState<PayValue>(() => payFromProfile(p));
  const canEdit = d.isOwner || p.user_id === d.uid;
  const inGames = d.games.filter((g) => gamePlayers(g).includes(p.id)).length;

  async function save() {
    try {
      await api("PATCH", `/players/${p.id}`, {
        name: name.trim().slice(0, 40) || p.name,
        handicap: hcp.trim() ? Number(hcp.replace(",", ".")) : 0,
        flight: Math.max(1, Math.min(20, parseInt(flight) || 1)),
        ...payBody(pay),
      });
      setEdit(false); d.reload();
    } catch (e) { d.toast(errMsg(e)); }
  }
  async function remove() {
    if (armed !== "p" + p.id) return arm("p" + p.id);
    try { await api("DELETE", `/players/${p.id}`); d.reload(); } catch (e) { d.toast(errMsg(e)); }
  }
  async function unlink() {
    if (armed !== "u" + p.id) return arm("u" + p.id);
    try { await api("PATCH", `/players/${p.id}`, { unlink: true }); setEdit(false); d.reload(); } catch (e) { d.toast(errMsg(e)); }
  }

  if (edit) {
    return (
      <div className="prow edit">
        <div className="pedit">
          <label className="fld"><span className="lbl">Name</span>
            <input id={`n_${p.id}`} value={name} onChange={(e) => setName(e.target.value)} /></label>
          <label className="fld"><span className="lbl">Handicap</span>
            <input id={`h_${p.id}`} inputMode="decimal" value={hcp} aria-invalid={!!hcpError(hcp)} onChange={(e) => setHcp(e.target.value)} /></label>
          <label className="fld"><span className="lbl">Flight</span>
            <input id={`f_${p.id}`} inputMode="numeric" value={flight} onChange={(e) => setFlight(e.target.value)} /></label>
        </div>
        {hcpError(hcp) && <span className="g-err">{hcpError(hcp)}</span>}
        <PayFields value={pay} onChange={setPay} idp={`pay_${p.id}`} currency={currencyOr(d.round!.currency)} legend={`How ${name.trim() || p.name} is paid`} />
        <span className="small muted">Changing a handicap doesn't change strokes in matches already set up.{d.isOwner && p.user_id && p.user_id !== d.uid ? " Unlink phone lets this player claim their name again from a new phone." : ""}</span>
        <div className="row gap-s">
          <button className="primary small" onClick={save} disabled={!!hcpError(hcp) || !!payError(pay)}>Save</button>
          <button className="ghost small" onClick={() => setEdit(false)}>Cancel</button>
          {d.isOwner && p.user_id && p.user_id !== d.uid && (
            <button className={`small ${armed === "u" + p.id ? "armed" : "ghost"}`} onClick={unlink}>
              {armed === "u" + p.id ? "Unlink phone?" : "Unlink phone"}
            </button>
          )}
          {d.isOwner && d.live && p.user_id !== d.uid && (
            <button className={`small ${armed === "p" + p.id ? "armed" : "ghost danger"}`} onClick={remove}>
              {armed === "p" + p.id ? (inGames ? `Remove (in ${inGames} games)?` : "Remove?") : "Remove"}
            </button>
          )}
        </div>
      </div>
    );
  }
  return (
    <div className="prow">
      <Avatar name={p.name} />
      <div className="grow min0">
        <b className="ellipsis">{p.name}{p.user_id === d.uid ? <span className="you">you</span> : <span className={`pstat ${p.user_id ? "acct" : "guest"}`}>{p.user_id ? "✓ Account" : "Guest"}</span>}</b>
        <span className="small muted">hcp {p.handicap} · flight {p.flight}</span>
        <span className="pmeta">
          <span className={`pill ${payMethodOf(p) ? "" : "bad"}`}>{payMethodOf(p) ? payLabel(payMethodOf(p)) : "Payment not set"}</span>
          {p.home_currency && <span className="pill">Home {p.home_currency}</span>}
        </span>
      </div>
      {canEdit && <button className="ghost small" onClick={() => setEdit(true)}>Edit</button>}
    </div>
  );
}
