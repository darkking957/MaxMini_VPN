import { useState } from 'react'
import { useApp } from '../store'
import { useT, type TKey } from '../i18n'
import { Logo } from '../components/Logo'
import { IconDownload, IconLayers, IconGlobe, IconPower } from '../components/icons'
import type { ImportRequest } from '@shared/types'

const STEP_KEYS: TKey[] = ['onboard.step1', 'onboard.step2', 'onboard.step3']

/**
 * First-launch guided setup. Three steps: make sure the sing-box core is
 * present → import at least one profile → done. Completing (or skipping) sets
 * settings.onboarded so it never shows again.
 */
export function Onboarding(): JSX.Element {
  const status = useApp((s) => s.status)
  const profiles = useApp((s) => s.profiles)
  const refreshProfiles = useApp((s) => s.refreshProfiles)
  const refreshNodes = useApp((s) => s.refreshNodes)
  const setPage = useApp((s) => s.setPage)
  const t = useT()
  const [step, setStep] = useState(0)

  const finish = async (): Promise<void> => {
    const next = await window.maxmini.settingsSet({ onboarded: true })
    useApp.setState({ settings: next })
    setPage('dashboard')
  }

  const canNext = step === 0 ? status.binaryPresent : step === 1 ? profiles.length > 0 : true

  return (
    <div className="onboard">
      <div className="onboard-card">
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 22 }}>
          <Logo size={38} />
          <div>
            <div style={{ fontSize: 18, fontWeight: 700 }}>
              {t('onboard.welcomeTo')} Max<b style={{ color: 'var(--coral)' }}>Mini</b> VPN
            </div>
            <div className="muted" style={{ fontSize: 12.5, marginTop: 2 }}>
              {t('onboard.tagline')}
            </div>
          </div>
        </div>

        {/* step indicator */}
        <div className="onboard-steps">
          {STEP_KEYS.map((key, i) => (
            <StepDot key={key} label={t(key)} index={i} current={step} last={i === STEP_KEYS.length - 1} />
          ))}
        </div>

        <div className="onboard-body">
          {step === 0 && <CoreStep />}
          {step === 1 && <ImportStep onImported={async () => { await refreshProfiles(); await refreshNodes() }} />}
          {step === 2 && <DoneStep />}
        </div>

        <div className="onboard-actions">
          <button className="btn ghost" onClick={finish}>
            {t('onboard.skip')}
          </button>
          <div style={{ flex: 1 }} />
          {step > 0 && (
            <button className="btn" onClick={() => setStep(step - 1)}>
              {t('onboard.prev')}
            </button>
          )}
          {step < STEP_KEYS.length - 1 ? (
            <button className="btn primary" disabled={!canNext} onClick={() => setStep(step + 1)}>
              {t('onboard.next')}
            </button>
          ) : (
            <button className="btn primary" onClick={finish}>
              {t('onboard.start')}
            </button>
          )}
        </div>

        {!canNext && step < 2 && (
          <div className="muted" style={{ fontSize: 12, textAlign: 'center', marginTop: 12 }}>
            {step === 0 ? t('onboard.needCore') : t('onboard.needProfile')}
          </div>
        )}
      </div>
    </div>
  )
}

function StepDot(p: { label: string; index: number; current: number; last: boolean }): JSX.Element {
  const state = p.index < p.current ? 'done' : p.index === p.current ? 'active' : ''
  return (
    <>
      <div className={`step ${state}`}>
        <span className="num">{p.index < p.current ? '✓' : p.index + 1}</span>
        {p.label}
      </div>
      {!p.last && <div className="bar" />}
    </>
  )
}

// ---- step 1: core ----------------------------------------------------------
function CoreStep(): JSX.Element {
  const status = useApp((s) => s.status)
  const toast = useApp((s) => s.toast)
  const t = useT()
  const [downloading, setDownloading] = useState(false)

  const download = async (): Promise<void> => {
    setDownloading(true)
    toast('ok', t('settings.downloadStart'))
    const r = await window.maxmini.coreDownload()
    setDownloading(false)
    if (r.ok) toast('ok', t('settings.downloadDone'))
    else toast('err', r.error ?? t('settings.downloadFail'))
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16, paddingTop: 14 }}>
      <div
        style={{
          width: 56,
          height: 56,
          borderRadius: 16,
          display: 'grid',
          placeItems: 'center',
          background: status.binaryPresent
            ? 'color-mix(in srgb, var(--ok) 15%, transparent)'
            : 'var(--surface-2)',
          color: status.binaryPresent ? 'var(--ok)' : 'var(--text-muted)'
        }}
      >
        <IconDownload size={26} />
      </div>
      {status.binaryPresent ? (
        <>
          <div style={{ fontSize: 15, fontWeight: 600 }}>
            {t('onboard.coreReady')} {status.version ? `· ${status.version}` : ''}
          </div>
          <div className="muted" style={{ fontSize: 12.5, textAlign: 'center' }}>
            {t('onboard.coreReadyDesc')}
          </div>
        </>
      ) : (
        <>
          <div style={{ fontSize: 15, fontWeight: 600 }}>{t('onboard.needCoreTitle')}</div>
          <div className="muted" style={{ fontSize: 12.5, textAlign: 'center', maxWidth: 380 }}>
            {t('onboard.needCoreDesc')}
          </div>
          <button className="btn primary" onClick={download} disabled={downloading}>
            <IconDownload size={16} className={downloading ? 'spin' : ''} />
            {downloading ? t('onboard.downloading') : t('onboard.download')}
          </button>
        </>
      )}
    </div>
  )
}

