import { useState } from "react";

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
      <path d="M8 3.5l10 3.8L8 11z" fill="var(--ember)" />
      <ellipse cx="8" cy="22" rx="5" ry="1.2" fill="currentColor" opacity=".35" />
    </svg>
  );
}

/** "GolfShou" in Cormorant Garamond with the pin above. The only tagline is "More than a score." */
export function Wordmark({ size = "md", tagline = false }: { size?: "sm" | "md" | "lg"; tagline?: boolean }) {
  return (
    <span className={`wordmark wm-${size}`}>
      <Pin size={size === "lg" ? 30 : size === "md" ? 22 : 16} />
      <span className="wm-name">GolfShou</span>
      {tagline && <span className="wm-tag">More than a score.</span>}
    </span>
  );
}

/**
 * Scenic backgrounds, also image slots. "course" is the painted daylight course behind sign-in and Home;
 * the others rotate behind the solid cards on other screens. Files go in public/scenes/<name>.jpg.
 * Until they exist a painted-style gradient shows instead (see .scene in styles.css).
 */
export type SceneName = "course" | "fairway" | "dusk" | "links" | "lake";
export const SCENES: SceneName[] = ["fairway", "links", "lake", "dusk"];
export function sceneFor(key: string): SceneName {
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
  return SCENES[h % SCENES.length];
}
export function Scene({ name }: { name: SceneName }) {
  return <div className={`scene scene-${name}`} style={{ ["--art" as string]: `url("/scenes/${name}.jpg")` }} aria-hidden="true" />;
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
