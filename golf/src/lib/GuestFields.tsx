import { useRef } from "react";

/** One player being added: kept as typed so half-finished numbers don't jump. */
export interface GuestRow { key: number; name: string; hcp: string; flight: string }
export interface Guest { name: string; handicap: number; flight: number }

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

/** Rows with a name, ready to send. Blank handicap counts as 0; blank flight as 1. */
export function toGuests(rows: GuestRow[]): Guest[] {
  return rows.filter((r) => r.name.trim()).map((r) => ({
    name: r.name.trim().slice(0, 40),
    handicap: hcpError(r.hcp) || !r.hcp.trim() ? 0 : Number(r.hcp.replace(",", ".")),
    flight: flightError(r.flight) || !r.flight.trim() ? 1 : Number(r.flight),
  }));
}
export const guestsInvalid = (rows: GuestRow[]) => rows.some((r) => r.name.trim() && (hcpError(r.hcp) || flightError(r.flight)));

/** A pasted list ("Wei, 18, 1" per line) becomes one row per line. */
function fromPaste(text: string): GuestRow[] {
  return text.split(/\n+/).map((l) => l.trim()).filter(Boolean).map((l) => {
    const [n, h, f] = l.split(/\s*[,\t]\s*/);
    return { key: ++seq, name: (n || "").slice(0, 40), hcp: h ?? "", flight: f || "1" };
  });
}

export default function GuestFields({ rows, onChange, first = 2 }: { rows: GuestRow[]; onChange: (r: GuestRow[]) => void; first?: number }) {
  const nameRefs = useRef<Record<number, HTMLInputElement | null>>({});
  const set = (k: number, patch: Partial<GuestRow>) => {
    let next = rows.map((r) => (r.key === k ? { ...r, ...patch } : r));
    // Always leave one empty row at the end to type the next player into.
    const last = next[next.length - 1];
    if (last && last.name.trim()) next = [...next, blankGuest(last.flight || "1")];
    onChange(next);
  };
  const remove = (k: number) => {
    const next = rows.filter((r) => r.key !== k);
    onChange(next.length ? next : [blankGuest()]);
  };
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
    const next = [...rows.slice(0, i), ...got, ...rows.slice(i + 1).filter((r) => r.name.trim())];
    onChange([...next, blankGuest(got[got.length - 1]?.flight || "1")]);
  };

  return (
    <div className="guests">
      <div className="g-head" aria-hidden="true"><span>Name</span><span>Hcp</span><span>Flight</span><span /></div>
      {rows.map((r, i) => {
        const he = hcpError(r.hcp), fe = flightError(r.flight), n = first + i, empty = !r.name.trim();
        const id = `g${r.key}`, last = empty && i === rows.length - 1;
        return (
          <div className={`guest ${empty ? "empty" : ""}`} key={r.key} role="group" aria-label={`Player ${n}`}>
            <input id={`${id}n`} aria-label={`Player ${n} name`} ref={(el) => { nameRefs.current[r.key] = el; }} value={r.name} maxLength={40} autoComplete="off" autoCapitalize="words"
              placeholder={i === 0 ? "e.g. Wei Ling" : `Player ${n}`} onChange={(e) => set(r.key, { name: e.target.value })} onPaste={(e) => paste(r.key, e)} />
            <input id={`${id}h`} aria-label={`Player ${n} handicap`} inputMode="decimal" value={r.hcp} placeholder="0" aria-invalid={!!he} aria-describedby={he ? `${id}he` : undefined}
              onChange={(e) => set(r.key, { hcp: e.target.value.slice(0, 5) })} />
            <input id={`${id}f`} aria-label={`Player ${n} flight`} inputMode="numeric" value={r.flight} aria-invalid={!!fe} aria-describedby={fe ? `${id}fe` : undefined}
              onChange={(e) => set(r.key, { flight: e.target.value.replace(/\D/g, "").slice(0, 2) })} />
            {last ? <span /> : <button className="ghost g-del" aria-label={`Remove ${r.name || `player ${n}`}`} onClick={() => remove(r.key)}>×</button>}
            {he && <span className="g-err" id={`${id}he`}>{he}</span>}
            {fe && <span className="g-err" id={`${id}fe`}>{fe}</span>}
          </div>
        );
      })}
      <button className="ghost small g-add" onClick={add}>+ Add another player</button>
      <p className="small muted">Pasting a list works too: one player per line, as "Wei, 18, 1".</p>
    </div>
  );
}
