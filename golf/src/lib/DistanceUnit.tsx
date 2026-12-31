import { useState } from "react";
import type { LengthUnit } from "../engine/money";
import { getUnit, saveUnit } from "./units";

export default function DistanceUnit() {
  const [unit, setUnit] = useState(getUnit);
  function pick(value: LengthUnit) {
    saveUnit(value);
    setUnit(value);
  }
  return (
    <div className="stack-s">
      <span className="lbl">Distance unit</span>
      <div className="seg" role="group" aria-label="Distance unit">
        <button type="button" aria-pressed={unit === "m"} onClick={() => pick("m")}>Metres</button>
        <button type="button" aria-pressed={unit === "yd"} onClick={() => pick("yd")}>Yards</button>
      </div>
      <span className="small muted">Saved on this phone.</span>
    </div>
  );
}
