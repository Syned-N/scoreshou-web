import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import QRCode from "qrcode";
import type { RoundData } from "./RoundPage";
import { api, errMsg } from "../lib/api";
import { gameLabel, settleRound, type Transfer } from "../engine";
import { settleView, balancesFromTransfers, headline } from "../engine/settle";
import { currencyOr, fmtMoney, payLabel, payMethodOf, safeLink, signedMoney } from "../engine/money";
import { prizeLine } from "./GamesTab";
import { drawResultCard, drawStoryCard } from "../lib/resultCard";
import { parsePayNow, payNowPayload } from "../engine/paynow";
import type { RoundPlayer } from "../lib/types";
import Avatar from "../lib/Avatar";
import GameTag from "../lib/GameTag";
import { Keeper } from "../lib/brand";

export default function SettleTab({ d }: { d: RoundData }) {
  const [basis, setBasis] = useState<"dec" | "proj">("proj");
  const [armed, setArmed] = useState<string | null>(null);
  const cur = currencyOr(d.round!.currency);
  const money = (v: number) => fmtMoney(v, cur);
  const signed = (v: number) => signedMoney(v, cur);
  const live = d.live;
  const ids = d.players.map((p) => p.id);

  // Live: worked out from scores. Finished: the transfers that were locked in (the breakdown still comes from the scores).
  const view = useMemo(
    () => (d.course ? settleView(d.games, d.lite, d.course, d.scores, d.nameOf, cur, live && basis === "dec") : null),
    [d.games, d.lite, d.course, d.scores, d.nameOf, cur, live, basis]
  );
  const transfers: Transfer[] = live ? view?.transfers ?? [] : d.payments.map((p) => ({ from: p.from_player, to: p.to_player, amount: p.amount }));
  const balances = live ? view?.balances ?? {} : balancesFromTransfers(transfers, ids);
  const undecided = view ? view.flows.filter((f) => !f.decided).length : 0;
  const netOf = (pid: string) => balances[pid] || 0;
  const rows = [...d.players].sort((a, b) => netOf(b.id) - netOf(a.id));
  const head = d.meId ? headline(d.meId, transfers, d.nameOf, money) : null;
  const myLines = d.meId && view ? view.lines[d.meId] : [];
  const myPays = d.meId ? transfers.filter((t) => t.from === d.meId) : [];
  const prizes = d.games.filter((g) => g.config.prize);

  function arm(k: string) { setArmed(k); setTimeout(() => setArmed((x) => (x === k ? null : x)), 3500); }

  async function finish() {
    if (armed !== "finish") return arm("finish");
    if (!d.course) return;
    // The server works this out again from the saved scores and refuses if any player's total differs.
    const { transfers: all, prizes: won } = settleRound(d.games, d.lite, d.course, d.scores, d.nameOf, cur);
    try { await api("POST", `/rounds/${d.round!.id}/finalize`, { transfers: all, prizes: won }); d.toast("Round finished. Transfers locked in."); d.reload(); }
    catch (e) { d.toast(errMsg(e)); }
  }
  async function reopen() {
    if (armed !== "reopen") return arm("reopen");
    try { await api("POST", `/rounds/${d.round!.id}/reopen`); d.reload(); } catch (e) { d.toast(errMsg(e)); }
  }

  const [sharing, setSharing] = useState(false);
  const summary = () => [`${d.round!.name} · ${d.round!.course_name}`, ...rows.map((p) => `${p.name}: ${signed(netOf(p.id))}`),
    ...prizes.map((g) => prizeLine(g, d)), "", "golfshou.com"].join("\n");

  /** Sends the result card as a picture; saves it to the phone where sharing a picture isn't possible. */
  async function share(story = false) {
    setSharing(true);
    try {
      const blob = await (story ? drawStoryCard : drawResultCard)({
        round: d.round!.name, course: d.round!.course_name, players: d.players.length, final: !live, currency: cur,
        date: new Date(d.round!.played_on + "T00:00").toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }),
        rows: rows.map((p) => ({ name: p.name, net: netOf(p.id) })),
        notes: prizes.map((g) => prizeLine(g, d)).filter(Boolean),
      });
      const file = new File([blob], story ? "golfshou-story.png" : "golfshou-result.png", { type: "image/png" });
      if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file] }); return; }
      const url = URL.createObjectURL(blob), a = document.createElement("a");
      a.href = url; a.download = file.name; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      d.toast(story ? "Picture saved. In Instagram, tap + then Story and pick it." : "Picture saved. Send it to your group chat.");
    } catch (e) {
      if ((e as Error)?.name !== "AbortError") d.toast(errMsg(e));
    } finally { setSharing(false); }
  }
  async function copyText() {
    try { await navigator.clipboard.writeText(summary()); d.toast("Result copied as text."); } catch { d.toast("Couldn't copy on this phone."); }
  }

  const toggle = live && (
    <div className="seg" role="group" aria-label="Which results count">
      <button aria-pressed={basis === "proj"} onClick={() => setBasis("proj")}>If it ended now</button>
      <button aria-pressed={basis === "dec"} onClick={() => setBasis("dec")}>Decided only</button>
    </div>
  );
  const basisNote = !live ? "Round finished. Transfers are locked in."
    : basis === "proj" ? "If the round ended now. Games still in play go to whoever leads." : "Only what can't change any more.";

  return (
    <div className="stack">
      {head ? (
        <section className={`settlehead ${head.kind}`} aria-live="polite">
          <span className="kicker">Settle-up · {cur}</span>
          <h2 className="headline">{head.text}</h2>
          <span className="small sub">{basisNote}</span>
          {toggle}
        </section>
      ) : (
        <section className="card stack-s">{toggle}<span className="small muted">{basisNote}</span></section>
      )}

      {head?.kind === "pay" && myPays.map((t) => (
        <PayBox key={t.to} t={t} d={d} cur={cur} payment={d.payments.find((p) => p.from_player === t.from && p.to_player === t.to)} />
      ))}
      {head?.kind === "receive" && <GetPaidBox d={d} />}

      {d.meId && (
        <section className="card" aria-labelledby="bd-h">
          <h2 id="bd-h">Your games</h2>
          {myLines.length === 0 ? <span className="small muted">No money won or lost in any game yet.</span> : myLines.map((x) => (
            <div className="linerow" key={x.id}>
              <span className="glabel"><GameTag g={x.game} size="icon" /><span className="min0 ellipsis">{x.label}</span></span>
              <span className={`v num ${x.amount > 0 ? "pos" : "neg"}`}>{signed(x.amount)}</span>
            </div>
          ))}
          <div className="linerow total">
            <b>Total</b>
            <b className={`v num ${netOf(d.meId) > 0 ? "pos" : netOf(d.meId) < 0 ? "neg" : ""}`}>{signed(netOf(d.meId))}</b>
          </div>
          {!live && <span className="small muted">From the saved scores; the total is what was locked in.</span>}
        </section>
      )}

      <h2>Everyone's balances</h2>
      <div className="card">
        {rows.map((p) => {
          const v = netOf(p.id);
          return (
            <div className="tr" key={p.id}>
              <span className="who"><Avatar name={p.name} /><span className="ellipsis">{p.name}{p.id === d.meId && <span className="you">you</span>}</span></span>
              <span className={`num b ${v > 0 ? "pos" : v < 0 ? "neg" : "muted"}`}>{signed(v)}</span>
            </div>
          );
        })}
      </div>

      <h2>Who pays whom</h2>
      {transfers.length ? (
        <div className="card">{transfers.map((t) => (
          <TransferRow key={t.from + t.to} t={t} d={d} cur={cur} payment={live ? undefined : d.payments.find((p) => p.from_player === t.from && p.to_player === t.to)} />
        ))}</div>
      ) : <div className="card muted">{live ? "Nothing owed yet." : "Everyone's square. Nothing to pay."}</div>}

      {prizes.length > 0 && (
        <div className="card">
          <h2>Also owed, not money</h2>
          {prizes.map((g) => (
            <div className="linerow" key={g.id}>
              <span className="min0"><span className="pill prize">{g.config.prize}</span> <span className="small muted">{gameLabel(g, d.nameOf)}</span><br />{prizeLine(g, d)}</span>
            </div>
          ))}
        </div>
      )}

      <div className="row gap">
        <button className="solid grow" disabled={sharing} onClick={() => share()}>{sharing ? "Making the picture…" : "Share the result card"}</button>
        <button className="ghost" onClick={copyText}>Copy as text</button>
      </div>
      <button className="ghost ig" disabled={sharing} onClick={() => share(true)}>
        <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="3" width="18" height="18" rx="5" /><circle cx="12" cy="12" r="4" /><circle cx="17.5" cy="6.5" r="1" fill="currentColor" /></svg>
        Share to Instagram Story</button>
      <span className="small muted">Opens your phone's share menu with a Story-sized picture. Pick Instagram, then Story. No Instagram login needed.</span>

      {live && d.isOwner && (
        <div className="card stack">
          <b>Finish the round</b>
          <span className="small muted">
            Locks scores and saves the transfers above{undecided ? `. ${undecided} bet${undecided > 1 ? "s are" : " is"} still open and will be paid on current standings` : ""}. Players then mark each transfer paid and received.
          </span>
          <button className={armed === "finish" ? "armed" : "solid big"} onClick={finish}>{armed === "finish" ? "Tap again to finish" : "Finish & lock transfers"}</button>
        </div>
      )}
      {!live && d.isOwner && (
        <button className={armed === "reopen" ? "armed" : "ghost"} onClick={reopen}>{armed === "reopen" ? "Tap again to reopen scoring" : "Reopen round to fix scores"}</button>
      )}

      <details className="card">
        <summary><b>Every bet, line by line</b></summary>
        <div className="stack-s top-s">
          {!view || view.flows.length === 0 ? <span className="muted small">No money has changed hands yet.</span> : view.flows.map((f, i) => (
            <div key={i} className="tr small">
              <span className="min0 ellipsis">{d.nameOf(f.from)} → {d.nameOf(f.to)} <span className="muted">· {f.label}{f.decided ? "" : " (open)"}</span></span>
              <span className="num">{money(f.amount)}</span>
            </div>
          ))}
        </div>
      </details>

      {/* The Keeper, content, well away from the amounts. */}
      <div className="keeper-foot"><Keeper mood="content" size={88} /><span className="small muted">GolfShou never holds or moves money. Players pay each other directly.</span></div>
    </div>
  );
}

