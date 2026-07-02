import { useEffect, useRef } from 'react'
import { useApp } from './store'
import { useT } from './i18n'
import { applyTheme } from './theme'
import { TitleBar } from './components/TitleBar'
import { Sidebar } from './components/Sidebar'
import { Toasts } from './components/Toasts'
import { ClipboardPrompt } from './components/ClipboardPrompt'
import { Dashboard } from './pages/Dashboard'
import { Proxies } from './pages/Proxies'
import { Rules } from './pages/Rules'
import { Profiles } from './pages/Profiles'
import { Connections } from './pages/Connections'
import { Logs } from './pages/Logs'
import { Settings } from './pages/Settings'
import { Onboarding } from './pages/Onboarding'

export function App(): JSX.Element {
  const page = useApp((s) => s.page)
  const settings = useApp((s) => s.settings)
  const init = useApp((s) => s.init)
  const update = useApp((s) => s.update)
  const toast = useApp((s) => s.toast)
  const t = useT()
  const theme = settings?.theme
  const themeColor = settings?.themeColor
  const lastUpdateStatus = useRef<string | null>(null)

  useEffect(() => {
    init()
  }, [init])

  // Apply theme + accent whenever the user changes them (P1-5).
  useEffect(() => {
    if (theme && themeColor) applyTheme(theme, themeColor)
  }, [theme, themeColor])

  // Prompt once when a new version becomes available / finishes downloading (P3-2).
  useEffect(() => {
    if (!update || update.status === lastUpdateStatus.current) return
    lastUpdateStatus.current = update.status
    if (update.status === 'available' && update.version) {
      toast('ok', t('update.toastAvailable', { version: update.version }))
    } else if (update.status === 'downloaded') {
      toast('ok', t('update.toastDownloaded'))
    }
  }, [update, toast, t])

  // Hold the shell until settings load so first-run users never flash the
  // dashboard before the onboarding wizard.
  if (!settings) {
    return (
      <div className="app">
        <TitleBar />
      </div>
    )
  }

  if (!settings.onboarded) {
    return (
      <div className="app">
        <TitleBar />
        <div style={{ gridColumn: '1 / 3', gridRow: 2, overflow: 'hidden' }}>
          <Onboarding />
        </div>
        <Toasts />
      </div>
    )
  }

  return (
    <div className="app">
      <TitleBar />
      <Sidebar />
      <main className="main">
        {/* key={page} remounts on navigation so the enter animation replays (P4-1) */}
        <div key={page} className="page-enter">
          {page === 'dashboard' && <Dashboard />}
          {page === 'proxies' && <Proxies />}
          {page === 'rules' && <Rules />}
          {page === 'profiles' && <Profiles />}
          {page === 'connections' && <Connections />}
          {page === 'logs' && <Logs />}
          {page === 'settings' && <Settings />}
        </div>
      </main>
      <Toasts />
      <ClipboardPrompt />
    </div>
  )
}
