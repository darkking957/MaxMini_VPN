import { useEffect, useState } from 'react'
import { useApp } from '../store'
import { useT } from '../i18n'
import { toQrDataUrl } from '../qr'
import { IconCopy, IconDownload } from './icons'
import type { ProxyNode } from '@shared/types'

/** Export a single node as a share link + QR code (P2-5). */
export function NodeExport({ node, onClose }: { node: ProxyNode; onClose: () => void }): JSX.Element {
  const t = useT()
  const toast = useApp((s) => s.toast)
  const [link, setLink] = useState('')
  const [qr, setQr] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    let alive = true
    ;(async () => {
      const r = await window.maxmini.nodeShareLink(node.id)
      if (!alive) return
      if (!r.ok || !r.data) {
        setError(r.error ?? t('export.fail'))
        return
      }
      setLink(r.data)
      try {
        setQr(await toQrDataUrl(r.data))
      } catch {
        setError(t('export.fail'))
      }
    })()
    return () => {
      alive = false
    }
  }, [node.id])

  const copy = async (): Promise<void> => {
    await navigator.clipboard.writeText(link).catch(() => {})
    toast('ok', t('export.copied'))
  }

  const saveImage = (): void => {
    if (!qr) return
    const a = document.createElement('a')
    a.href = qr
    a.download = `${node.name.replace(/[^\w.-]+/g, '_') || 'node'}.png`
    a.click()
    toast('ok', t('export.saved'))
  }

  return (
    <div className="modal-mask" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h3>{t('export.title')}</h3>
        {error ? (
          <div className="empty" style={{ padding: 30 }}>
            {error}
          </div>
        ) : (
          <>
            <div style={{ display: 'flex', justifyContent: 'center', margin: '4px 0 16px' }}>
              {qr ? (
                <img src={qr} width={220} height={220} style={{ borderRadius: 12, background: '#fff', padding: 8 }} alt="QR" />
              ) : (
                <div className="muted" style={{ padding: 60 }}>
                  {t('common.loading')}
                </div>
              )}
            </div>
            <div className="field-group">
              <label>{t('export.link')}</label>
              <textarea
                className="field mono"
                readOnly
                value={link}
                style={{ minHeight: 70, resize: 'vertical', fontSize: 11.5 }}
                onFocus={(e) => e.currentTarget.select()}
              />
            </div>
          </>
        )}
        <div className="modal-actions">
          <button className="btn ghost" onClick={onClose}>
            {t('detail.close')}
          </button>
          <button className="btn" onClick={saveImage} disabled={!qr}>
            <IconDownload size={15} /> {t('export.saveImage')}
          </button>
          <button className="btn primary" onClick={copy} disabled={!link}>
            <IconCopy size={15} /> {t('export.copy')}
          </button>
        </div>
      </div>
    </div>
  )
}
