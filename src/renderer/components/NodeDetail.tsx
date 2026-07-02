import { useState } from 'react'
import { useApp } from '../store'
import { useT, type TKey } from '../i18n'
import { protoLabel, flagEmoji } from '../utils'
import { IconShield, IconGlobe, IconActivity, IconEdit, IconQr, IconTrash } from './icons'
import type { ProxyNode, RiskResult, UnlockResult, UnlockService } from '@shared/types'

/** Radar axes derived from the risk result (P2-1). */
function radarValues(r?: RiskResult): { key: TKey; v: number }[] {
  return [
    { key: 'detail.axisRisk', v: r ? r.score / 100 : 0 },
    { key: 'detail.axisHosting', v: r?.flags.hosting ? 1 : 0.05 },
    { key: 'detail.axisProxy', v: r?.flags.proxy ? 1 : 0.05 },
    { key: 'detail.axisVpn', v: r?.flags.vpn ? 1 : 0.05 },
    { key: 'detail.axisTor', v: r?.flags.tor ? 1 : 0.05 }
  ]
}

const UNLOCK_ICON: Record<UnlockResult['status'], string> = { yes: '✓', no: '✕', restricted: '!', unknown: '?' }
const UNLOCK_BADGE: Record<UnlockResult['status'], string> = { yes: 'low', no: 'high', restricted: 'medium', unknown: 'unknown' }
const SERVICES: UnlockService[] = ['netflix', 'youtube', 'chatgpt', 'disney']

export function NodeDetail({
  node,
  canDelete,
  onEdit,
  onExport,
  onChanged,
  onClose
}: {
  node: ProxyNode
  canDelete: boolean
  onEdit: (n: ProxyNode) => void
  onExport: (n: ProxyNode) => void
  onChanged: () => void | Promise<void>
  onClose: () => void
}): JSX.Element {
  const t = useT()
  const toast = useApp((s) => s.toast)
  const running = useApp((s) => s.status.running)
  const [risk, setRisk] = useState<RiskResult | undefined>(node.risk)
  const [assessing, setAssessing] = useState(false)
  const [detecting, setDetecting] = useState(false)

  const reassess = async (): Promise<void> => {
    setAssessing(true)
    const r = await window.maxmini.riskAssess(node.id)
    setAssessing(false)
    if (r.ok && r.data) {
      setRisk(r.data)
      await onChanged()
    } else toast('err', r.error ?? 'error')
  }

  const detect = async (): Promise<void> => {
    if (!running) return toast('err', t('detail.needConnect'))
    setDetecting(true)
    const r = await window.maxmini.riskDetail(node.id)
    setDetecting(false)
    if (r.ok && r.data) {
      setRisk(r.data)
      await onChanged()
    } else toast('err', r.error ?? t('detail.needConnect'))
  }

  const del = async (): Promise<void> => {
    await window.maxmini.nodeDelete(node.id)
    toast('ok', t('edit.deleted'))
    await onChanged()
    onClose()
  }

  const level = risk?.level ?? 'unknown'

  return (
    <div className="modal-mask" onClick={onClose}>
      <div className="modal" style={{ width: 560, maxHeight: '86vh', overflowY: 'auto' }} onClick={(e) => e.stopPropagation()}>
        {/* header */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
          <span style={{ fontSize: 24 }}>{flagEmoji(risk?.countryCode)}</span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 16, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {node.name}
            </div>
            <div className="muted mono" style={{ fontSize: 11.5, marginTop: 2 }}>
              {node.server}:{node.port}
            </div>
          </div>
          <span className="badge unknown">{protoLabel(node.type)}</span>
          <span className={`badge ${level}`}>{t('detail.score')} {level === 'unknown' ? '?' : risk?.score}</span>
        </div>

        {/* risk section */}
        <SecHead icon={<IconShield size={15} />} title={t('detail.secRisk')}>
          <button className="btn sm" onClick={reassess} disabled={assessing}>
            {assessing ? t('detail.assessing') : t('detail.reassess')}
          </button>
        </SecHead>
        {!risk || risk.level === 'unknown' ? (
          <div className="muted" style={{ fontSize: 12.5, padding: '4px 2px 14px' }}>{t('detail.notAssessed')}</div>
        ) : (
          <div style={{ display: 'flex', gap: 16, marginBottom: 14, alignItems: 'center' }}>
            <Radar values={radarValues(risk)} level={level} />
            <div style={{ flex: 1, display: 'grid', gap: 6, fontSize: 12.5 }}>
              <KV k={t('detail.geo')} v={[risk.country, risk.city].filter(Boolean).join(' · ') || '—'} />
              <KV k={t('detail.serverIp')} v={risk.ip} mono />
              <KV k={t('detail.asn')} v={risk.asn || '—'} />
              <KV k={t('detail.org')} v={risk.org || '—'} />
              <KV k={t('detail.provider')} v={risk.provider ?? 'ip-api'} />
              {typeof risk.fraudScore === 'number' && <KV k={t('detail.fraudScore')} v={String(risk.fraudScore)} />}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 2 }}>
                {risk.flags.hosting && <span className="badge medium">{t('proxies.riskHosting')}</span>}
                {risk.flags.proxy && <span className="badge high">{t('proxies.riskProxy')}</span>}
                {risk.flags.vpn && <span className="badge medium">{t('risk.flagVpn')}</span>}
                {risk.flags.tor && <span className="badge high">{t('risk.flagTor')}</span>}
                {risk.flags.mobile && <span className="badge low">{t('proxies.riskMobile')}</span>}
              </div>
            </div>
          </div>
        )}

        {/* landing + unlock section */}
        <SecHead icon={<IconGlobe size={15} />} title={t('detail.secLanding')}>
          <button className="btn sm" onClick={detect} disabled={detecting || !running}>
            {detecting ? t('detail.detecting') : t('detail.detect')}
          </button>
        </SecHead>
        {risk?.landing ? (
          <div style={{ marginBottom: 14 }}>
            <div className={`statusbar ${risk.landing.mismatch ? 'warn' : 'ok'}`} style={{ marginBottom: 10 }}>
              <IconActivity size={15} />
              <span className="sb-msg">{risk.landing.mismatch ? t('detail.landingMismatch') : t('detail.landingMatch')}</span>
            </div>
            <div style={{ display: 'flex', gap: 10, fontSize: 12.5 }}>
              <div className="card" style={{ flex: 1, padding: 10 }}>
                <div className="muted" style={{ fontSize: 11 }}>{t('detail.entry')}</div>
                <div style={{ marginTop: 3 }}>
                  {flagEmoji(risk.countryCode)} {risk.country ?? risk.countryCode ?? '—'}
                </div>
              </div>
              <div className="card" style={{ flex: 1, padding: 10 }}>
                <div className="muted" style={{ fontSize: 11 }}>{t('detail.exit')}</div>
                <div style={{ marginTop: 3 }}>
                  {flagEmoji(risk.landing.countryCode)} {risk.landing.country ?? risk.landing.countryCode ?? '—'}
                </div>
                <div className="muted mono" style={{ fontSize: 10.5, marginTop: 2 }}>{risk.landing.ip}</div>
              </div>
            </div>
          </div>
        ) : (
          <div className="muted" style={{ fontSize: 12.5, padding: '4px 2px 14px' }}>
            {running ? t('detail.landingNone') : t('detail.needConnect')}
          </div>
        )}

        <SecHead icon={<IconGlobe size={15} />} title={t('detail.secUnlock')} />
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 4 }}>
          {SERVICES.map((svc) => {
            const u = risk?.unlock?.find((x) => x.service === svc)
            const status = u?.status ?? 'unknown'
            return (
              <div key={svc} className="card" style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 12px' }}>
                <span style={{ flex: 1, fontSize: 12.5, fontWeight: 600 }}>{t(`unlock.${svc}` as TKey)}</span>
                {u?.region && <span className="muted mono" style={{ fontSize: 10.5 }}>{u.region}</span>}
                <span className={`badge ${UNLOCK_BADGE[status]}`}>
                  {UNLOCK_ICON[status]} {t(`unlock.${status}` as TKey)}
                </span>
              </div>
            )
          })}
        </div>

        {/* actions */}
        <div className="modal-actions">
          {canDelete && (
            <button className="btn ghost" style={{ marginRight: 'auto', color: 'var(--bad)' }} onClick={del}>
              <IconTrash size={15} /> {t('detail.delete')}
            </button>
          )}
          <button className="btn" onClick={() => onExport(node)}>
            <IconQr size={15} /> {t('detail.export')}
          </button>
          <button className="btn" onClick={() => onEdit(node)}>
            <IconEdit size={15} /> {t('detail.edit')}
          </button>
          <button className="btn primary" onClick={onClose}>
            {t('detail.close')}
          </button>
        </div>
      </div>
    </div>
  )
}

