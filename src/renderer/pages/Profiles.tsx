import { useRef, useState } from 'react'
import { useApp } from '../store'
import { useT } from '../i18n'
import { IconPlus, IconRefresh, IconTrash, IconLayers, IconQr, IconDownload } from '../components/icons'
import { fmtBytes, daysUntil } from '../utils'
import { decodeQrFromDataUrl, decodeQrFromImages } from '../qr'

export function Profiles(): JSX.Element {
  const { profiles, activeProfileId } = useApp()
  const refreshProfiles = useApp((s) => s.refreshProfiles)
  const refreshNodes = useApp((s) => s.refreshNodes)
  const toast = useApp((s) => s.toast)
  const t = useT()
  const [showImport, setShowImport] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)

  const afterChange = async (): Promise<void> => {
    await refreshProfiles()
    await refreshNodes()
  }

  const activate = async (id: string): Promise<void> => {
    await window.maxmini.profileSelect(id)
    await afterChange()
    toast('ok', t('profiles.switched'))
  }

  const update = async (id: string): Promise<void> => {
    setBusyId(id)
    const r = await window.maxmini.profileUpdate(id)
    setBusyId(null)
    if (r.ok) {
      await afterChange()
      toast('ok', t('profiles.updated'))
    } else toast('err', r.error ?? t('profiles.updateFail'))
  }

  const remove = async (id: string): Promise<void> => {
    await window.maxmini.profileDelete(id)
    await afterChange()
    toast('ok', t('profiles.deleted'))
  }

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>{t('profiles.title')}</h1>
          <div className="desc">{t('profiles.subtitle')}</div>
        </div>
        <button className="btn primary" onClick={() => setShowImport(true)}>
          <IconPlus size={16} /> {t('profiles.import')}
        </button>
      </div>

      {!profiles.length ? (
        <div className="empty">
          <IconLayers size={40} />
          <div>{t('profiles.empty')}</div>
        </div>
      ) : (
        <div style={{ display: 'grid', gap: 12 }}>
          {profiles.map((p) => {
            const active = p.id === activeProfileId
            const used = (p.traffic?.upload ?? 0) + (p.traffic?.download ?? 0)
            const days = daysUntil(p.traffic?.expire)
            return (
              <div
                key={p.id}
                className="card"
                style={{ borderColor: active ? 'var(--coral)' : 'var(--line)' }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <div style={{ flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span style={{ fontSize: 15, fontWeight: 700 }}>{p.name}</span>
                      {active && <span className="badge low">{t('profiles.inUse')}</span>}
                      <span className="badge unknown">{kindLabel(p.kind, t)}</span>
                    </div>
                    <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>
                      {t('profiles.nodesUpdated', { count: p.nodeCount, time: new Date(p.updatedAt).toLocaleString() })}
                    </div>
                  </div>
                  {!active && (
                    <button className="btn sm" onClick={() => activate(p.id)}>
                      {t('common.enable')}
                    </button>
                  )}
                  {p.kind === 'subscription' && (
                    <button className="btn sm ghost" onClick={() => update(p.id)} disabled={busyId === p.id}>
                      <IconRefresh size={15} className={busyId === p.id ? 'spin' : ''} />
                    </button>
                  )}
                  <button className="btn sm ghost" onClick={() => remove(p.id)}>
                    <IconTrash size={15} />
                  </button>
                </div>

                {p.traffic && (p.traffic.total > 0 || used > 0) && (
                  <div style={{ marginTop: 14 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }} className="muted">
                      <span>
                        {p.traffic.total
                          ? t('profiles.usedOf', { used: fmtBytes(used), total: fmtBytes(p.traffic.total) })
                          : t('profiles.used', { used: fmtBytes(used) })}
                      </span>
                      {days !== null && <span>{t('profiles.expireIn', { days })}</span>}
                    </div>
                    {p.traffic.total > 0 && (
                      <div
                        style={{
                          height: 6,
                          borderRadius: 4,
                          background: 'var(--navy-600)',
                          marginTop: 6,
                          overflow: 'hidden'
                        }}
                      >
                        <div
                          style={{
                            height: '100%',
                            width: `${Math.min(100, (used / p.traffic.total) * 100)}%`,
                            background: 'linear-gradient(90deg, var(--coral), var(--coral-deep))'
                          }}
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      {showImport && <ImportModal onClose={() => setShowImport(false)} onDone={afterChange} />}
    </div>
  )
}

function kindLabel(k: string, t: ReturnType<typeof useT>): string {
  return k === 'subscription' ? t('profiles.kindSub') : k === 'local' ? t('profiles.kindLocal') : t('profiles.kindLinks')
}

function ImportModal({ onClose, onDone }: { onClose: () => void; onDone: () => Promise<void> }): JSX.Element {
  const toast = useApp((s) => s.toast)
  const t = useT()
  const [tab, setTab] = useState<'subscription' | 'clipboard' | 'file' | 'qr'>('subscription')
  const [name, setName] = useState('')
  const [url, setUrl] = useState('')
  const [text, setText] = useState('')
  const [file, setFile] = useState('')
  const [busy, setBusy] = useState(false)
  const [scanning, setScanning] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)

  const pick = async (): Promise<void> => {
    const p = await window.maxmini.pickFile()
    if (p) setFile(p)
  }

  const importLink = async (value: string): Promise<void> => {
    setBusy(true)
    const r = await window.maxmini.profileImport({ kind: 'clipboard', value, name: name.trim() || undefined })
    setBusy(false)
    if (r.ok) {
      await onDone()
      toast('ok', t('import.success'))
      onClose()
    } else {
      toast('err', r.error ?? t('import.fail'))
    }
  }

  const scanScreen = async (): Promise<void> => {
    setScanning(true)
    const cap = await window.maxmini.captureScreen()
    const link = cap.ok && cap.data ? await decodeQrFromImages(cap.data) : null
    setScanning(false)
    if (link) {
      toast('ok', t('import.qrFound', { count: 1 }))
      await importLink(link)
    } else toast('err', t('import.qrNotFound'))
  }

  const onImageChosen = async (e: React.ChangeEvent<HTMLInputElement>): Promise<void> => {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f) return
    setScanning(true)
    const dataUrl = await new Promise<string>((resolve) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result))
      reader.onerror = () => resolve('')
      reader.readAsDataURL(f)
    })
    const link = dataUrl ? await decodeQrFromDataUrl(dataUrl) : null
    setScanning(false)
    if (link) {
      toast('ok', t('import.qrFound', { count: 1 }))
      await importLink(link)
    } else toast('err', t('import.qrNotFound'))
  }

  const submit = async (): Promise<void> => {
    const value = tab === 'subscription' ? url.trim() : tab === 'clipboard' ? text.trim() : file
    if (!value) return toast('err', t('import.fillContent'))
    setBusy(true)
    const r = await window.maxmini.profileImport({ kind: tab as 'subscription' | 'clipboard' | 'file', value, name: name.trim() || undefined })
    setBusy(false)
    if (r.ok) {
      await onDone()
      toast('ok', t('import.success'))
      onClose()
    } else {
      toast('err', r.error ?? t('import.fail'))
    }
  }

  return (
    <div className="modal-mask" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h3>{t('import.title')}</h3>
        <div className="segment" style={{ marginBottom: 18 }}>
          <button className={tab === 'subscription' ? 'active' : ''} onClick={() => setTab('subscription')}>
            {t('import.tabSub')}
          </button>
          <button className={tab === 'clipboard' ? 'active' : ''} onClick={() => setTab('clipboard')}>
            {t('import.tabShare')}
          </button>
          <button className={tab === 'file' ? 'active' : ''} onClick={() => setTab('file')}>
            {t('import.tabFile')}
          </button>
          <button className={tab === 'qr' ? 'active' : ''} onClick={() => setTab('qr')}>
            {t('import.tabQr')}
          </button>
        </div>

        <div className="field-group">
          <label>{t('import.nameLabel')}</label>
          <input className="field" value={name} onChange={(e) => setName(e.target.value)} placeholder={t('import.namePlaceholder')} />
        </div>

        {tab === 'subscription' && (
          <div className="field-group">
            <label>{t('import.subAddr')}</label>
            <input className="field" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" />
          </div>
        )}
        {tab === 'clipboard' && (
          <div className="field-group">
            <label>{t('import.pasteLabel')}</label>
            <textarea
              className="field"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="vmess://…&#10;vless://…&#10;trojan://…"
              style={{ minHeight: 120, resize: 'vertical' }}
            />
          </div>
        )}
        {tab === 'file' && (
          <div className="field-group">
            <label>{t('import.fileLabel')}</label>
            <div style={{ display: 'flex', gap: 10 }}>
              <input className="field" value={file} readOnly placeholder={t('import.noFile')} />
              <button className="btn" onClick={pick}>
                {t('common.browse')}
              </button>
            </div>
          </div>
        )}
        {tab === 'qr' && (
          <div className="field-group">
            <div className="muted" style={{ fontSize: 12, marginBottom: 12 }}>{t('import.qrHint')}</div>
            <div style={{ display: 'flex', gap: 10 }}>
              <button className="btn primary" onClick={scanScreen} disabled={scanning || busy} style={{ flex: 1, justifyContent: 'center' }}>
                <IconQr size={16} className={scanning ? 'spin' : ''} /> {scanning ? t('import.scanning') : t('import.scanScreen')}
              </button>
              <button className="btn" onClick={() => fileInput.current?.click()} disabled={scanning || busy} style={{ flex: 1, justifyContent: 'center' }}>
                <IconDownload size={16} /> {t('import.scanImage')}
              </button>
            </div>
            <input ref={fileInput} type="file" accept="image/*" style={{ display: 'none' }} onChange={onImageChosen} />
          </div>
        )}

        <div className="modal-actions">
          <button className="btn ghost" onClick={onClose}>
            {t('common.cancel')}
          </button>
          {tab !== 'qr' && (
            <button className="btn primary" onClick={submit} disabled={busy}>
              {busy ? t('import.importing') : t('import.submit')}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
