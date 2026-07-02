import type { ThemeMode } from '@shared/types'

// ---------------------------------------------------------------------------
// Theme controller (P1-5). Toggles the root `data-theme` attribute (which flips
// the CSS variable set in theme.css) and overrides the coral accent variables
// from the user-picked colour. `system` follows the OS colour-scheme live.
// ---------------------------------------------------------------------------

const mql =
  typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-color-scheme: dark)')
    : null

let current: { theme: ThemeMode; color: string } = { theme: 'light', color: '#ff6f5e' }

function clamp(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)))
}

function hexToRgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return [255, 111, 94] // fall back to default coral
  const int = parseInt(m[1], 16)
  return [(int >> 16) & 255, (int >> 8) & 255, int & 255]
}

function rgbToHex(r: number, g: number, b: number): string {
  return '#' + [r, g, b].map((v) => clamp(v).toString(16).padStart(2, '0')).join('')
}

/** Lighten (amt > 0) or darken (amt < 0) a hex colour by a 0..1 fraction. */
function shade(hex: string, amt: number): string {
  const [r, g, b] = hexToRgb(hex)
  const t = amt < 0 ? 0 : 255
  const p = Math.abs(amt)
  return rgbToHex(r + (t - r) * p, g + (t - g) * p, b + (t - b) * p)
}

function rgba(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex)
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}

function applyAccent(color: string): void {
  const s = document.documentElement.style
  s.setProperty('--coral', color)
  s.setProperty('--coral-soft', shade(color, 0.2))
  s.setProperty('--coral-deep', shade(color, -0.16))
  s.setProperty('--coral-glow', rgba(color, 0.35))
}

/** Apply theme + accent. Call on load and whenever the settings change. */
export function applyTheme(theme: ThemeMode, color: string): void {
  current = { theme, color }
  const resolved = theme === 'system' ? (mql?.matches ? 'dark' : 'light') : theme
  document.documentElement.dataset.theme = resolved
  applyAccent(color)
}

// Keep `system` in sync when the OS switches between light/dark at runtime.
mql?.addEventListener?.('change', () => {
  if (current.theme === 'system') applyTheme(current.theme, current.color)
})
