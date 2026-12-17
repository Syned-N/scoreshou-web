import { useEffect, useRef, useState } from "react";
import Avatar from "./Avatar";
import { api } from "./api";
import { PAY_METHODS, isPayMethod, type PayMethod } from "../engine/money";
import { payError } from "./PayFields";

/** One player being added: kept as typed so half-finished numbers don't jump. user_id is set only for a known account. */
export interface GuestRow { key: number; name: string; hcp: string; flight: string; user_id?: string | null; pay?: PayMethod | ""; payDetail?: string }
export interface Guest { name: string; handicap: number; flight: number; user_id?: string; pay_method?: PayMethod; pay_detail?: string | null }
interface Recent { accounts: { user_id: string; name: string; handicap: number }[]; guests: { name: string; handicap: number }[] }

let seq = 0;
export const blankGuest = (flight = "1"): GuestRow => ({ key: ++seq, name: "", hcp: "", flight });

export const hcpError = (v: string) => {
  if (!v.trim()) return "";
  const n = Number(v.replace(",", "."));
  return isNaN(n) || n < -10 || n > 54 ? "Handicap is a number from -10 to 54" : "";
};
export const flightError = (v: string) => {
  const n = Number(v);
  return v.trim() && (!Number.isInteger(n) || n < 1 || n > 20) ? "Flight is 1 to 20" : "";
};
const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
/** Two players with one name can't be told apart on the scorecard or when claiming from the invite. */
export const dupError = (rows: GuestRow[], r: GuestRow, taken: string[]) => {
  const n = norm(r.name);
  if (!n) return "";
  if (taken.some((t) => norm(t) === n)) return `There's already a ${r.name.trim()} in this round. Add an initial, like ${r.name.trim()} T.`;
  return rows.some((o) => o.key !== r.key && norm(o.name) === n) ? `Two players called ${r.name.trim()}. Add an initial to tell them apart.` : "";
};

/** Rows with a name, ready to send. Blank handicap counts as 0; blank flight as 1. */
export function toGuests(rows: GuestRow[]): Guest[] {
  return rows.filter((r) => r.name.trim()).map((r) => ({
    name: r.name.trim().slice(0, 40),
    handicap: hcpError(r.hcp) || !r.hcp.trim() ? 0 : Number(r.hcp.replace(",", ".")),
    flight: flightError(r.flight) || !r.flight.trim() ? 1 : Number(r.flight),
    ...(r.user_id ? { user_id: r.user_id } : {}),
    // A guest's method, chosen when they're added. Accounts bring their own.
    ...(!r.user_id && isPayMethod(r.pay) ? { pay_method: r.pay, pay_detail: r.pay === "cash" ? null : (r.payDetail || "").trim() || null } : {}),
  }));
}
export const guestsInvalid = (rows: GuestRow[], taken: string[] = []) =>
  rows.some((r) => r.name.trim() && (hcpError(r.hcp) || flightError(r.flight) || dupError(rows, r, taken) || payErr(r)));
const payErr = (r: GuestRow) => (r.user_id || !isPayMethod(r.pay) ? "" : payError({ method: r.pay, detail: r.payDetail || "" }));

/** A pasted list ("Wei, 18, 1" per line) becomes one card per line. */
function fromPaste(text: string): GuestRow[] {
  return text.split(/\n+/).map((l) => l.trim()).filter(Boolean).map((l) => {
    const [n, h, f] = l.split(/\s*[,\t]\s*/);
    return { key: ++seq, name: (n || "").slice(0, 40), hcp: h ?? "", flight: f || "1" };
  });
}

/**
 * Player cards for adding people to a round.
 * taken: names already in the round (the organiser included); takenIds: accounts already in it.
 */