/** How a payee wants to be paid, as buttons: PayNow number + QR, bank details, a link, or cash. */
function HowToPay({ payee, amount, d, cur, big = false }: { payee: RoundPlayer | undefined; amount: number; d: RoundData; cur: string; big?: boolean }) {
  const [qr, setQr] = useState(big);
  const m = payee ? payMethodOf(payee) : null;
  const copy = async (v: string, what: string) => { try { await navigator.clipboard.writeText(v); d.toast(`${what} copied`); } catch { d.toast(v); } };
  if (!payee) return null;
  if (m === "paynow" && payee.paynow) {
    const target = parsePayNow(payee.paynow);
    const sgd = cur === "SGD";
    return (
      <>
        <div className="row gap-s wrap">
          <button className="ghost small" onClick={() => copy(payee.paynow!, "PayNow number")}>PayNow {payee.paynow} · Copy</button>
          {target && sgd && <button className="ghost small" onClick={() => setQr(!qr)}>{qr ? "Hide QR" : "Show QR"}</button>}
        </div>
        {!sgd && <span className="small muted">PayNow is for Singapore dollars. This round is in {cur}, so agree another way with {payee.name}.</span>}
        {qr && target && sgd && <PayQR payload={payNowPayload({ target, amount, name: payee.name, reference: `GolfShou ${d.round!.name}` })} />}
      </>
    );
  }
  if (m === "bank" && payee.pay_detail) return <button className="ghost small" onClick={() => copy(payee.pay_detail!, "Bank details")}>Bank: {payee.pay_detail} · Copy</button>;
  if (m === "link" && safeLink(payee.pay_detail)) return <a className="btn ghost small" href={safeLink(payee.pay_detail)!} target="_blank" rel="noreferrer noopener">Open {payee.name}'s payment link</a>;
  if (m === "cash") return <span className="small">Settle in cash with {payee.name}.</span>;
  return <span className="small muted">{payee.name} hasn't said how to be paid. Ask them, or settle in cash.</span>;
}