// ---- step 2: import --------------------------------------------------------
function ImportStep({ onImported }: { onImported: () => Promise<void> }): JSX.Element {
  const profiles = useApp((s) => s.profiles)
  const toast = useApp((s) => s.toast)
  const t = useT()
  const [tab, setTab] = useState<ImportRequest['kind']>('subscription')
  const [url, setUrl] = useState('')
  const [text, setText] = useState('')
  const [file, setFile] = useState('')
  const [busy, setBusy] = useState(false)

  const pick = async (): Promise<void> => {
    const p = await window.maxmini.pickFile()
    if (p) setFile(p)
  }

  const submit = async (): Promise<void> => {
    const value = tab === 'subscription' ? url.trim() : tab === 'clipboard' ? text.trim() : file
    if (!value) return toast('err', t('import.fillContent'))
    setBusy(true)
    const r = await window.maxmini.profileImport({ kind: tab, value })
    setBusy(false)
    if (r.ok) {
      await onImported()
      toast('ok', t('import.success'))
      setUrl('')
      setText('')
      setFile('')
    } else {
      toast('err', r.error ?? t('import.fail'))
    }
  }

  return (
    <div>
      <div className="segment" style={{ marginBottom: 14 }}>
        <button className={tab === 'subscription' ? 'active' : ''} onClick={() => setTab('subscription')}>
          {t('import.tabSub')}
        </button>
        <button className={tab === 'clipboard' ? 'active' : ''} onClick={() => setTab('clipboard')}>
          {t('import.tabShare')}
        </button>
        <button className={tab === 'file' ? 'active' : ''} onClick={() => setTab('file')}>
          {t('import.tabFile')}
        </button>
      </div>

      {tab === 'subscription' && (
        <input className="field" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" />
      )}
      {tab === 'clipboard' && (
        <textarea
          className="field"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="vmess://…&#10;vless://…&#10;trojan://…"
          style={{ minHeight: 96, resize: 'vertical', width: '100%' }}
        />
      )}
      {tab === 'file' && (
        <div style={{ display: 'flex', gap: 10 }}>
          <input className="field" value={file} readOnly placeholder={t('import.noFile')} />
          <button className="btn" onClick={pick}>
            {t('common.browse')}
          </button>
        </div>
      )}

      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 12 }}>
        <button className="btn primary" onClick={submit} disabled={busy}>
          {busy ? t('import.importing') : t('import.submit')}
        </button>
        <span className="muted" style={{ fontSize: 12.5 }}>
          {profiles.length ? (
            <>
              <IconLayers size={13} style={{ verticalAlign: '-2px', marginRight: 4 }} />
              {t('onboard.importedCount', { count: profiles.length })}
            </>
          ) : (
            t('onboard.importHint')
          )}
        </span>
      </div>
    </div>
  )
}

// ---- step 3: done ----------------------------------------------------------
function DoneStep(): JSX.Element {
  const nodes = useApp((s) => s.nodes)
  const t = useT()
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16, paddingTop: 18 }}>
      <div
        style={{
          width: 56,
          height: 56,
          borderRadius: '50%',
          display: 'grid',
          placeItems: 'center',
          background: 'linear-gradient(135deg, var(--navy), var(--navy-hover))',
          color: '#fff',
          boxShadow: '0 0 30px var(--navy-glow)'
        }}
      >
        <IconPower size={26} />
      </div>
      <div style={{ fontSize: 16, fontWeight: 700 }}>{t('onboard.allSet')}</div>
      <div className="muted" style={{ fontSize: 12.5, textAlign: 'center', maxWidth: 400 }}>
        <IconGlobe size={13} style={{ verticalAlign: '-2px', marginRight: 4 }} />
        {t('onboard.allSetDesc', { count: nodes.length })}
      </div>
    </div>
  )
}
