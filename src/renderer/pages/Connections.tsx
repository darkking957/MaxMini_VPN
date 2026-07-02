import { useEffect, useMemo, useRef, useState } from 'react'
import { useApp } from '../store'
import { useT, type TKey } from '../i18n'
import { fmtBytes } from '../utils'
import { IconActivity, IconClose2, IconTrash } from '../components/icons'
import type { Connection } from '@shared/types'

type GroupKey = 'none' | 'host' | 'chain' | 'rule'
type Rate = { u: number; d: number }

export function Connections(): JSX.Element {
  const running = useApp((s) => s.status.running)
  const toast = useApp((s) => s.toast)
  const t = useT()
  const [conns, setConns] = useState<Connection[]>([])
  const [rates, setRates] = useState<Map<string, Rate>>(new Map())
  const [hist, setHist] = useState<Rate[]>(Array.from({ length: 60 }, () => ({ u: 0, d: 0 })))
  const [group, setGroup] = useState<GroupKey>('none')
  const prev = useRef<Map<string, Rate>>(new Map())
  const lastTs = useRef<number>(Date.now())

  useEffect(() => {
    if (!running) {
      setConns([])
      setRates(new Map())
      prev.current = new Map()
      return
    }
    let alive = true
    const poll = async (): Promise<void> => {
      const list = await window.maxmini.connectionsList()
      if (!alive) return
      const now = Date.now()
      const dt = Math.max(0.5, (now - lastTs.current) / 1000)
      const next = new Map<string, Rate>()
      for (const c of list) {
        const p = prev.current.get(c.id)
        next.set(c.id, {
          u: p ? Math.max(0, (c.upload - p.u) / dt) : 0,
          d: p ? Math.max(0, (c.download - p.d) / dt) : 0
        })
      }
      prev.current = new Map(list.map((c) => [c.id, { u: c.upload, d: c.download }]))
      lastTs.current = now
      const totU = [...next.values()].reduce((a, b) => a + b.u, 0)
      const totD = [...next.values()].reduce((a, b) => a + b.d, 0)
      setRates(next)
      setConns(list)
      setHist((h) => [...h.slice(1), { u: totU, d: totD }])
    }
    poll()
    const id = setInterval(poll, 2000)
    return () => {
      alive = false
      clearInterval(id)
    }
  }, [running])

  const closeOne = async (id: string): Promise<void> => {
    const r = await window.maxmini.connectionClose(id)
    if (r.ok) {
      setConns((c) => c.filter((x) => x.id !== id))
      toast('ok', t('conn.closedOne'))
    } else toast('err', r.error ?? t('conn.closeFail'))
  }

  const closeAll = async (): Promise<void> => {
    const r = await window.maxmini.connectionsCloseAll()
    if (r.ok) {
      setConns([])
      toast('ok', t('conn.closedAll'))
    } else toast('err', r.error ?? t('conn.closeFail'))
  }

  const totals = useMemo(() => {
    let up = 0
    let down = 0
    for (const c of conns) {
      up += c.upload
      down += c.download
    }
    return { up, down }
  }, [conns])

  // ---- aggregation ------------------------------------------------------
  const aggregated = useMemo(() => {
    if (group === 'none') return []
    const keyOf = (c: Connection): string =>
      group === 'host' ? c.host : group === 'rule' ? c.rule || '—' : (c.chain.slice().reverse().join(' → ') || '—')
    const map = new Map<string, { key: string; count: number; up: number; down: number; ru: number; rd: number }>()
    for (const c of conns) {
      const k = keyOf(c)
      const g = map.get(k) ?? { key: k, count: 0, up: 0, down: 0, ru: 0, rd: 0 }
      const r = rates.get(c.id)
      g.count++
      g.up += c.upload
      g.down += c.download
      g.ru += r?.u ?? 0
      g.rd += r?.d ?? 0
      map.set(k, g)
    }
    return [...map.values()].sort((a, b) => b.rd + b.ru - (a.rd + a.ru))
  }, [conns, rates, group])

  const GROUPS: { key: GroupKey; label: TKey }[] = [
    { key: 'none', label: 'conn.groupNone' },
    { key: 'host', label: 'conn.groupHost' },
    { key: 'chain', label: 'conn.groupChain' },
    { key: 'rule', label: 'conn.groupRule' }
  ]

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>{t('conn.title')}</h1>
          <div className="desc">{t('conn.subtitle', { count: conns.length })}</div>
        </div>
        {running && conns.length > 0 && (
          <button className="btn" onClick={closeAll}>
            <IconTrash size={15} /> {t('conn.closeAll')}
          </button>
        )}
      </div>

      {!running ? (
        <div className="empty">
          <IconActivity size={40} />
          <div>{t('conn.notRunning')}</div>
        </div>
      ) : (
        <>
          <ThroughputChart hist={hist} totals={totals} />

          <div style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '14px 0' }}>
            <div className="segment">
              {GROUPS.map((g) => (
                <button key={g.key} className={group === g.key ? 'active' : ''} onClick={() => setGroup(g.key)}>
                  {t(g.label)}
                </button>
              ))}
            </div>
          </div>

          {!conns.length ? (
            <div className="empty">
              <IconActivity size={40} />
              <div>{t('conn.empty')}</div>
            </div>
          ) : group === 'none' ? (
            <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
                <thead>
                  <tr style={{ color: 'var(--text-muted)', textAlign: 'left' }}>
                    <th style={th}>{t('conn.colTarget')}</th>
                    <th style={th}>{t('conn.colChain')}</th>
                    <th style={th}>{t('conn.colRule')}</th>
                    <th style={{ ...th, textAlign: 'right' }}>{t('conn.colUp')}</th>
                    <th style={{ ...th, textAlign: 'right' }}>{t('conn.colDown')}</th>
                    <th style={{ ...th, width: 40 }} />
                  </tr>
                </thead>
                <tbody>
                  {conns.slice(0, 300).map((c) => {
                    const r = rates.get(c.id)
                    return (
                      <tr key={c.id} style={{ borderTop: '1px solid var(--line)' }}>
                        <td style={{ ...td, maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} className="mono" title={c.host}>
                          {c.host}
                        </td>
                        <td style={td} className="mono">
                          {c.chain.slice().reverse().join(' → ')}
                        </td>
                        <td style={td}>{c.rule}</td>
                        <td style={{ ...td, textAlign: 'right', color: 'var(--coral)' }}>{fmtBytes(r?.u ?? 0, true)}</td>
                        <td style={{ ...td, textAlign: 'right', color: 'var(--ok)' }}>{fmtBytes(r?.d ?? 0, true)}</td>
                        <td style={{ ...td, textAlign: 'right' }}>
                          <button className="icon-btn" title={t('conn.close')} onClick={() => closeOne(c.id)}>
                            <IconClose2 size={15} />
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
                <thead>
                  <tr style={{ color: 'var(--text-muted)', textAlign: 'left' }}>
                    <th style={th}>{t(GROUPS.find((g) => g.key === group)!.label)}</th>
                    <th style={{ ...th, textAlign: 'right' }}>{t('conn.colCount')}</th>
                    <th style={{ ...th, textAlign: 'right' }}>{t('conn.colUp')}</th>
                    <th style={{ ...th, textAlign: 'right' }}>{t('conn.colDown')}</th>
                    <th style={{ ...th, textAlign: 'right' }}>↑</th>
                    <th style={{ ...th, textAlign: 'right' }}>↓</th>
                  </tr>
                </thead>
                <tbody>
                  {aggregated.map((g) => (
                    <tr key={g.key} style={{ borderTop: '1px solid var(--line)' }}>
                      <td style={{ ...td, maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} className="mono" title={g.key}>
                        {g.key}
                      </td>
                      <td style={{ ...td, textAlign: 'right' }}>{g.count}</td>
                      <td style={{ ...td, textAlign: 'right', color: 'var(--coral)' }}>{fmtBytes(g.ru, true)}</td>
                      <td style={{ ...td, textAlign: 'right', color: 'var(--ok)' }}>{fmtBytes(g.rd, true)}</td>
                      <td style={{ ...td, textAlign: 'right' }} className="muted">{fmtBytes(g.up)}</td>
                      <td style={{ ...td, textAlign: 'right' }} className="muted">{fmtBytes(g.down)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  )
}

/** Small dual-area sparkline of aggregate connection throughput (P2-3). */
function ThroughputChart({ hist, totals }: { hist: Rate[]; totals: { up: number; down: number } }): JSX.Element {
  const t = useT()
  const w = 100
  const h = 34
  const max = Math.max(1, ...hist.map((p) => Math.max(p.u, p.d)))
  const area = (key: 'u' | 'd'): string => {
    const pts = hist.map((p, i) => {
      const x = (i / (hist.length - 1)) * w
      const y = h - (p[key] / max) * (h - 2) - 1
      return `${x.toFixed(2)},${y.toFixed(2)}`
    })
    return `M0,${h} L${pts.join(' L')} L${w},${h} Z`
  }
  const cur = hist[hist.length - 1] ?? { u: 0, d: 0 }
  return (
    <div className="card" style={{ padding: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8, fontSize: 12.5 }}>
        <span style={{ fontWeight: 600 }}>{t('conn.speedTitle')}</span>
        <div style={{ display: 'flex', gap: 16 }}>
          <span style={{ color: 'var(--coral)' }}>↑ {fmtBytes(cur.u, true)}</span>
          <span style={{ color: 'var(--ok)' }}>↓ {fmtBytes(cur.d, true)}</span>
          <span className="muted">Σ {fmtBytes(totals.up + totals.down)}</span>
        </div>
      </div>
      <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" style={{ width: '100%', height: 60 }}>
        <path d={area('d')} fill="var(--ok)" fillOpacity="0.28" />
        <path d={area('u')} fill="var(--coral)" fillOpacity="0.28" />
      </svg>
    </div>
  )
}

const th: React.CSSProperties = { padding: '12px 14px', fontWeight: 600 }
const td: React.CSSProperties = { padding: '10px 14px' }
