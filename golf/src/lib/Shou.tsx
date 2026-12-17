/** The GolfShou mark: the Keeper app icon, with rounded corners like an app icon. Decorative (the name is always written beside it). */
export default function Shou({ size = 32 }: { size?: number }) {
  return <img className="shou" src="/icon-512.png" width={size} height={size} alt="" aria-hidden="true" decoding="async" style={{ borderRadius: Math.round(size * 0.22) }} />;
}
