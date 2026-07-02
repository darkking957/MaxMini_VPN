import { useLayoutEffect, useRef, useState } from 'react'
import { Logo } from './Logo'
import { useApp, type Page } from '../store'
import { useT, type TKey } from '../i18n'
import { fmtBytes } from '../utils'
import {
  IconDashboard,
  IconGlobe,
  IconRoute,
  IconLayers,
  IconActivity,
  IconTerminal,
  IconSettings
} from './icons'

const NAV: { key: Page; labelKey: TKey; icon: (p: { size?: number }) => JSX.Element }[] = [
  { key: 'dashboard', labelKey: 'nav.dashboard', icon: IconDashboard },
  { key: 'proxies', labelKey: 'nav.proxies', icon: IconGlobe },
  { key: 'rules', labelKey: 'nav.rules', icon: IconRoute },
  { key: 'profiles', labelKey: 'nav.profiles', icon: IconLayers },
  { key: 'connections', labelKey: 'nav.connections', icon: IconActivity },
  { key: 'logs', labelKey: 'nav.logs', icon: IconTerminal },
  { key: 'settings', labelKey: 'nav.settings', icon: IconSettings }
]

export function Sidebar(): JSX.Element {
  const page = useApp((s) => s.page)
  const setPage = useApp((s) => s.setPage)
  const status = useApp((s) => s.status)
  const traffic = useApp((s) => s.traffic)
  const t = useT()

  // Glide the accent bar to the active nav item (P4-1). Measured from the
  // active button's box so it tracks whatever the layout resolves to.
  const asideRef = useRef<HTMLElement>(null)
  const [ind, setInd] = useState<{ y: number; h: number } | null>(null)
  useLayoutEffect(() => {
    const el = asideRef.current?.querySelector<HTMLButtonElement>('.nav-item.active')
    if (el) setInd({ y: el.offsetTop + el.offsetHeight * 0.2, h: el.offsetHeight * 0.6 })
  }, [page])

  return (
    <aside className="sidebar" ref={asideRef}>
      {ind && (
        <span
          className="nav-indicator"
          style={{ transform: `translateY(${ind.y}px)`, height: ind.h }}
        />
      )}
      <div className="brand">
        <Logo size={34} />
        <div>
          <div className="name">
            Max<b>Mini</b>
          </div>
          <div className="sub">STARBEAM VPN</div>
        </div>
      </div>

      {NAV.map((n) => {
        const Icon = n.icon
        return (
          <button
            key={n.key}
            className={`nav-item ${page === n.key ? 'active' : ''}`}
            onClick={() => setPage(n.key)}
          >
            <Icon size={18} />
            {t(n.labelKey)}
          </button>
        )
      })}

      <div className="spacer" />

      <div className="conn-pill">
        <div className="row">
          <span>
            <span className={`dot ${status.running ? 'on' : 'off'}`} /> {t('sidebar.status')}
          </span>
          <span style={{ color: status.running ? 'var(--ok)' : 'var(--text-muted)' }}>
            {status.running ? t('sidebar.running') : t('sidebar.stopped')}
          </span>
        </div>
        <div className="row">
          <span>↑ {t('sidebar.upload')}</span>
          <span className="mono">{fmtBytes(traffic?.up ?? 0, true)}</span>
        </div>
        <div className="row">
          <span>↓ {t('sidebar.download')}</span>
          <span className="mono">{fmtBytes(traffic?.down ?? 0, true)}</span>
        </div>
      </div>
    </aside>
  )
}