function SecHead({ icon, title, children }: { icon: React.ReactNode; title: string; children?: React.ReactNode }): JSX.Element {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '6px 0 10px' }}>
      <span style={{ color: 'var(--coral)', display: 'flex' }}>{icon}</span>
      <span style={{ fontSize: 13, fontWeight: 700, flex: 1 }}>{title}</span>
      {children}
    </div>
  )
}

function KV({ k, v, mono }: { k: string; v: string; mono?: boolean }): JSX.Element {
  return (
    <div style={{ display: 'flex', gap: 8 }}>
      <span className="muted" style={{ width: 76, flex: 'none' }}>{k}</span>
      <span className={mono ? 'mono' : ''} style={{ flex: 1, minWidth: 0, wordBreak: 'break-all' }}>{v}</span>
    </div>
  )
}

/** Compact SVG risk radar (P2-1). */
function Radar({ values, level }: { values: { key: TKey; v: number }[]; level: RiskResult['level'] }): JSX.Element {
  const t = useT()
  const size = 132
  const c = size / 2
  const r = c - 22
  const n = values.length
  const stroke = level === 'high' ? 'var(--bad)' : level === 'medium' ? 'var(--warn)' : 'var(--ok)'
  const angle = (i: number): number => -Math.PI / 2 + (i * 2 * Math.PI) / n
  const pt = (i: number, radius: number): [number, number] => [c + radius * Math.cos(angle(i)), c + radius * Math.sin(angle(i))]

  const grid = [0.25, 0.5, 0.75, 1].map((g) =>
    values.map((_, i) => pt(i, r * g).join(',')).join(' ')
  )
  const dataPts = values.map((val, i) => pt(i, r * Math.max(0.04, Math.min(1, val.v))).join(',')).join(' ')

  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ flex: 'none' }}>
      {grid.map((g, i) => (
        <polygon key={i} points={g} fill="none" stroke="var(--line-strong)" strokeWidth="0.6" />
      ))}
      {values.map((_, i) => {
        const [x, y] = pt(i, r)
        return <line key={i} x1={c} y1={c} x2={x} y2={y} stroke="var(--line-strong)" strokeWidth="0.6" />
      })}
      <polygon points={dataPts} fill={stroke} fillOpacity="0.22" stroke={stroke} strokeWidth="1.4" />
      {values.map((val, i) => {
        const [x, y] = pt(i, r + 11)
        return (
          <text
            key={i}
            x={x}
            y={y}
            fill="var(--text-muted)"
            fontSize="8"
            textAnchor="middle"
            dominantBaseline="middle"
          >
            {t(val.key)}
          </text>
        )
      })}
    </svg>
  )
}
