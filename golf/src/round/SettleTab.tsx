import { useEffect, useMemo, useState } from "react";
import QRCode from "qrcode";
import type { RoundData } from "./RoundPage";
import { api, errMsg } from "../lib/api";
import { gameFlows, minimiseTransfers, netBalances, type Flow, type Transfer } from "../engine";
import { parsePayNow, payNowPayload } from "../engine/paynow";
import Avatar from "../lib/Avatar";

const money = (v: number) => "$" + (Math.round(v * 100) / 100).toLocaleString(undefined, { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 });

export default function SettleTab({ d }: { d: RoundData }) {
  const [basis, setBasis] = useState<"dec" | "proj">("proj");
  const [armed, setArmed] = useState<string | null>(null);
  const ids = d.players.map((p) => p.id);

  const flows: Flow[] = useMemo(
    () => (d.course ? d.games.flatMap((g) => gameFlows(g, d.lite, d.course!, d.scores, d.nameOf)) : []),
    [d.games, d.lite, d.course, d.scores, d.nameOf]
  );
  const live = d.live;
  const net = useMemo(() => netBalances(flows, ids, live && basis === "dec"), [flows, ids, live, basis]);
  const transfers = useMemo(() => minimiseTransfers(net), [net]);
  const undecided = flows.filter((f) => !f.decided).length;

  function arm(k: string) { setArmed(k); setTimeout(() => setArmed((x) => (x === k ? null : x)), 3500); }

  async function finish() {
    if (armed !== "finish") return arm("finish");
    const all = minimiseTransfers(netBalances(flows, ids, false));
    try { await api("POST", `/rounds/${d.round!.id}/finalize`, { transfers: all }); d.toast("Round finished. Transfers locked in."); d.reload(); }
    catch (e) { d.toast(errMsg(e)); }
  }
  async function reopen() {
    if (armed !== "reopen") return arm("reopen");
    try { await api("POST", `/rounds/${d.round!.id}/reopen`); d.reload(); } catch (e) { d.toast(errMsg(e)); }
  }

  const rows = [...d.players].sort((a, b) => (net[b.id] || 0) - (net[a.id] || 0));

  return (
    <div className="stack">
      {live ? (
        <>
          <div className="seg" role="group" aria-label="Which bets">
            <button aria-pressed={basis === "proj"} onClick={() => setBasis("proj")}>If it ended now</button>
            <button aria-pressed={basis === "dec"} onClick={() => setBasis("dec")}>Decided only</button>
          </div>
          <p className="small muted">{basis === "proj" ? "Bets still in play are paid to whoever leads right now." : "Only nines, matches, skins and pots that can't change any more."}</p>
        </>
      ) : <p className="small muted">Round finished. These transfers are locked in.</p>}

      <h2>Net</h2>
      <div className="card">
        {rows.map((p) => {
          const v = live ? net[p.id] || 0 : finishedNet(d, p.id);
          return (
            <div className="tr" key={p.id}>
              <span className="who"><Avatar name={p.name} /><span className="ellipsis">{p.name}{p.id === d.meId && <span className="you">you</span>}</span></span>
              <span className={`num b ${v > 0 ? "pos" : v < 0 ? "neg" : "muted"}`}>{v > 0 ? "+" : v < 0 ? "−" : ""}{money(Math.abs(v))}</span>
            </div>
          );
        })}
      </div>

      <h2>Who pays whom</h2>
      {live ? (
        transfers.length ? (
          <div className="card">{transfers.map((t) => <TransferRow key={t.from + t.to} t={t} d={d} />)}</div>
        ) : <div className="card muted">Nothing owed yet.</div>
      ) : d.payments.length ? (
        <div className="card">{d.payments.map((p) => <TransferRow key={p.id} t={{ from: p.from_player, to: p.to_player, amount: p.amount }} d={d} payment={p} />)}</div>
      ) : <div className="card muted">Everyone's square. Nothing to pay.</div>}

      {live && d.isOwner && (
        <div className="card stack">
          <b>Finish the round</b>
          <span className="small muted">
            Locks scores and saves the transfers above{undecided ? `. ${undecided} bet${undecided > 1 ? "s are" : " is"} still open and will be paid on current standings` : ""}. Players then mark each transfer paid and received.
          </span>
          <button className={armed === "finish" ? "armed" : "primary"} onClick={finish}>{armed === "finish" ? "Tap again to finish" : "Finish & lock transfers"}</button>
        </div>
      )}
      {!live && d.isOwner && (
        <button className={armed === "reopen" ? "armed" : "ghost"} onClick={reopen}>{armed === "reopen" ? "Tap again to reopen scoring" : "Reopen round to fix scores"}</button>
      )}

      <details className="card">
        <summary><b>Every bet, line by line</b></summary>
        <div className="stack-s top-s">
          {flows.length === 0 ? <span className="muted small">No money has changed hands yet.</span> : flows.map((f, i) => (
            <div key={i} className="tr small">
              <span className="min0 ellipsis">{d.nameOf(f.from)} → {d.nameOf(f.to)} <span className="muted">· {f.label}{f.decided ? "" : " (open)"}</span></span>
              <span className="num">{money(f.amount)}</span>
            </div>
          ))}
        </div>
      </details>
    </div>
  );
}

function finishedNet(d: RoundData, pid: string) {
  let v = 0;
  d.payments.forEach((p) => { if (p.to_player === pid) v += p.amount; if (p.from_player === pid) v -= p.amount; });
  return v;
}

function TransferRow({ t, d, payment }: { t: Transfer; d: RoundData; payment?: RoundData["payments"][number] }) {
  const [qr, setQr] = useState(false);
  const payee = d.players.find((p) => p.id === t.to);
  const payer = d.players.find((p) => p.id === t.from);
  const target = parsePayNow(payee?.paynow);
  const iAmPayer = payer?.user_id === d.uid;
  const iAmPayee = payee?.user_id === d.uid;
  const canMark = payment && payment.status === "pending" && (iAmPayer || d.isOwner);
  const canConfirm = payment && payment.status !== "confirmed" && (iAmPayee || (d.isOwner && !payee?.user_id));
  const canUndo = payment && payment.status !== "pending" && (iAmPayer || iAmPayee || d.isOwner);

  async function setStatus(s: string) {
    try { await api("POST", `/payments/${payment!.id}/status`, { status: s }); d.reload(); } catch (e) { d.toast(errMsg(e)); }
  }
  async function copy() {
    try { await navigator.clipboard.writeText(payee?.paynow || ""); d.toast("PayNow number copied"); } catch { d.toast(payee?.paynow || ""); }
  }

  return (
    <div className="pay">
      <div className="row between">
        <span className="min0"><b>{payer?.name}</b> <span className="muted">pays</span> <b>{payee?.name}</b></span>
        <span className="amt">{money(t.amount)}</span>
      </div>
      <div className="row gap-s wrap">
        {payment && <span className={`pill ${payment.status}`}>{{ pending: "Unpaid", paid: "Marked paid", confirmed: "Received" }[payment.status]}</span>}
        {payee?.paynow ? (
          <>
            <button className="ghost small" onClick={copy}>PayNow {payee.paynow}</button>
            {target && <button className="ghost small" onClick={() => setQr(!qr)}>{qr ? "Hide QR" : "QR"}</button>}
          </>
        ) : <span className="small muted">{payee?.name} hasn't added PayNow</span>}
        {canMark && <button className="small" onClick={() => setStatus("paid")}>{iAmPayer ? "I've paid" : "Mark paid"}</button>}
        {canConfirm && <button className="small primary" onClick={() => setStatus("confirmed")}>Received</button>}
        {canUndo && <button className="ghost small" onClick={() => setStatus("pending")}>Undo</button>}
      </div>
      {qr && target && <PayQR payload={payNowPayload({ target, amount: t.amount, name: payee!.name, reference: `GolfShou ${d.round!.name}` })} />}
    </div>
  );
}

function PayQR({ payload }: { payload: string }) {
  const [src, setSrc] = useState("");
  useEffect(() => { QRCode.toDataURL(payload, { margin: 1, width: 240, errorCorrectionLevel: "M" }).then(setSrc); }, [payload]);
  return (
    <div className="qr">
      {src && <img src={src} alt="PayNow QR code" width={240} height={240} />}
      <span className="small muted">Payer scans this in their banking app. Check the name and amount before confirming.</span>
    </div>
  );
}
