/** The warrior Shou holding the flag: the GolfShou mark. Colours follow the theme unless given. */
export default function Shou({ size = 32, main = "var(--go)", dark = "var(--felt2)", accent = "var(--acc)", eye = "var(--bg)", pole = "var(--ink)" }:
  { size?: number; main?: string; dark?: string; accent?: string; eye?: string; pole?: string }) {
  return (
    <svg className="shou" width={size} height={size * 1.125} viewBox="0 0 64 72" aria-hidden="true">
      <path d="M52 4v64" stroke={pole} strokeWidth="3" strokeLinecap="round" />
      <path d="M52 5l11 5-11 5z" fill={accent} />
      <path d="M27 15l5-11 5 11z" fill={accent} />
      <path d="M14 26L9 10l12 7h22l12-7-5 16v9L32 46 14 35z" fill={main} />
      <path d="M17 28l11 4v4H17zM47 28l-11 4v4h11z" fill={eye} />
      <path d="M17 49h30l5 19H12z" fill={dark} />
      <path d="M10 47l12-2-5 12zM54 47l-12-2 5 12z" fill={main} />
      <path d="M26 49l6 9 6-9" fill="none" stroke={main} strokeWidth="3" strokeLinejoin="round" />
      <path d="M46 56l6-6" stroke={main} strokeWidth="6" strokeLinecap="round" />
    </svg>
  );
}
