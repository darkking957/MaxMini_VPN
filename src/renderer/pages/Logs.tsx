import { useEffect, useRef, useState } from 'react'
import { useApp } from '../store'
import { useT } from '../i18n'
import { fmtTime } from '../utils'

const LEVEL_COLOR: Record<string, string> = {
  error: 'var(--bad)',
  warn: 'var(--warn)',
  info: 'var(--ok)',
  debug: 'var(--text-muted)'
}

export function Logs(): JSX.Element {
  const logs = useApp((s) => s.logs)
  const t = useT()
  const [filter, setFilter] = useState('')
  const [autoscroll, setAutoscroll] = useState(true)
  const endRef = useRef<HTMLDivElement>(null)

  const shown = logs.filter((l) => !filter || l.message.toLowerCase().includes(filter.toLowerCase()))

  useEffect(() => {
    if (autoscroll) endRef.current?.scrollIntoView({ behavior: 'auto' })
  }, [shown.length, autoscroll])

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div className="page-head">
        <div>
          <h1>{t('logs.title')}</h1>
          <div className="desc">{t('logs.subtitle', { count: logs.length })}</div>
        </div>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <label style={{ fontSize: 12 }} className="muted">
            <input
              type="checkbox"
              checked={autoscroll}
              onChange={(e) => setAutoscroll(e.target.checked)}
              style={{ marginRight: 6 }}
            />
            {t('logs.autoscroll')}
          </label>
          <button className="btn sm" onClick={() => window.maxmini.openLogsDir()}>
            {t('logs.openDir')}
          </button>
        </div>
      </div>

      <input
        className="field"
        placeholder={t('logs.filter')}
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        style={{ marginBottom: 12 }}
      />

      <div
        className="card mono"
        style={{ flex: 1, overflowY: 'auto', fontSize: 12, lineHeight: 1.7, padding: 14 }}
      >
        {!shown.length ? (
          <div className="muted">{t('logs.empty')}</div>
        ) : (
          shown.slice(-1000).map((l, i) => (
            <div key={i} style={{ display: 'flex', gap: 10 }}>
              <span className="muted" style={{ flex: 'none' }}>
                {fmtTime(l.ts)}
              </span>
              <span style={{ flex: 'none', width: 46, color: LEVEL_COLOR[l.level] ?? 'var(--text-muted)' }}>
                {l.level}
              </span>
              <span style={{ color: 'var(--text-dim)', wordBreak: 'break-all' }}>{l.message}</span>
            </div>
          ))
        )}
        <div ref={endRef} />
      </div>
    </div>
  )
}