/** The signed-in player owes someone: the amount, the payee, and the payee's own method. */
function PayBox({ t, d, cur, payment }: { t: Transfer; d: RoundData; cur: string; payment?: RoundData["payments"][number] }) {
  const payee = d.players.find((p) => p.id === t.to);
  const m = payee ? payMethodOf(payee) : null;
  return (
    <section className="card paybox stack-s" aria-label={`Pay ${payee?.name}`}>
      <div className="row between">
        <span className="who"><Avatar name={payee?.name || "?"} /><b className="ellipsis">Pay {payee?.name}</b></span>
        <span className="amt num">{fmtMoney(t.amount, cur)}</span>
      </div>
      <span className="small muted">By {m ? payLabel(m) : "a method you agree"}{payment ? ` · ${{ pending: "unpaid", paid: "marked paid", confirmed: "received" }[payment.status]}` : ""}</span>
      <HowToPay payee={payee} amount={t.amount} d={d} cur={cur} big />
    </section>
  );
}

/** The signed-in player is owed: how they've said they'll be paid, with a way to change it. */
function GetPaidBox({ d }: { d: RoundData }) {
  const me = d.players.find((p) => p.id === d.meId);
  const m = me ? payMethodOf(me) : null;
  const detail = m === "paynow" ? me?.paynow : m === "cash" ? "" : me?.pay_detail;
  return (
    <section className="card paybox stack-s">
      <b>How you'll be paid</b>
      <span className="small">{m ? `${payLabel(m)}${detail ? `: ${detail}` : ""}` : "You haven't said how friends pay you."}</span>
      <Link to="/profile" className="small">Change how you're paid</Link>
    </section>
  );
}

