import { useEffect, useState } from 'react'
import { useApp } from '../store'
import { useT, type TKey } from '../i18n'
import { IconPlus, IconTrash, IconGrip, IconRoute, IconLayers } from '../components/icons'
import type { CustomRule, CustomRuleType, CustomRuleOutbound } from '@shared/types'

const TYPES: CustomRuleType[] = [
  'domain',
  'domain-suffix',
  'domain-keyword',
  'ip-cidr',
  'geosite',
  'geoip',
  'process'
]
const OUTBOUNDS: CustomRuleOutbound[] = ['PROXY', 'DIRECT', 'BLOCK']

const TYPE_LABEL: Record<CustomRuleType, TKey> = {
  domain: 'rules.typeDomain',
  'domain-suffix': 'rules.typeDomainSuffix',
  'domain-keyword': 'rules.typeDomainKeyword',
  'ip-cidr': 'rules.typeIpCidr',
  geosite: 'rules.typeGeosite',
  geoip: 'rules.typeGeoip',
  process: 'rules.typeProcess'
}

/** Common one-click templates. Titles are proper nouns, left untranslated. */
type Template = { title: string; rules: Omit<CustomRule, 'id' | 'enabled'>[] }
const TEMPLATES: Template[] = [
  {
    title: 'OpenAI / ChatGPT',
    rules: [
      { type: 'domain-suffix', value: 'openai.com', outbound: 'PROXY' },
      { type: 'domain-suffix', value: 'chatgpt.com', outbound: 'PROXY' },
      { type: 'domain-keyword', value: 'openai', outbound: 'PROXY' }
    ]
  },
  { title: 'Google', rules: [{ type: 'geosite', value: 'google', outbound: 'PROXY' }] },
  { title: 'YouTube', rules: [{ type: 'geosite', value: 'youtube', outbound: 'PROXY' }] },
  { title: 'Netflix', rules: [{ type: 'geosite', value: 'netflix', outbound: 'PROXY' }] },
  {
    title: 'Telegram',
    rules: [
      { type: 'geosite', value: 'telegram', outbound: 'PROXY' },
      { type: 'geoip', value: 'telegram', outbound: 'PROXY' }
    ]
  },
  { title: 'GitHub', rules: [{ type: 'geosite', value: 'github', outbound: 'PROXY' }] },
  { title: 'category-ads', rules: [{ type: 'geosite', value: 'category-ads-all', outbound: 'BLOCK' }] },
  { title: 'LAN', rules: [{ type: 'ip-cidr', value: '192.168.0.0/16', outbound: 'DIRECT' }] }
]

const newId = (): string =>
  typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `r${Date.now()}${Math.floor(Math.random() * 1e6)}`

