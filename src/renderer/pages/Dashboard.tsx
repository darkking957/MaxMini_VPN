import { useLayoutEffect, useRef, useState } from 'react'
import { useApp } from '../store'
import { useT, type TKey } from '../i18n'
import { TrafficChart } from '../components/TrafficChart'
import { IconPower, IconShield, IconBolt, IconGlobe, IconRefresh } from '../components/icons'
import { fmtBytes, protoLabel } from '../utils'
import type { ProxyMode } from '@shared/types'

const MODES: { key: ProxyMode; labelKey: TKey }[] = [
  { key: 'rule', labelKey: 'mode.rule' },
  { key: 'global', labelKey: 'mode.global' },
  { key: 'direct', labelKey: 'mode.direct' }
]

export function Dashboard(): JSX.Element {
  const { status, settings, nodes, traffic, busy } = useApp()
  const toast = useApp((s) => s.toast)
  const setBusy = useApp((s) => s.setBusy)
  const setPage = useApp((s) => s.setPage)
  const refreshSettings = useApp((s) => s.refreshSettings)
  const t = useT()

  // Slide the mode-selector highlight to the active button (P4-1). Re-measured
  // when the mode or the language changes (labels — and thus widths — differ).
  const segRef = useRef<HTMLDivElement>(null)
  const [thumb, setThumb] = useState<{ left: number; width: number } | null>(null)
  const activeMode = settings?.mode
  const lang = settings?.language
  useLayoutEffect(() => {
    const el = segRef.current?.querySelector<HTMLButtonElement>('button.active')
    if (el) setThumb({ left: el.offsetLeft, width: el.offsetWidth })
  }, [activeMode, lang])

  const selectedNode = nodes.find((n) => n.name === status.selected)

  const toggleConnect = async (): Promise<void> => {
    setBusy(true)
    try {
      const r = status.running ? await window.maxmini.coreStop() : await window.maxmini.coreStart()
      if (!r.ok) toast('err', r.error ?? t('dash.opFail'))
      else toast('ok', status.running ? t('dash.disconnectedToast') : t('dash.connectedToast'))
    } finally {
      setBusy(false)
    }
  }

  const setMode = async (mode: ProxyMode): Promise<void> => {
    await window.maxmini.modeSet(mode)
    await refreshSettings()
  }

  const toggleSetting = async (key: 'systemProxy' | 'tunEnabled'): Promise<void> => {
    if (!settings) return
    const next = await window.maxmini.settingsSet({ [key]: !settings[key] })
    useApp.setState({ settings: next })
    if (key === 'tunEnabled' && next.tunEnabled) {
      const needAdmin = window.maxmini.platform === 'win32' && !status.elevated
      toast('ok', needAdmin ? t('dash.tunOnAdmin') : t('dash.tunOn'))
    }
  }

  const restartAdmin = async (): Promise<void> => {
    const r = await window.maxmini.coreElevate()
    if (!r.ok) toast('err', r.error ?? t('dash.elevateFail'))
    // on success the app relaunches elevated and this process exits
  }

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>{t('dash.title')}</h1>
          <div className="desc">{t('dash.subtitle')}</div>
        </div>
        <div className="segment" ref={segRef}>
          {thumb && (
            <span
              className="seg-thumb"
              style={{ transform: `translateX(${thumb.left}px)`, width: thumb.width }}
            />
          )}
          {MODES.map((m) => (
            <button
              key={m.key}
              className={settings?.mode === m.key ? 'active' : ''}
              onClick={() => setMode(m.key)}
            >
              {t(m.labelKey)}
            </button>
          ))}
        </div>
      </div>

      {/* status banners */}
      {status.reconnecting && (
        <div className="statusbar reconnecting">
          <IconRefresh size={16} className="spin" />
          <span className="sb-msg">{t('dash.reconnecting', { n: status.retry ?? 1 })}</span>
        </div>
      )}
      {status.needsElevation && (
        <div className="statusbar warn">
          <IconShield size={16} />
          <span className="sb-msg">{t('dash.needElevation')}</span>
          <button className="btn sm primary" onClick={restartAdmin}>
            {t('dash.restartAdmin')}
          </button>
        </div>
      )}

      {/* hero — the connect focal point (coral is the one live accent here) */}
      <div className="card">
        <div className="dash-hero">
          <button
            onClick={toggleConnect}
            disabled={busy}
            className={`power-btn${status.running ? ' on' : ''}${busy ? ' busy' : ''}`}
          >
            <IconPower size={44} />
          </button>
          <div>
            <div className="dash-title">
              {status.running ? t('dash.connected') : busy ? t('dash.processing') : t('dash.disconnected')}
            </div>
            <div className="dash-sub" style={{ marginTop: 8 }}>
              {selectedNode ? (
                <button className="dash-node" onClick={() => setPage('proxies')}>
                  <IconGlobe size={14} />
                  <b>{selectedNode.name}</b>
                  <span className="badge low">{protoLabel(selectedNode.type)}</span>
                </button>
              ) : status.running ? (
                <span>{t('dash.autoSelect')}</span>
              ) : (
                <span>{t('dash.clickToConnect')}</span>
              )}
            </div>
          </div>
          <div className="dash-rates">
            <div className="dash-rate">
              <span className="v mono" style={{ color: 'var(--coral)' }}>
                ↑ {fmtBytes(traffic?.up ?? 0, true)}
              </span>
              <span className="k">{t('sidebar.upload')}</span>
            </div>
            <div className="dash-rate">
              <span className="v mono" style={{ color: 'var(--ok)' }}>
                ↓ {fmtBytes(traffic?.down ?? 0, true)}
              </span>
              <span className="k">{t('sidebar.download')}</span>
            </div>
          </div>
          {!status.binaryPresent && <div className="badge high">{t('dash.coreMissing')}</div>}
        </div>
      </div>

      {/* toggles */}
      <div className="dash-toggles">
        <ToggleCard
          icon={<IconShield size={20} />}
          title={t('dash.sysProxyTitle')}
          desc={t('dash.sysProxyDesc')}
          on={!!settings?.systemProxy}
          onToggle={() => toggleSetting('systemProxy')}
        />
        <ToggleCard
          icon={<IconBolt size={20} />}
          title={t('dash.tunTitle')}
          desc={t('dash.tunDesc')}
          on={!!settings?.tunEnabled}
          onToggle={() => toggleSetting('tunEnabled')}
        />
      </div>

      <div style={{ marginTop: 'var(--sp-4)' }}>
        <TrafficChart />
      </div>

      {/* stats */}
      <div className="dash-stats">
        <Stat label={t('dash.statUpTotal')} value={fmtBytes(traffic?.upTotal ?? 0)} color="var(--coral)" />
        <Stat label={t('dash.statDownTotal')} value={fmtBytes(traffic?.downTotal ?? 0)} color="var(--ok)" />
        <Stat label={t('dash.statNodes')} value={String(nodes.length)} color="var(--text)" icon={<IconGlobe size={16} />} />
        <Stat
          label={t('dash.statVersion')}
          value={status.version ?? (status.binaryPresent ? t('dash.ready') : t('dash.notInstalled'))}
          color="var(--text-dim)"
        />
      </div>
    </div>
  )
}

function ToggleCard(props: {
  icon: JSX.Element
  title: string
  desc: string
  on: boolean
  onToggle: () => void
}): JSX.Element {
  return (
    <div className="card" style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
      <div className={`tile-glyph ${props.on ? 'on' : ''}`}>{props.icon}</div>
      <div style={{ flex: 1 }}>
        <div style={{ fontSize: 14, fontWeight: 600 }}>{props.title}</div>
        <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
          {props.desc}
        </div>
      </div>
      <div className={`switch ${props.on ? 'on' : ''}`} onClick={props.onToggle} />
    </div>
  )
}

function Stat(props: { label: string; value: string; color: string; icon?: JSX.Element }): JSX.Element {
  return (
    <div className="card" style={{ padding: 16 }}>
      <div className="muted" style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 6 }}>
        {props.icon}
        {props.label}
      </div>
      <div className="mono" style={{ fontSize: 20, fontWeight: 700, marginTop: 8, color: props.color }}>
        {props.value}
      </div>
    </div>
  )
}
