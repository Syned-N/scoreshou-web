import type { Rules } from "../engine/rally";

/** Scoring rules for one sport. Big segmented buttons, one choice per row. */
export default function RulesForm({ rules, set, singlesToggle = true }: { rules: Rules; set: (r: Rules) => void; singlesToggle?: boolean }) {
  if (rules.sport === "pickleball") {
    const r = rules;
    return (
      <div className="stack-s">
        <span className="lbl">Scoring</span>
        <div className="seg" role="group" aria-label="Scoring">
          <button aria-pressed={r.scoring === "sideout"} onClick={() => set({ ...r, scoring: "sideout" })}>Side-out (0-0-2)</button>
          <button aria-pressed={r.scoring === "rally"} onClick={() => set({ ...r, scoring: "rally" })}>Rally</button>
        </div>
        <span className="lbl">Game to</span>
        <div className="seg" role="group" aria-label="Game to">
          {[11, 15, 21].map((n) => <button key={n} aria-pressed={r.to === n} onClick={() => set({ ...r, to: n })}>{n}</button>)}
        </div>
        <span className="lbl">Win by</span>
        <div className="seg" role="group" aria-label="Win by">
          <button aria-pressed={r.winBy === 2} onClick={() => set({ ...r, winBy: 2 })}>2</button>
          <button aria-pressed={r.winBy === 1} onClick={() => set({ ...r, winBy: 1 })}>1</button>
        </div>
        <span className="lbl">Match</span>
        <div className="seg" role="group" aria-label="Games per match">
          <button aria-pressed={r.games === 1} onClick={() => set({ ...r, games: 1 })}>1 game</button>
          <button aria-pressed={r.games === 3} onClick={() => set({ ...r, games: 3 })}>Best of 3</button>
          <button aria-pressed={r.games === 5} onClick={() => set({ ...r, games: 5 })}>Best of 5</button>
        </div>
        {singlesToggle && (
          <>
            <span className="lbl">Format</span>
            <div className="seg" role="group" aria-label="Doubles or singles">
              <button aria-pressed={r.doubles} onClick={() => set({ ...r, doubles: true })}>Doubles</button>
              <button aria-pressed={!r.doubles} onClick={() => set({ ...r, doubles: false })}>Singles</button>
            </div>
          </>
        )}
      </div>
    );
  }
  const r = rules;
  return (
    <div className="stack-s">
      <span className="lbl">At 40-40</span>
      <div className="seg" role="group" aria-label="Deuce">
        <button aria-pressed={r.deuce === "golden"} onClick={() => set({ ...r, deuce: "golden" })}>Golden point</button>
        <button aria-pressed={r.deuce === "advantage"} onClick={() => set({ ...r, deuce: "advantage" })}>Advantage</button>
      </div>
      <span className="lbl">Match</span>
      <div className="seg" role="group" aria-label="Sets">
        <button aria-pressed={r.sets === 1} onClick={() => set({ ...r, sets: 1 })}>1 set</button>
        <button aria-pressed={r.sets === 3} onClick={() => set({ ...r, sets: 3 })}>Best of 3</button>
      </div>
      {r.sets === 3 && (
        <>
          <span className="lbl">Deciding set</span>
          <div className="seg" role="group" aria-label="Deciding set">
            <button aria-pressed={r.finalSet === "set"} onClick={() => set({ ...r, finalSet: "set" })}>Full set</button>
            <button aria-pressed={r.finalSet === "super"} onClick={() => set({ ...r, finalSet: "super" })}>Super tie-break to 10</button>
          </div>
        </>
      )}
      <span className="small muted">Sets have a tie-break to 7 at 6-6.</span>
    </div>
  );
}
