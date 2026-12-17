/**
 * The warrior Shou: the GolfShou mark. Original art.
 * mood "ready" holds the flag (the logo); "cheer" throws both fists up, eyes closed in a grin, for birdies and won skins;
 * "crown" is the ready pose wearing a little crown, for whoever leads the money.
 * Colours follow the theme unless given.
 */
export type ShouMood = "ready" | "cheer" | "crown";

export default function Shou({ size = 32, mood = "ready", main = "var(--go)", dark = "var(--felt2)", accent = "var(--acc)", eye = "var(--bg)", pole = "var(--ink)" }:
  { size?: number; mood?: ShouMood; main?: string; dark?: string; accent?: string; eye?: string; pole?: string }) {
  if (mood === "cheer") {
    return (
      <svg className="shou" width={size} height={size * 1.125} viewBox="0 0 64 72" aria-hidden="true">
        <path d="M27 15l5-11 5 11z" fill={accent} />
        <path d="M14 26L9 10l12 7h22l12-7-5 16v9L32 46 14 35z" fill={main} />
        {/* happy closed eyes */}
        <path d="M18 32q5-6 10 0M36 32q5-6 10 0" fill="none" stroke={eye} strokeWidth="3.2" strokeLinecap="round" />
        <path d="M27 39q5 4 10 0" fill="none" stroke={eye} strokeWidth="2.6" strokeLinecap="round" />
        <path d="M17 49h30l5 19H12z" fill={dark} />
        {/* both fists up */}
        <path d="M17 50L5 36l5-3 11 13zM47 50l12-14-5-3-11 13z" fill={main} />
        <path d="M3 31l6-4 4 6-6 4zM61 31l-6-4-4 6 6 4z" fill={accent} />
        <path d="M26 49l6 9 6-9" fill="none" stroke={main} strokeWidth="3" strokeLinejoin="round" />
      </svg>
    );
  }
  return (
    <svg className="shou" width={size} height={size * 1.125} viewBox="0 0 64 72" aria-hidden="true">
      <path d="M52 4v64" stroke={pole} strokeWidth="3" strokeLinecap="round" />
      <path d="M52 5l11 5-11 5z" fill={accent} />
      {mood === "crown" ? <path d="M22 16l3-9 4 5 3-7 3 7 4-5 3 9z" fill="var(--g-bonus-ink, #C99400)" /> : <path d="M27 15l5-11 5 11z" fill={accent} />}
      <path d="M14 26L9 10l12 7h22l12-7-5 16v9L32 46 14 35z" fill={main} />
      <path d="M17 28l11 4v4H17zM47 28l-11 4v4h11z" fill={eye} />
      <path d="M17 49h30l5 19H12z" fill={dark} />
      <path d="M10 47l12-2-5 12zM54 47l-12-2 5 12z" fill={main} />
      <path d="M26 49l6 9 6-9" fill="none" stroke={main} strokeWidth="3" strokeLinejoin="round" />
      <path d="M46 56l6-6" stroke={main} strokeWidth="6" strokeLinecap="round" />
    </svg>
  );
}
