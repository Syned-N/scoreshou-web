import { useId, useState } from "react";

/**
 * The Keeper (the young Pixiu) in one of five poses. These are image slots: drop the finished art in
 * public/keeper/<mood>.png and it appears. Until then the Keeper app icon stands in, inside a soft frame.
 * The Keeper is never a player's picture, and never sits next to coins or money amounts.
 */
export type Mood = "cheeky" | "focused" | "curious" | "content" | "celebrating";
export const KEEPER_ART: Record<Mood, string> = {
  cheeky: "/keeper/cheeky.png", focused: "/keeper/focused.png", curious: "/keeper/curious.png", content: "/keeper/content.png",
  celebrating: "/keeper/celebrating.png", // sitting side-on, paw on the ball, open smile: the end of a round
};

export function Keeper({ mood, size = 96, className = "" }: { mood: Mood; size?: number; className?: string }) {
  const [art, setArt] = useState(true);
  return (
    <span className={`keeper ${art ? "" : "ph"} ${className}`} data-mood={mood} style={{ width: size, height: size }} aria-hidden="true">
      {art
        ? <img src={KEEPER_ART[mood]} width={size} height={size} alt="" decoding="async" onError={() => setArt(false)} />
        : <img src="/icon-512.png" width={Math.round(size * 0.78)} height={Math.round(size * 0.78)} alt="" decoding="async" />}
    </span>
  );
}

/** The flag-pin mark that sits above the name. */
export function Pin({ size = 22 }: { size?: number }) {
  return (
    <svg className="pin" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M8 22V3" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" fill="none" />
      <path d="M8 3.5l10 3.8L8 11z" fill="currentColor" />
      <ellipse cx="8" cy="22" rx="5" ry="1.2" fill="currentColor" opacity=".35" />
    </svg>
  );
}

/** "GolfShou" in Cormorant Garamond with the pin above. The only tagline is "More than a score." */
export function Wordmark({ size = "md", tagline = false }: { size?: "sm" | "md" | "lg"; tagline?: boolean }) {
  return (
    <span className={`wordmark wm-${size}`}>
      <Pin size={size === "lg" ? 40 : size === "md" ? 34 : 20} />
      <span className="wm-name">GolfShou</span>
      {tagline && <span className="wm-tag">More than a score.</span>}
    </span>
  );
}

/**
 * Scenic backgrounds, also image slots, with a day set (Light) and a night set (Night).
 * "home" sits behind sign-in, profile setup and Home; "past" behind Past rounds;
 * "round" rotates by round id. Files go in public/scenes/<file>.jpg. Until they exist
 * a flat colour shows instead (see .scene in styles.css). A faint Imperial
 * Jade tint is laid over every photo so it sits with the palette.
 */
export type SceneName = "home" | "past" | "round";
const DAY_ROUND = ["day-sunrise", "day-coast"];
const NIGHT_ROUND = ["night-misty", "night-coast", "night-golden", "night-dusk"];
function hashOf(key: string) {
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
  return h;
}
export function sceneFiles(name: SceneName, key = ""): [string, string] {
  if (name === "home") return ["day-course", "night-course"];
  if (name === "past") return ["day-coast", "night-coast"];
  const h = hashOf(key);
  return [DAY_ROUND[h % DAY_ROUND.length], NIGHT_ROUND[h % NIGHT_ROUND.length]];
}
export function Scene({ name, k = "" }: { name: SceneName; k?: string }) {
  const [day, night] = sceneFiles(name, k);
  const tint = useId();
  const style = {
    ["--sky-tint" as string]: `url("#${tint}")`,
    ["--art-day" as string]: `url("/scenes/${day}.jpg")`,
    ["--art-night" as string]: `url("/scenes/${night}.jpg")`,
  };
  return (
    <div className={`scene scene-${name}`} data-day={day} data-night={night} style={style} aria-hidden="true">
      {name === "home" && (
        <svg width="0" height="0" focusable="false">
          {/* Use the blue sky and green grass as masks for Imperial Jade.
              Only soften the mask, leaving the landscape itself sharp. */}
          <filter id={tint} colorInterpolationFilters="sRGB">
            <feColorMatrix in="SourceGraphic" result="sky"
              values="0 0 0 0 .063  0 0 0 0 .22  0 0 0 0 .17  -6 0 6 0 .2" />
            <feColorMatrix in="SourceGraphic" result="grass"
              values="0 0 0 0 .063  0 0 0 0 .22  0 0 0 0 .17  0 1.8 -1.8 0 -.15" />
            <feBlend in="grass" in2="sky" />
            <feGaussianBlur stdDeviation="20" edgeMode="duplicate" result="tint" />
            <feBlend in="tint" in2="SourceGraphic" />
          </filter>
        </svg>
      )}
    </div>
  );
}

/** An empty or waiting state: small Keeper, one line of what's happening, and what to do next. */
export function EmptyState({ mood = "curious", title, children, action }: { mood?: Mood; title: string; children?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="card empty-state" role="status">
      <Keeper mood={mood} size={64} />
      <div className="min0 stack-s">
        <b>{title}</b>
        {children && <span className="small muted">{children}</span>}
        {action}
      </div>
    </div>
  );
}
