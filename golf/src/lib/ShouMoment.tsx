import { useEffect, useState } from "react";
import Shou from "./Shou";

/**
 * A short celebration for a birdie or a won skin. It floats above the tabs, ignores taps (pointer-events: none),
 * never moves the layout and goes by itself, so scoring carries straight on. Reduced motion: shown without animation.
 */
export interface Moment { id: number; title: string; line: string }

export default function ShouMoment({ m }: { m: Moment | null }) {
  const [shown, setShown] = useState<Moment | null>(null);
  useEffect(() => {
    if (!m) return;
    setShown(m);
    const t = window.setTimeout(() => setShown((x) => (x?.id === m.id ? null : x)), 2200);
    return () => window.clearTimeout(t);
  }, [m]);
  if (!shown) return null;
  return (
    <div className="moment" key={shown.id} role="status" aria-live="polite">
      <Shou size={44} mood="cheer" main="#fff" dark="#FFD9C7" accent="#FFE8A3" eye="var(--acc)" />
      <span className="min0"><b>{shown.title}</b><span>{shown.line}</span></span>
    </div>
  );
}