function TransferRow({ t, d, cur, payment }: { t: Transfer; d: RoundData; cur: string; payment?: RoundData["payments"][number] }) {
  const payee = d.players.find((p) => p.id === t.to);
  const payer = d.players.find((p) => p.id === t.from);
  const iAmPayer = payer?.user_id === d.uid;
  const iAmPayee = payee?.user_id === d.uid;
  const canMark = payment && payment.status === "pending" && (iAmPayer || d.isOwner);
  const canConfirm = payment && payment.status !== "confirmed" && (iAmPayee || (d.isOwner && !payee?.user_id));
  const canUndo = payment && payment.status !== "pending" && (iAmPayer || iAmPayee || d.isOwner);

  async function setStatus(s: string) {
    try { await api("POST", `/payments/${payment!.id}/status`, { status: s }); d.reload(); } catch (e) { d.toast(errMsg(e)); }
  }

  return (
    <div className="pay">
      <div className="row between">
        <span className="min0"><b>{payer?.name}</b> <span className="muted">pays</span> <b>{payee?.name}</b></span>
        <span className="amt num">{fmtMoney(t.amount, cur)}</span>
      </div>
      <div className="row gap-s wrap">
        {payment && <span className={`pill ${payment.status}`}>{{ pending: "Unpaid", paid: "Marked paid", confirmed: "Received" }[payment.status]}</span>}
        {!iAmPayer && <HowToPay payee={payee} amount={t.amount} d={d} cur={cur} />}
        {canMark && <button className="small" onClick={() => setStatus("paid")}>{iAmPayer ? "I've paid" : "Mark paid"}</button>}
        {canConfirm && <button className="small primary" onClick={() => setStatus("confirmed")}>Received</button>}
        {canUndo && <button className="ghost small" onClick={() => setStatus("pending")}>Undo</button>}
      </div>
    </div>
  );
}

function PayQR({ payload }: { payload: string }) {
  const [src, setSrc] = useState("");
  useEffect(() => { QRCode.toDataURL(payload, { margin: 1, width: 240, errorCorrectionLevel: "M" }).then(setSrc); }, [payload]);
  return (
    <div className="qr">
      {src && <img src={src} alt="PayNow QR code" width={240} height={240} />}
      <span className="small muted">Scan this in your banking app. Check the name and amount before confirming.</span>
    </div>
  );
}
