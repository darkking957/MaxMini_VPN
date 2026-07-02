import { useApp } from '../store'
import { useT } from '../i18n'
import { fmtBytes } from '../utils'

/** Lightweight dual-area sparkline for up/down throughput history. */
export function TrafficChart(): JSX.Element {
  const history = useApp((s) => s.history)
  const traffic = useApp((s) => s.traffic)
  const t = useT()

  const w = 100
  const h = 40
  const max = Math.max(1, ...history.map((p) => Math.max(p.up, p.down)))

  const path = (key: 'up' | 'down') => {
    const pts = history.map((p, i) => {
      const x = (i / (history.length - 1)) * w
      const y = h - (p[key] / max) * (h - 2) - 1
      return `${x.toFixed(2)},${y.toFixed(2)}`
    })
    return `M0,${h} L${pts.join(' L')} L${w},${h} Z`
  }
  const line = (key: 'up' | 'down') =>
    'M' +
    history
      .map((p, i) => {
        const x = (i / (history.length - 1)) * w
        const y = h - (p[key] / max) * (h - 2) - 1
        return `${x.toFixed(2)},${y.toFixed(2)}`
      })
      .join(' L')

  return (
    <div className="card" style={{ padding: 18 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 12 }}>
        <div style={{ fontSize: 13, fontWeight: 600 }}>{t('chart.realtime')}</div>
        <div style={{ display: 'flex', gap: 18, fontSize: 12 }}>
          <span style={{ color: 'var(--coral)' }}>↑ {fmtBytes(traffic?.up ?? 0, true)}</span>
          <span style={{ color: 'var(--ok)' }}>↓ {fmtBytes(traffic?.down ?? 0, true)}</span>
        </div>
      </div>
      <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" style={{ width: '100%', height: 120 }}>
        <defs>
          <linearGradient id="g-down" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="var(--ok)" stopOpacity="0.5" />
            <stop offset="1" stopColor="var(--ok)" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="g-up" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="var(--coral)" stopOpacity="0.5" />
            <stop offset="1" stopColor="var(--coral)" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d={path('down')} fill="url(#g-down)" />
        <path d={line('down')} fill="none" stroke="var(--ok)" strokeWidth="0.8" vectorEffect="non-scaling-stroke" />
        <path d={path('up')} fill="url(#g-up)" />
        <path d={line('up')} fill="none" stroke="var(--coral)" strokeWidth="0.8" vectorEffect="non-scaling-stroke" />
      </svg>
    </div>
  )
}
