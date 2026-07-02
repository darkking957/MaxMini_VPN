import { useEffect, useMemo, useState } from 'react'
import { useApp } from '../store'
import { useT } from '../i18n'
import { IconPlus, IconTrash, IconApp, IconSearch, IconRoute } from './icons'
import type { AppRule, CustomRuleOutbound, ProcessInfo } from '@shared/types'

const OUTBOUNDS: CustomRuleOutbound[] = ['PROXY', 'DIRECT', 'BLOCK']

const newId = (): string =>
  typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `a${Date.now()}${Math.floor(Math.random() * 1e6)}`

/** Per-application routing rules with a running-process picker (P2-2). */
export function AppRules(): JSX.Element {
  const running = useApp((s) => s.status.running)
  const toast = useApp((s) => s.toast)
  const t = useT()
  const [rules, setRules] = useState<AppRule[]>([])
  const [pickerFor, setPickerFor] = useState<string | null>(null)

  useEffect(() => {
    window.maxmini.appRulesGet().then(setRules)
  }, [])

  const persist = async (next: AppRule[]): Promise<void> => {
    setRules(next)
    const r = await window.maxmini.appRulesSet(next)
    if (!r.ok) toast('err', r.error ?? t('rules.saveFail'))
  }

  const patch = (id: string, p: Partial<AppRule>): AppRule[] => rules.map((r) => (r.id === id ? { ...r, ...p } : r))
  const add = (): void =>
    void persist([...rules, { id: newId(), match: 'name', value: '', outbound: 'PROXY', enabled: true }])
  const remove = (id: string): void => void persist(rules.filter((r) => r.id !== id))

  const enabled = rules.filter((r) => r.enabled !== false).length

  return (
    <div style={{ marginBottom: 20 }}>
      <div style={{ display: 'flex', alignItems: 'center', marginBottom: 10 }}>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--coral)', letterSpacing: 0.5 }}>{t('apprules.title')}</div>
          <div className="muted" style={{ fontSize: 12, marginTop: 3 }}>
            {rules.length ? t('apprules.count', { count: rules.length, enabled }) : t('apprules.subtitle')}
          </div>
        </div>
        <button className="btn sm" onClick={add}>
          <IconPlus size={15} /> {t('apprules.add')}
        </button>
      </div>

      {running && rules.length > 0 && (
        <div className="statusbar ok" style={{ marginBottom: 12 }}>
          <IconRoute size={16} />
          <span className="sb-msg">{t('apprules.reconnectHint')}</span>
        </div>
      )}

      {!rules.length ? (
        <div className="card" style={{ display: 'flex', alignItems: 'center', gap: 12, color: 'var(--text-muted)' }}>
          <IconApp size={20} />
          <span style={{ fontSize: 12.5 }}>{t('apprules.empty')}</span>
        </div>
      ) : (
        <div style={{ display: 'grid', gap: 8 }}>
          {rules.map((r) => (
            <div key={r.id} className={`list-row ${r.enabled === false ? 'disabled' : ''}`}>
              <div className="segment" style={{ flex: 'none' }}>
                {(['name', 'path'] as const).map((m) => (
                  <button key={m} className={r.match === m ? 'active' : ''} onClick={() => persist(patch(r.id, { match: m }))}>
                    {m === 'name' ? t('apprules.matchName') : t('apprules.matchPath')}
                  </button>
                ))}
              </div>
              <input
                className="field mono"
                style={{ flex: 1, minWidth: 0 }}
                placeholder={t('apprules.valuePlaceholder')}
                value={r.value}
                onChange={(e) => setRules(patch(r.id, { value: e.target.value }))}
                onBlur={() => persist(rules)}
              />
              <button className="btn sm ghost" style={{ flex: 'none' }} onClick={() => setPickerFor(r.id)}>
                <IconSearch size={14} /> {t('apprules.pick')}
              </button>
              <div className="segment" style={{ flex: 'none' }}>
                {OUTBOUNDS.map((o) => (
                  <button key={o} className={r.outbound === o ? 'active' : ''} onClick={() => persist(patch(r.id, { outbound: o }))}>
                    {o}
                  </button>
                ))}
              </div>
              <div
                className={`switch ${r.enabled !== false ? 'on' : ''}`}
                title={t('rules.enabled')}
                onClick={() => persist(patch(r.id, { enabled: r.enabled === false }))}
              />
              <button className="icon-btn" onClick={() => remove(r.id)} title={t('common.delete')}>
                <IconTrash size={16} />
              </button>
            </div>
          ))}
        </div>
      )}

      {pickerFor && (
        <ProcessPicker
          onClose={() => setPickerFor(null)}
          onPick={(p) => {
            const rule = rules.find((r) => r.id === pickerFor)
            const usePath = rule?.match === 'path' && !!p.path
            void persist(patch(pickerFor, { value: usePath ? p.path! : p.name, match: usePath ? 'path' : 'name' }))
            setPickerFor(null)
          }}
        />
      )}
    </div>
  )
}

/** Modal listing running processes for selection (P2-2). */
function ProcessPicker({ onClose, onPick }: { onClose: () => void; onPick: (p: ProcessInfo) => void }): JSX.Element {
  const t = useT()
  const [procs, setProcs] = useState<ProcessInfo[] | null>(null)
  const [q, setQ] = useState('')

  useEffect(() => {
    window.maxmini.processList().then(setProcs)
  }, [])

  const filtered = useMemo(() => {
    if (!procs) return []
    const s = q.trim().toLowerCase()
    return (s ? procs.filter((p) => p.name.toLowerCase().includes(s) || p.path?.toLowerCase().includes(s)) : procs).slice(0, 400)
  }, [procs, q])

  return (
    <div className="modal-mask" onClick={onClose}>
      <div className="modal" style={{ width: 480, maxHeight: '80vh', display: 'flex', flexDirection: 'column' }} onClick={(e) => e.stopPropagation()}>
        <h3>{t('apprules.pickerTitle')}</h3>
        <input className="field" placeholder={t('apprules.pickerSearch')} value={q} onChange={(e) => setQ(e.target.value)} style={{ marginBottom: 12 }} />
        <div style={{ flex: 1, overflowY: 'auto', display: 'grid', gap: 6 }}>
          {procs === null ? (
            <div className="muted" style={{ padding: 20, textAlign: 'center' }}>{t('apprules.pickerLoading')}</div>
          ) : !filtered.length ? (
            <div className="muted" style={{ padding: 20, textAlign: 'center' }}>{t('apprules.pickerEmpty')}</div>
          ) : (
            filtered.map((p, i) => (
              <div key={`${p.name}:${p.pid ?? i}`} className="list-row" style={{ cursor: 'pointer' }} onClick={() => onPick(p)}>
                <IconApp size={16} style={{ color: 'var(--coral)', flex: 'none' }} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 600 }}>{p.name}</div>
                  {p.path && (
                    <div className="muted mono" style={{ fontSize: 10.5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {p.path}
                    </div>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
        <div className="modal-actions">
          <button className="btn ghost" onClick={onClose}>
            {t('common.cancel')}
          </button>
        </div>
      </div>
    </div>
  )
}
