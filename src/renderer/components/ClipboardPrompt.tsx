import { useEffect, useState } from 'react'
import { useApp } from '../store'
import { useT } from '../i18n'
import { IconLayers } from './icons'

/**
 * Listens for clipboard share links (P2-5) surfaced by the main-process watcher
 * and offers a one-click import. Only one prompt is shown at a time.
 */
export function ClipboardPrompt(): JSX.Element | null {
  const t = useT()
  const toast = useApp((s) => s.toast)
  const refreshProfiles = useApp((s) => s.refreshProfiles)
  const refreshNodes = useApp((s) => s.refreshNodes)
  const [link, setLink] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    return window.maxmini.onClipboardLink((l) => setLink(l))
  }, [])

  if (!link) return null

  const doImport = async (): Promise<void> => {
    setBusy(true)
    const r = await window.maxmini.profileImport({ kind: 'clipboard', value: link })
    setBusy(false)
    setLink(null)
    if (r.ok) {
      await refreshProfiles()
      await refreshNodes()
      toast('ok', t('import.success'))
    } else {
      toast('err', r.error ?? t('import.fail'))
    }
  }

  return (
    <div className="modal-mask" onClick={() => setLink(null)}>
      <div className="modal" style={{ width: 420 }} onClick={(e) => e.stopPropagation()}>
        <h3>{t('clip.detected')}</h3>
        <div className="muted" style={{ fontSize: 12.5, marginBottom: 10 }}>{t('clip.detectedDesc')}</div>
        <div className="card mono" style={{ fontSize: 11, wordBreak: 'break-all', maxHeight: 90, overflow: 'auto' }}>
          {link}
        </div>
        <div className="modal-actions">
          <button className="btn ghost" onClick={() => setLink(null)}>
            {t('clip.ignore')}
          </button>
          <button className="btn primary" onClick={doImport} disabled={busy}>
            <IconLayers size={15} /> {t('clip.import')}
          </button>
        </div>
      </div>
    </div>
  )
}
