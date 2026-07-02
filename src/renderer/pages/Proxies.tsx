import { useEffect, useMemo, useState } from 'react'
import { useApp } from '../store'
import { useT } from '../i18n'
import { IconBolt, IconShield, IconRefresh, IconStar, IconChevron, IconPlus, IconInfo } from '../components/icons'
import { latClass, latText, protoLabel, flagEmoji } from '../utils'
import { NodeDetail } from '../components/NodeDetail'
import { NodeEditor } from '../components/NodeEditor'
import { NodeExport } from '../components/NodeExport'
import { blankForm, formFromNode } from '../nodeForm'
import { MANUAL_PROFILE_ID } from '@shared/constants'
import type { NodeFormInput, ProxyNode } from '@shared/types'

type SortKey = 'default' | 'latency' | 'region' | 'name'

export function Proxies(): JSX.Element {
  const storeNodes = useApp((s) => s.nodes)
  const activeProfileId = useApp((s) => s.activeProfileId)
  const status = useApp((s) => s.status)
  const toast = useApp((s) => s.toast)
  const refreshProfiles = useApp((s) => s.refreshProfiles)
  const refreshNodes = useApp((s) => s.refreshNodes)
  const t = useT()

  const [allNodes, setAllNodes] = useState<ProxyNode[]>([])
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<SortKey>('default')
  const [onlyAvailable, setOnlyAvailable] = useState(false)
  const [onlyLowRisk, setOnlyLowRisk] = useState(false)
  const [onlyFav, setOnlyFav] = useState(false)
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})
  const [testing, setTesting] = useState(false)
  const [assessing, setAssessing] = useState(false)
  // P2-1/P2-4/P2-5 modals
  const [detailNode, setDetailNode] = useState<ProxyNode | null>(null)
  const [editForm, setEditForm] = useState<NodeFormInput | null>(null)
  const [exportNode, setExportNode] = useState<ProxyNode | null>(null)

  const load = (): Promise<void> => window.maxmini.nodesListAll().then(setAllNodes)

  const afterNodeChange = async (): Promise<void> => {
    await refreshProfiles()
    await refreshNodes()
    await load()
  }

  // Reload the full cross-subscription list on mount + whenever the active
  // profile changes (e.g. after a background auto-update or a switch).
  useEffect(() => {
    load()
  }, [activeProfileId])

  // Overlay live latency/risk from the active-profile store nodes so testing /
  // risk updates show immediately without a full refetch.
  const merged = useMemo(() => {
    const live = new Map(storeNodes.map((n) => [n.id, n]))
    return allNodes.map((n) => {
      const l = live.get(n.id)
      return l && l.profileId === n.profileId ? { ...n, latency: l.latency ?? n.latency, risk: l.risk ?? n.risk } : n
    })
  }, [allNodes, storeNodes])

  const select = async (n: ProxyNode): Promise<void> => {
    if (n.profileId !== activeProfileId) {
      await window.maxmini.profileSelect(n.profileId)
      await refreshProfiles()
      await refreshNodes()
      await load()
    }
    const r = await window.maxmini.nodeSelect(n.name)
    if (r.ok) toast('ok', t('proxies.switchedTo', { name: n.name }))
    else toast('err', r.error ?? t('proxies.switchFail'))
  }

  const toggleFav = async (n: ProxyNode, e: React.MouseEvent): Promise<void> => {
    e.stopPropagation()
    const next = !n.favorite
    await window.maxmini.nodeFavorite(n.id, next)
    setAllNodes((prev) => prev.map((x) => (x.id === n.id ? { ...x, favorite: next } : x)))
    toast('ok', next ? t('proxies.favorited') : t('proxies.unfavorited'))
  }

  const testAll = async (): Promise<void> => {
    if (!status.running) return toast('err', t('proxies.testFirst'))
    setTesting(true)
    const r = await window.maxmini.nodeTestAll()
    setTesting(false)
    if (!r.ok) toast('err', r.error ?? t('proxies.testFail'))
    await load()
  }

  const assessAll = async (): Promise<void> => {
    setAssessing(true)
    toast('ok', t('proxies.assessing'))
    await window.maxmini.riskAssessAll()
    setAssessing(false)
    toast('ok', t('proxies.assessDone'))
    await load()
  }

  // ---- filter + group + sort --------------------------------------------
  const groups = useMemo(() => {
    const q = query.trim().toLowerCase()
    const filtered = merged.filter((n) => {
      if (q && !n.name.toLowerCase().includes(q)) return false
      if (onlyAvailable && !(n.latency !== undefined && n.latency >= 0)) return false
      if (onlyLowRisk && n.risk && n.risk.level !== 'low') return false
      if (onlyFav && !n.favorite) return false
      return true
    })

    const byGroup = new Map<string, ProxyNode[]>()
    for (const n of filtered) {
      const g = n.group ?? t('proxies.regionUnknown')
      const arr = byGroup.get(g) ?? []
      arr.push(n)
      byGroup.set(g, arr)
    }

    const rank = (n: ProxyNode): number =>
      n.latency === undefined ? 2e9 : n.latency < 0 ? 1e9 : n.latency
    const region = (n: ProxyNode): string => n.risk?.countryCode ?? n.risk?.country ?? '￿'
    const cmp = (a: ProxyNode, b: ProxyNode): number => {
      if (!!a.favorite !== !!b.favorite) return a.favorite ? -1 : 1 // favorites pinned
      if (sort === 'latency') return rank(a) - rank(b)
      if (sort === 'region') return region(a).localeCompare(region(b))
      if (sort === 'name') return a.name.localeCompare(b.name)
      return 0
    }

    const activeName = merged.find((n) => n.profileId === activeProfileId)?.group
    return [...byGroup.entries()]
      .map(([name, nodes]) => ({ name, nodes: [...nodes].sort(cmp) }))
      .sort((a, b) => {
        if (a.name === activeName) return -1
        if (b.name === activeName) return 1
        return a.name.localeCompare(b.name)
      })
  }, [merged, query, sort, onlyAvailable, onlyLowRisk, onlyFav, activeProfileId, t])

  const total = merged.length
  const selectedNode = status.running ? merged.find((n) => n.name === status.selected) : undefined

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>{t('proxies.title')}</h1>
          <div className="desc">
            {t('proxies.summary', {
              count: total,
              state: status.running ? t('proxies.current', { name: status.selected ?? 'AUTO' }) : t('proxies.notConnected')
            })}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <button className="btn" onClick={() => setEditForm(blankForm())}>
            <IconPlus size={16} /> {t('proxies.newNode')}
          </button>
          <button className="btn" onClick={assessAll} disabled={assessing || !total}>
            <IconShield size={16} className={assessing ? 'spin' : ''} /> {t('proxies.risk')}
          </button>
          <button className="btn primary" onClick={testAll} disabled={testing || !total}>
            <IconBolt size={16} className={testing ? 'spin' : ''} /> {t('proxies.testAll')}
          </button>
        </div>
      </div>

      {selectedNode && (
        <div className="current-node">
          <span className="cn-flag">{flagEmoji(selectedNode.risk?.countryCode)}</span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="cn-name">{selectedNode.name}</div>
            <div className="cn-sub mono selectable">
              {selectedNode.server}:{selectedNode.port}
              {selectedNode.risk?.org ? ` · ${selectedNode.risk.org}` : ''}
            </div>
          </div>
          <span className={`lat ${latClass(selectedNode.latency)}`}>
            {latText(selectedNode.latency, t('proxies.timeout'))}
          </span>
          {selectedNode.risk && (
            <span className={`badge ${selectedNode.risk.level}`}>
              {t('proxies.riskBadge', {
                score: selectedNode.risk.level === 'unknown' ? '?' : selectedNode.risk.score
              })}
            </span>
          )}
        </div>
      )}

      <input
        className="field"
        placeholder={t('proxies.search')}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        style={{ marginBottom: 12 }}
      />

      {/* sort + filter controls */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', marginBottom: 14 }}>
        <div className="segment">
          {(['default', 'latency', 'region', 'name'] as SortKey[]).map((k) => (
            <button key={k} className={sort === k ? 'active' : ''} onClick={() => setSort(k)}>
              {t(`proxies.sort${k[0].toUpperCase()}${k.slice(1)}` as never)}
            </button>
          ))}
        </div>
        <div className="chips">
          <button className={`chip ${onlyAvailable ? 'active' : ''}`} onClick={() => setOnlyAvailable((v) => !v)}>
            {t('proxies.onlyAvailable')}
          </button>
          <button className={`chip ${onlyLowRisk ? 'active' : ''}`} onClick={() => setOnlyLowRisk((v) => !v)}>
            {t('proxies.onlyLowRisk')}
          </button>
          <button className={`chip ${onlyFav ? 'active' : ''}`} onClick={() => setOnlyFav((v) => !v)}>
            {t('proxies.onlyFavorite')}
          </button>
        </div>
      </div>

      {!total ? (
        <div className="empty">
          <IconRefresh size={40} />
          <div>{t('proxies.empty')}</div>
        </div>
      ) : !groups.length ? (
        <div className="empty">
          <IconRefresh size={40} />
          <div>{t('proxies.noMatch')}</div>
        </div>
      ) : (
        <div style={{ display: 'grid', gap: 10 }}>
          {groups.map((g) => {
            const open = !collapsed[g.name]
            return (
              <div key={g.name}>
                <div className="group-head" onClick={() => setCollapsed((c) => ({ ...c, [g.name]: open }))}>
                  <IconChevron size={16} className={`chev ${open ? 'open' : ''}`} />
                  <span style={{ fontWeight: 700, fontSize: 13.5 }}>{g.name}</span>
                  <span className="badge unknown">{t('proxies.groupCount', { count: g.nodes.length })}</span>
                </div>
                {open && (
                  <div className="node-grid">
                    {g.nodes.map((n) => (
                      <NodeCard
                        key={`${n.profileId}:${n.id}`}
                        node={n}
                        active={n.name === status.selected}
                        onSelect={select}
                        onFav={toggleFav}
                        onDetail={setDetailNode}
                      />
                    ))}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      {detailNode && (
        <NodeDetail
          node={detailNode}
          canDelete={detailNode.profileId === MANUAL_PROFILE_ID}
          onEdit={(n) => {
            setDetailNode(null)
            setEditForm(formFromNode(n))
          }}
          onExport={(n) => {
            setDetailNode(null)
            setExportNode(n)
          }}
          onChanged={afterNodeChange}
          onClose={() => setDetailNode(null)}
        />
      )}
      {editForm && (
        <NodeEditor
          initial={editForm}
          canDelete={!!editForm.id}
          onClose={() => setEditForm(null)}
          onSaved={afterNodeChange}
        />
      )}
      {exportNode && <NodeExport node={exportNode} onClose={() => setExportNode(null)} />}
    </div>
  )
}

/** Compact node card (Clash-Party-style grid cell): click to switch. */
function NodeCard({
  node: n,
  active,
  onSelect,
  onFav,
  onDetail
}: {
  node: ProxyNode
  active: boolean
  onSelect: (n: ProxyNode) => void
  onFav: (n: ProxyNode, e: React.MouseEvent) => void
  onDetail: (n: ProxyNode) => void
}): JSX.Element {
  const t = useT()
  const level = n.risk?.level ?? 'unknown'
  return (
    <div
      className={`node-card ${active ? 'active' : ''}`}
      onClick={() => onSelect(n)}
      title={`${n.name}\n${n.server}:${n.port}`}
    >
      <span className="nc-flag">{flagEmoji(n.risk?.countryCode)}</span>
      <div className="nc-body">
        <div className="nc-name">{n.name}</div>
        <div className="nc-meta">
          <span className="badge unknown" style={{ padding: '1px 6px', fontSize: 10 }}>
            {protoLabel(n.type)}
          </span>
          {n.risk && <span className={`risk-dot ${level}`} title={riskTip(n, t)} />}
          <span className="nc-addr mono">{n.server}</span>
        </div>
      </div>
      <div className="nc-side">
        <span className={`lat ${latClass(n.latency)}`}>{latText(n.latency, t('proxies.timeout'))}</span>
        <div style={{ display: 'flex', gap: 2 }}>
          <button
            className={`icon-btn nc-fav ${n.favorite ? 'active' : ''}`}
            style={{ width: 24, height: 24 }}
            title={n.favorite ? t('proxies.unfavorited') : t('proxies.favorited')}
            onClick={(e) => onFav(n, e)}
          >
            <IconStar size={13} style={n.favorite ? { fill: 'var(--coral)' } : undefined} />
          </button>
          <button
            className="icon-btn nc-fav"
            style={{ width: 24, height: 24 }}
            title={t('proxies.detail')}
            onClick={(e) => {
              e.stopPropagation()
              onDetail(n)
            }}
          >
            <IconInfo size={13} />
          </button>
        </div>
      </div>
    </div>
  )
}

function riskTip(n: ProxyNode, t: ReturnType<typeof useT>): string {
  if (!n.risk) return ''
  const f = n.risk.flags
  const parts = [
    n.risk.country && `${n.risk.country}`,
    f.hosting && t('proxies.riskHosting'),
    f.proxy && t('proxies.riskProxy'),
    f.mobile && t('proxies.riskMobile')
  ].filter(Boolean)
  return parts.join(' · ') || t('proxies.riskNone')
}
