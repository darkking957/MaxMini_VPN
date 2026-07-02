import { useEffect, useMemo, useRef, useState } from 'react'
import { useApp } from '../store'
import { useT } from '../i18n'
import { fmtTime } from '../utils'
import { IconCopy, IconTrash } from '../components/icons'

const LEVEL_COLOR: Record<string, string> = {
  error: 'var(--bad)',
  warn: 'var(--warn)',
  info: 'var(--ok)',
  debug: 'var(--text-muted)'
}

const LEVELS = ['all', 'info', 'warn', 'error'] as const
type LevelFilter = (typeof LEVELS)[number]

export function Logs(): JSX.Element {
  const logs = useApp((s) => s.logs)
  const clearLogs = useApp((s) => s.clearLogs)
  const toast = useApp((s) => s.toast)
  const t = useT()
  const [filter, setFilter] = useState('')
  const [level, setLevel] = useState<LevelFilter>('all')
  const [autoscroll, setAutoscroll] = useState(true)
  const endRef = useRef<HTMLDivElement>(null)

  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase()
    return logs.filter((l) => {
      if (level !== 'all' && l.level !== level) return false
      if (q && !l.message.toLowerCase().includes(q)) return false
      return true
    })
  }, [logs, filter, level])

  useEffect(() => {
    if (autoscroll) endRef.current?.scrollIntoView({ behavior: 'auto' })
  }, [shown.length, autoscroll])

  const copyVisible = async (): Promise<void> => {
    const text = shown.map((l) => `${fmtTime(l.ts)} ${l.level.toUpperCase()} ${l.message}`).join('\n')
    if (!text) return
    try {
      await navigator.clipboard.writeText(text)
      toast('ok', t('logs.copied', { count: shown.length }))
    } catch {
      toast('err', t('dash.opFail'))
    }
  }

  const clear = (): void => {
    clearLogs()
    toast('ok', t('logs.cleared'))
  }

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
          <button className="btn sm" onClick={copyVisible} disabled={!shown.length}>
            <IconCopy size={15} /> {t('logs.copy')}
          </button>
          <button className="btn sm" onClick={clear} disabled={!logs.length}>
            <IconTrash size={15} /> {t('logs.clear')}
          </button>
          <button className="btn sm" onClick={() => window.maxmini.openLogsDir()}>
            {t('logs.openDir')}
          </button>
        </div>
      </div>

      <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 12 }}>
        <input
          className="field"
          placeholder={t('logs.filter')}
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          style={{ flex: 1 }}
        />
        <div className="segment">
          {LEVELS.map((lv) => (
            <button key={lv} className={level === lv ? 'active' : ''} onClick={() => setLevel(lv)}>
              {lv === 'all' ? t('logs.levelAll') : lv.toUpperCase()}
            </button>
          ))}
        </div>
      </div>

      <div className="card mono log-view" style={{ flex: 1, overflowY: 'auto', fontSize: 12, lineHeight: 1.7, padding: 14 }}>
        {!shown.length ? (
          <div className="muted">{t('logs.empty')}</div>
        ) : (
          shown.slice(-2000).map((l, i) => (
            <div key={i} className="log-line">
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