export default function GuestFields({ rows, onChange, first = 2, taken = [], takenIds = [], currency = "SGD" }:
  { rows: GuestRow[]; onChange: (r: GuestRow[]) => void; first?: number; taken?: string[]; takenIds?: string[]; currency?: string }) {
  const nameRefs = useRef<Record<number, HTMLInputElement | null>>({});
  const [recent, setRecent] = useState<Recent | null>(null);
  useEffect(() => { api<Recent>("GET", "/recent-players").then(setRecent).catch(() => setRecent(null)); }, []);

  const withBlank = (next: GuestRow[]) => {
    const last = next[next.length - 1];
    return last && !last.name.trim() ? next : [...next, blankGuest(last?.flight || "1")];
  };
  const set = (k: number, patch: Partial<GuestRow>) => onChange(withBlank(rows.map((r) => (r.key === k ? { ...r, ...patch } : r))));
  const remove = (k: number) => onChange(withBlank(rows.filter((r) => r.key !== k)));
  const add = () => {
    const last = rows[rows.length - 1];
    if (last && !last.name.trim()) { nameRefs.current[last.key]?.focus(); return; }
    const row = blankGuest(last?.flight || "1");
    onChange([...rows, row]);
    setTimeout(() => nameRefs.current[row.key]?.focus(), 0);
  };
  const paste = (k: number, e: React.ClipboardEvent<HTMLInputElement>) => {
    const t = e.clipboardData.getData("text");
    if (!/[\n,\t]/.test(t)) return;
    e.preventDefault();
    const i = rows.findIndex((r) => r.key === k);
    const got = fromPaste(t);
    onChange(withBlank([...rows.slice(0, i), ...got, ...rows.slice(i + 1).filter((r) => r.name.trim())]));
  };
  /** Fill the empty card (or a new one) from someone played with before. */
  const pick = (p: { name: string; handicap: number; user_id?: string }) => {
    const filled = rows.filter((r) => r.name.trim());
    const flight = rows[rows.length - 1]?.flight || "1";
    onChange(withBlank([...filled, { key: ++seq, name: p.name, hcp: String(p.handicap ?? ""), flight, user_id: p.user_id ?? null }]));
  };

  // Suggestions: accounts not already here, and guest names not already used.
  const usedIds = new Set([...takenIds, ...rows.map((r) => r.user_id).filter(Boolean) as string[]]);
  const usedNames = new Set([...taken, ...rows.map((r) => r.name)].map(norm));
  // A guest name that is also an account here is left out of the list (the account is offered), so one person isn't shown twice.
  // That only tidies the list: picking a guest never links an account.
  const acctNames = new Set((recent?.accounts || []).map((a) => norm(a.name)));
  const sugg = recent ? [
    ...recent.accounts.filter((a) => !usedIds.has(a.user_id) && !usedNames.has(norm(a.name))).map((a) => ({ ...a, acct: true })),
    ...recent.guests.filter((g) => !usedNames.has(norm(g.name)) && !acctNames.has(norm(g.name))).map((g) => ({ ...g, acct: false as const, user_id: undefined })),
  ].slice(0, 10) : [];

  return (
    <div className="guests">
      {sugg.length > 0 && (
        <div className="recent">
          <span className="lbl">Played with before</span>
          <div className="chips">
            {sugg.map((s) => (
              <button key={(s.user_id || "g") + s.name} className="chip" onClick={() => pick(s)}
                aria-label={`Add ${s.name}, handicap ${s.handicap}${s.acct ? ", GolfShou account" : ", guest"}`}>
                + {s.name} <span className="h">{s.handicap}</span>{s.acct && <span className="acct" aria-hidden="true">✓</span>}
              </button>
            ))}
          </div>
          {sugg.some((x) => x.acct) && <span className="small muted">✓ = has GolfShou. They're linked straight away and see the round on their phone.</span>}
        </div>
      )}
      {rows.map((r, i) => {
        const he = hcpError(r.hcp), fe = flightError(r.flight), de = dupError(rows, r, taken);
        const n = first + i, empty = !r.name.trim(), last = empty && i === rows.length - 1;
        const id = `g${r.key}`;
        return (
          <div className={`pcard ${empty ? "empty" : ""}`} key={r.key} role="group" aria-label={`Player ${n}`}>
            <div className="pc-top">
              {empty ? <span className="av ph" aria-hidden="true">+</span> : <Avatar name={r.name} />}
              <input id={`${id}n`} aria-label={`Player ${n} name`} ref={(el) => { nameRefs.current[r.key] = el; }} value={r.name} maxLength={40}
                autoComplete="off" autoCapitalize="words" aria-invalid={!!de} aria-describedby={de ? `${id}de` : undefined}
                placeholder={last ? "Add a player" : `Player ${n}`} onChange={(e) => set(r.key, { name: e.target.value })} onPaste={(e) => paste(r.key, e)} />
              {!last && <button className="ghost g-del" aria-label={`Remove ${r.name || `player ${n}`}`} onClick={() => remove(r.key)}>×</button>}
            </div>
            <div className="pc-row">
              <label className="pc-num"><span>Hcp</span>
                <input id={`${id}h`} aria-label={`Player ${n} handicap`} inputMode="decimal" value={r.hcp} placeholder="0" aria-invalid={!!he} aria-describedby={he ? `${id}he` : undefined}
                  onChange={(e) => set(r.key, { hcp: e.target.value.slice(0, 5) })} /></label>
              <label className="pc-num"><span>Flight</span>
                <input id={`${id}f`} aria-label={`Player ${n} flight`} inputMode="numeric" value={r.flight} aria-invalid={!!fe} aria-describedby={fe ? `${id}fe` : undefined}
                  onChange={(e) => set(r.key, { flight: e.target.value.replace(/\D/g, "").slice(0, 2) })} /></label>
              {!empty && <span className={`status ${r.user_id ? "acct" : ""}`}>{r.user_id ? "✓ Account" : "Guest"}</span>}
            </div>
            {!empty && !r.user_id && (
              <div className="pc-row pc-pay">
                <label className="pc-num"><span>Paid by</span>
                  <select id={`${id}p`} aria-label={`How ${r.name || `player ${n}`} is paid`} value={r.pay || ""} onChange={(e) => set(r.key, { pay: e.target.value as PayMethod | "", payDetail: "" })}>
                    <option value="">Not set</option>
                    {PAY_METHODS.filter((m) => m.id !== "paynow" || currency === "SGD" || r.pay === "paynow").map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
                  </select></label>
                {r.pay && r.pay !== "cash" && (
                  <input id={`${id}pd`} className="grow" aria-label={`${r.name}'s ${r.pay === "paynow" ? "PayNow number" : r.pay === "bank" ? "bank details" : "payment link"}`}
                    value={r.payDetail || ""} maxLength={r.pay === "paynow" ? 20 : 120} aria-invalid={!!payErr(r)}
                    inputMode={r.pay === "paynow" ? "tel" : r.pay === "link" ? "url" : "text"}
                    placeholder={r.pay === "paynow" ? "9123 4567" : r.pay === "link" ? "https://" : "Bank and account"}
                    onChange={(e) => set(r.key, { payDetail: e.target.value })} />
                )}
              </div>
            )}
            {de && <span className="g-err" id={`${id}de`}>{de}</span>}
            {he && <span className="g-err" id={`${id}he`}>{he}</span>}
            {fe && <span className="g-err" id={`${id}fe`}>{fe}</span>}
            {payErr(r) && <span className="g-err">{payErr(r)}</span>}
          </div>
        );
      })}
      <button className="ghost small g-add" onClick={add}>+ Add another player</button>
      <p className="small muted">Guests can claim their name from the invite link later. Pasting a list works too: one per line, as "Wei, 18, 1".</p>
    </div>
  );
}
