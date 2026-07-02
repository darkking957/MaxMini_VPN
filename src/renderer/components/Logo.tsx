/** 星芒 (star-burst) brand mark — a four-point sparkle with a coral gradient. */
export function Logo({ size = 30 }: { size?: number }): JSX.Element {
  const id = 'mm-star-grad'
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-label="MaxMini">
      <defs>
        <linearGradient id={id} x1="8" y1="6" x2="40" y2="42" gradientUnits="userSpaceOnUse">
          <stop stopColor="#ff8a7a" />
          <stop offset="1" stopColor="#e8533f" />
        </linearGradient>
        <radialGradient id={`${id}-bg`} cx="0.5" cy="0.4" r="0.7">
          <stop stopColor="#1c3163" />
          <stop offset="1" stopColor="#0b1730" />
        </radialGradient>
      </defs>
      <rect x="2" y="2" width="44" height="44" rx="12" fill={`url(#${id}-bg)`} stroke="rgba(255,255,255,0.08)" />
      {/* main four-point star */}
      <path
        d="M24 8 C25.4 16.2 28.2 19 36.4 20.4 C28.2 21.8 25.4 24.6 24 32.8 C22.6 24.6 19.8 21.8 11.6 20.4 C19.8 19 22.6 16.2 24 8 Z"
        transform="translate(0 3)"
        fill={`url(#${id})`}
      />
      {/* small accent sparkle */}
      <path
        d="M34 30 C34.6 33.2 35.6 34.2 38.8 34.8 C35.6 35.4 34.6 36.4 34 39.6 C33.4 36.4 32.4 35.4 29.2 34.8 C32.4 34.2 33.4 33.2 34 30 Z"
        fill="#ff8a7a"
        opacity="0.9"
      />
    </svg>
  )
}
