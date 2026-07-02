import { Logo } from './Logo'
import { IconMin, IconMax, IconClose } from './icons'
import { useApp } from '../store'
import { useT } from '../i18n'

export function TitleBar(): JSX.Element {
  const running = useApp((s) => s.status.running)
  const t = useT()
  return (
    <div className="titlebar">
      <div className="tb-title">
        <Logo size={20} />
        <span>
          MaxMini VPN
          <span className="mono" style={{ marginLeft: 8, color: running ? 'var(--ok)' : 'var(--text-muted)', fontSize: 11 }}>
            ● {running ? t('title.connected') : t('title.disconnected')}
          </span>
        </span>
      </div>
      <div className="win-controls">
        <button onClick={() => window.maxmini.winMinimize()} title={t('title.minimize')}>
          <IconMin />
        </button>
        <button onClick={() => window.maxmini.winMaximize()} title={t('title.maximize')}>
          <IconMax />
        </button>
        <button className="close" onClick={() => window.maxmini.winClose()} title={t('title.close')}>
          <IconClose />
        </button>
      </div>
    </div>
  )
}
