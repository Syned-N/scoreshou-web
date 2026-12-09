/** Round initials avatar with a stable colour per name, as in ChipStack's seats. */
export function hueOf(name: string): number {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) % 360;
  return h;
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  return (parts.length === 1 ? parts[0].slice(0, 2) : parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export default function Avatar({ name, size, ring }: { name: string; size?: "lg"; ring?: boolean }) {
  return (
    <span className={`av ${size || ""} ${ring ? "ring" : ""}`} style={{ ["--h" as string]: hueOf(name) }} aria-hidden="true">
      {initials(name)}
    </span>
  );
}
