/**
 * The iridescent ribbon on frosted cards (BillTap Premium, approved Concept D).
 *
 * Original art: soft pastel bands, blurred, drawn inline so there is no image
 * to fetch. The pastel stops are the art itself, not theme colours, which is
 * why this lives outside src/components/ui. Quieter at night (.frost-ribbon in
 * src/index.css). Each instance needs its own `id` so gradient ids don't clash.
 */
export default function GlassRibbon({ className = "", id }) {
  return (
    <svg viewBox="0 0 320 220" className={`frost-ribbon ${className}`} aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={`${id}-a`} x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor="#ffd1a8" />
          <stop offset="0.45" stopColor="#f7a8cf" />
          <stop offset="1" stopColor="#c9b8ff" />
        </linearGradient>
        <linearGradient id={`${id}-b`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#bfeedd" />
          <stop offset="0.5" stopColor="#fbe4a6" />
          <stop offset="1" stopColor="#f6a6c4" />
        </linearGradient>
        <filter id={`${id}-blur`} x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="9" /></filter>
        <filter id={`${id}-soft`} x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="2.2" /></filter>
      </defs>
      <g filter={`url(#${id}-blur)`} opacity="0.75">
        <path d="M40 210 C 120 150, 170 120, 300 30 L 320 60 C 210 140, 150 180, 90 220 Z" fill={`url(#${id}-a)`} />
        <path d="M110 220 C 170 170, 230 120, 320 90 L 320 130 C 250 160, 200 190, 160 220 Z" fill={`url(#${id}-b)`} />
      </g>
      <g filter={`url(#${id}-soft)`} opacity="0.9" fill="none" strokeLinecap="round">
        <path d="M70 214 C 150 156, 200 118, 306 44" stroke={`url(#${id}-a)`} strokeWidth="5" />
        <path d="M96 218 C 170 164, 222 128, 314 74" stroke={`url(#${id}-b)`} strokeWidth="3.5" />
        <path d="M128 220 C 190 176, 240 142, 318 106" stroke={`url(#${id}-a)`} strokeWidth="2.5" />
        <path d="M58 206 C 132 152, 186 108, 296 22" stroke="#ffffff" strokeWidth="1.6" className="frost-ribbon-glint" />
      </g>
    </svg>
  );
}