export function Rules(): JSX.Element {
  const running = useApp((s) => s.status.running)
  const toast = useApp((s) => s.toast)
  const t = useT()
  const [rules, setRules] = useState<CustomRule[]>([])
  const [showTpl, setShowTpl] = useState(false)
  const [dragIdx, setDragIdx] = useState<number | null>(null)
  const [overIdx, setOverIdx] = useState<number | null>(null)

  useEffect(() => {
    window.maxmini.customRulesGet().then(setRules)
  }, [])

  // Local-only update (typing) vs. persisted update (discrete actions). Persist
  // hot-reloads the core, so we only do it on blur / toggles / reorder.
  const persist = async (next: CustomRule[]): Promise<void> => {
    setRules(next)
    const r = await window.maxmini.customRulesSet(next)
    if (!r.ok) toast('err', r.error ?? t('rules.saveFail'))
  }

  const add = (): void =>
    void persist([...rules, { id: newId(), type: 'domain-suffix', value: '', outbound: 'PROXY', enabled: true }])

  const patch = (id: string, p: Partial<CustomRule>): CustomRule[] =>
    rules.map((r) => (r.id === id ? { ...r, ...p } : r))

  const remove = (id: string): void => void persist(rules.filter((r) => r.id !== id))

  const move = (from: number, to: number): void => {
    if (from === to) return
    const next = [...rules]
    const [x] = next.splice(from, 1)
    next.splice(to, 0, x)
    void persist(next)
  }

  const importTemplate = (tpl: Template): void => {
    const key = (r: { type: string; value: string; outbound: string }): string => `${r.type}|${r.value}|${r.outbound}`
    const have = new Set(rules.map(key))
    const fresh = tpl.rules
      .filter((r) => !have.has(key(r)))
      .map((r) => ({ ...r, id: newId(), enabled: true }))
    if (!fresh.length) {
      toast('ok', t('rules.tplExists'))
      return
    }
    void persist([...rules, ...fresh])
    toast('ok', t('rules.tplImported', { name: tpl.title }))
    setShowTpl(false)
  }

  const enabled = rules.filter((r) => r.enabled !== false).length

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>{t('rules.title')}</h1>
          <div className="desc">
            {rules.length ? t('rules.count', { count: rules.length, enabled }) : t('rules.subtitle')}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <button className="btn" onClick={() => setShowTpl(true)}>
            <IconLayers size={16} /> {t('rules.templates')}
          </button>
          <button className="btn primary" onClick={add}>
            <IconPlus size={16} /> {t('rules.add')}
          </button>
        </div>
      </div>

      {running && (
        <div className="statusbar ok">
          <IconRoute size={16} />
          <span className="sb-msg">{t('rules.reconnectHint')}</span>
        </div>
      )}

      {!rules.length ? (
        <div className="empty">
          <IconRoute size={40} />
          <div>{t('rules.empty')}</div>
        </div>
      ) : (
        <>
          <div className="muted" style={{ fontSize: 12, marginBottom: 10 }}>
            {t('rules.dragHint')}
          </div>
          <div style={{ display: 'grid', gap: 8 }}>
            {rules.map((r, i) => (
              <div
                key={r.id}
                className={`list-row ${dragIdx === i ? 'dragging' : ''} ${overIdx === i ? 'drag-over' : ''} ${
                  r.enabled === false ? 'disabled' : ''
                }`}
                draggable
                onDragStart={() => setDragIdx(i)}
                onDragOver={(e) => {
                  e.preventDefault()
                  setOverIdx(i)
                }}
                onDrop={() => {
                  if (dragIdx !== null) move(dragIdx, i)
                  setDragIdx(null)
                  setOverIdx(null)
                }}
                onDragEnd={() => {
                  setDragIdx(null)
                  setOverIdx(null)
                }}
              >
                <span className="drag-handle">
                  <IconGrip size={16} />
                </span>
                <select
                  className="field"
                  style={{ width: 130, flex: 'none' }}
                  value={r.type}
                  onChange={(e) => persist(patch(r.id, { type: e.target.value as CustomRuleType }))}
                >
                  {TYPES.map((tp) => (
                    <option key={tp} value={tp}>
                      {t(TYPE_LABEL[tp])}
                    </option>
                  ))}
                </select>
                <input
                  className="field mono"
                  style={{ flex: 1, minWidth: 0 }}
                  placeholder={t('rules.valuePlaceholder')}
                  value={r.value}
                  onChange={(e) => setRules(patch(r.id, { value: e.target.value }))}
                  onBlur={() => persist(rules)}
                />
                <div className="segment" style={{ flex: 'none' }}>
                  {OUTBOUNDS.map((o) => (
                    <button
                      key={o}
                      className={r.outbound === o ? 'active' : ''}
                      onClick={() => persist(patch(r.id, { outbound: o }))}
                    >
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
        </>
      )}

      {showTpl && (
        <div className="modal-mask" onClick={() => setShowTpl(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>{t('rules.templates')}</h3>
            <div style={{ display: 'grid', gap: 8 }}>
              {TEMPLATES.map((tpl) => (
                <div
                  key={tpl.title}
                  className="list-row"
                  style={{ cursor: 'pointer' }}
                  onClick={() => importTemplate(tpl)}
                >
                  <IconLayers size={16} style={{ color: 'var(--coral)', flex: 'none' }} />
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 13.5, fontWeight: 600 }}>{tpl.title}</div>
                    <div className="muted mono" style={{ fontSize: 11.5, marginTop: 2 }}>
                      {tpl.rules.map((r) => `${r.value}`).join(', ')}
                    </div>
                  </div>
                  <span className={`badge out-badge ${tpl.rules[0].outbound}`}>{tpl.rules[0].outbound}</span>
                  <IconPlus size={16} style={{ color: 'var(--text-muted)' }} />
                </div>
              ))}
            </div>
            <div className="modal-actions">
              <button className="btn ghost" onClick={() => setShowTpl(false)}>
                {t('common.cancel')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
