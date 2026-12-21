import { useState } from "react";
import { useSession } from "../lib/session";
import { api, errMsg } from "../lib/api";
import SetupHeader from "../lib/SetupHeader";
import DistanceUnit from "../lib/DistanceUnit";
import { TopBar } from "../App";

/** Set by sign-in for a brand-new player; the profile steps show until they finish or skip. */
export const SETUP_KEY = "gs_setup";
export const setupPending = () => { try { return localStorage.getItem(SETUP_KEY) === "1"; } catch { return false; } };
const setupDone = () => { try { localStorage.removeItem(SETUP_KEY); } catch { /* storage blocked */ } };

/** Create your profile: 1 Name, 2 Settlement, 3 Done. Everything here can be skipped and changed later in Profile. */
export default function Setup({ onDone }: { onDone: () => void }) {
  const { profile, refreshProfile } = useSession();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [name, setName] = useState(profile?.display_name || "");
  const [hcp, setHcp] = useState(profile?.handicap == null ? "" : String(profile.handicap));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const hcpBad = hcp.trim() !== "" && !(Number(hcp) >= -10 && Number(hcp) <= 54);

  async function save() {
    setBusy(true); setErr(null);
    try {
      await api("PATCH", "/me", {
        display_name: name.trim().slice(0, 40) || profile!.display_name,
        handicap: hcp.trim() === "" || hcpBad ? null : Number(hcp),
      });
      await refreshProfile();
      setStep(3);
    } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  }
  function finish() { setupDone(); onDone(); }

  return (
    <div className="setup">
      <TopBar title="Create your profile" />
      <div className="page narrow heritage-form">
        <SetupHeader flow="profile" name={name} title={name || "Your profile"} step={step} />

        {step === 1 && (
          <form className="card stack" onSubmit={(e) => { e.preventDefault(); if (name.trim() && !hcpBad) setStep(2); }}>
            <label className="lbl" htmlFor="sname">Display name</label>
            <input id="sname" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} autoComplete="nickname" required />
            <label className="lbl" htmlFor="shcp">Handicap index (optional)</label>
            <input id="shcp" inputMode="decimal" value={hcp} aria-invalid={hcpBad} onChange={(e) => setHcp(e.target.value)} placeholder="e.g. 14.2" />
            {hcpBad && <p className="err">Handicap is a number from -10 to 54.</p>}
            <button className="primary big" disabled={!name.trim() || hcpBad}>Next</button>
            <button type="button" className="ghost" disabled={busy} onClick={() => save()}>Skip for now</button>
          </form>
        )}

        {step === 2 && (
          <div className="card stack">
            <DistanceUnit />
            <button className="primary big" disabled={busy} onClick={() => save()}>{busy ? "Saving…" : "Next"}</button>
            <div className="row between">
              <button className="ghost" disabled={busy} onClick={() => setStep(1)}>Back</button>
              <button className="ghost" disabled={busy} onClick={() => save()}>Skip for now</button>
            </div>
          </div>
        )}

        {err && <p className="err card">{err}</p>}
        {step === 3 && (
          <div className="card stack">
            <b>You're set, {profile?.display_name}.</b>
            <span className="small muted">Change any of this in Profile. GolfShou never holds or moves money: friends pay each other directly.</span>
            <button className="primary big" onClick={finish}>Go to Home</button>
          </div>
        )}
      </div>
    </div>
  );
}
