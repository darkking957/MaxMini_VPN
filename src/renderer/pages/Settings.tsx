import { useState } from 'react'
import { useApp } from '../store'
import { useT } from '../i18n'
import { applyTheme } from '../theme'
import { IconDownload, IconShield, IconRefresh } from '../components/icons'
import { AppRules } from '../components/AppRules'
import { DEFAULT_SETTINGS } from '@shared/constants'
import type { AppSettings } from '@shared/types'

export function Settings(): JSX.Element {
  const settings = useApp((s) => s.settings)
  const status = useApp((s) => s.status)
  const toast = useApp((s) => s.toast)
  const t = useT()
  const [downloading, setDownloading] = useState(false)

  if (!settings) return <div className="empty">{t('common.loading')}</div>

  const patch = async (p: Partial<AppSettings>): Promise<void> => {
    const next = await window.maxmini.settingsSet(p)
    useApp.setState({ settings: next })
  }

  const download = async (): Promise<void> => {
    setDownloading(true)
    toast('ok', t('settings.downloadStart'))
    const r = await window.maxmini.coreDownload()
    setDownloading(false)
    if (r.ok) toast('ok', t('settings.downloadDone'))
    else toast('err', r.error ?? t('settings.downloadFail'))
  }

  const restartAdmin = async (): Promise<void> => {
    const r = await window.maxmini.coreElevate()
    if (!r.ok) toast('err', r.error ?? t('dash.elevateFail'))
  }

  const isWin = window.maxmini.platform === 'win32'

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>{t('settings.title')}</h1>
          <div className="desc">{t('settings.subtitle')}</div>
        </div>
      </div>

      <Section title={t('settings.secCore')}>
        <Row
          label={t('settings.coreLabel')}
          desc={status.binaryPresent ? t('settings.coreInstalled', { version: status.version ?? '' }) : t('settings.coreMissing')}
        >
          <button className="btn primary" onClick={download} disabled={downloading}>
            <IconDownload size={16} className={downloading ? 'spin' : ''} />
            {status.binaryPresent ? t('settings.redownload') : t('settings.download')}
          </button>
        </Row>
      </Section>

      {/* App auto-update (P3-2) */}
      <UpdateSection />

      <Section title={t('settings.secAppearance')}>
        <SelectRow
          label={t('settings.language')}
          value={settings.language}
          options={[
            { value: 'zh', label: '中文' },
            { value: 'en', label: 'English' }
          ]}
          onChange={(v) => patch({ language: v as AppSettings['language'] })}
        />
        <SelectRow
          label={t('settings.theme')}
          value={settings.theme}
          options={[
            { value: 'dark', label: t('settings.themeDark') },
            { value: 'light', label: t('settings.themeLight') },
            { value: 'system', label: t('settings.themeSystem') }
          ]}
          onChange={(v) => patch({ theme: v as AppSettings['theme'] })}
        />
        <ColorRow
          label={t('settings.themeColor')}
          desc={t('settings.themeColorDesc')}
          value={settings.themeColor}
          theme={settings.theme}
          reset={t('settings.themeColorReset')}
          onPreview={(v) => applyTheme(settings.theme, v)}
          onSave={(v) => patch({ themeColor: v })}
        />
      </Section>

      <Section title={t('settings.secNetwork')}>
        <NumRow label={t('settings.mixedPort')} value={settings.mixedPort} onSave={(v) => patch({ mixedPort: v })} />
        <NumRow label={t('settings.controllerPort')} value={settings.controllerPort} onSave={(v) => patch({ controllerPort: v })} />
        <SwitchRow
          label={t('settings.allowLan')}
          desc={t('settings.allowLanDesc')}
          on={settings.allowLan}
          onToggle={() => patch({ allowLan: !settings.allowLan })}
        />
        <SwitchRow
          label={t('settings.systemProxy')}
          desc={t('settings.systemProxyDesc')}
          on={settings.systemProxy}
          onToggle={() => patch({ systemProxy: !settings.systemProxy })}
        />
        <SwitchRow
          label={t('settings.tun')}
          desc={t('settings.tunDesc')}
          on={settings.tunEnabled}
          onToggle={() => patch({ tunEnabled: !settings.tunEnabled })}
        />
        <SwitchRow
          label={t('settings.leakProtect')}
          desc={t('settings.leakProtectDesc')}
          on={settings.leakProtection}
          onToggle={() => patch({ leakProtection: !settings.leakProtection })}
        />
        <SelectRow
          label={t('settings.tlsFp')}
          desc={t('settings.tlsFpDesc')}
          value={settings.tlsFingerprint}
          options={[
            { value: 'chrome', label: 'Chrome' },
            { value: 'firefox', label: 'Firefox' },
            { value: 'safari', label: 'Safari' },
            { value: 'ios', label: 'iOS' },
            { value: 'random', label: t('settings.tlsFpRandom') },
            { value: 'off', label: t('settings.tlsFpOff') }
          ]}
          onChange={(v) => patch({ tlsFingerprint: v as AppSettings['tlsFingerprint'] })}
        />
        {status.running && !settings.tunEnabled && (
          <Row label={t('settings.webrtcWarnLabel')} desc={t('settings.webrtcWarnDesc')}>
            <span className="badge high">WebRTC</span>
          </Row>
        )}
        {isWin && settings.tunEnabled && (
          <Row label={t('settings.adminRight')} desc={status.elevated ? t('settings.adminOnDesc') : t('settings.adminOffDesc')}>
            {status.elevated ? (
              <span className="badge low">{t('settings.elevated')}</span>
            ) : (
              <button className="btn primary" onClick={restartAdmin}>
                <IconShield size={16} /> {t('settings.restartAdmin')}
              </button>
            )}
          </Row>
        )}
      </Section>

      {/* Per-application routing rules (P2-2) */}
      <AppRules />

      <Section title={t('settings.secRisk')}>
        <SelectRow
          label={t('settings.riskProvider')}
          value={settings.riskProvider}
          options={[
            { value: 'auto', label: t('settings.riskAuto') },
            { value: 'ipapi', label: 'ip-api' },
            { value: 'ipqs', label: 'IPQualityScore' },
            { value: 'scamalytics', label: 'Scamalytics' }
          ]}
          onChange={(v) => patch({ riskProvider: v as AppSettings['riskProvider'] })}
        />
        <TextRow label={t('settings.ipqsKey')} value={settings.ipqsApiKey} onSave={(v) => patch({ ipqsApiKey: v })} />
        <TextRow label={t('settings.scamalyticsUser')} value={settings.scamalyticsUser} onSave={(v) => patch({ scamalyticsUser: v })} />
        <TextRow label={t('settings.scamalyticsKey')} value={settings.scamalyticsApiKey} onSave={(v) => patch({ scamalyticsApiKey: v })} />
      </Section>

      <Section title={t('settings.secClipboard')}>
        <SwitchRow
          label={t('settings.clipboardWatch')}
          desc={t('settings.clipboardWatchDesc')}
          on={settings.clipboardWatch}
          onToggle={() => patch({ clipboardWatch: !settings.clipboardWatch })}
        />
      </Section>

      <Section title={t('settings.secSubscription')}>
        <SwitchRow
          label={t('settings.autoUpdate')}
          desc={t('settings.autoUpdateDesc')}
          on={settings.autoUpdateEnabled}
          onToggle={() => patch({ autoUpdateEnabled: !settings.autoUpdateEnabled })}
        />
        <NumRow
          label={t('settings.autoUpdateInterval')}
          value={settings.autoUpdateInterval}
          onSave={(v) => patch({ autoUpdateInterval: v })}
        />
      </Section>

      <Section title={t('settings.secDns')}>
        <TextRow label={t('settings.remoteDns')} value={settings.remoteDns} onSave={(v) => patch({ remoteDns: v })} />
        <TextRow label={t('settings.directDns')} value={settings.directDns} onSave={(v) => patch({ directDns: v })} />
        <TextRow label={t('settings.testUrl')} value={settings.testUrl} onSave={(v) => patch({ testUrl: v })} />
      </Section>

      <Section title={t('settings.secGeneral')}>
        <SelectRow
          label={t('settings.logLevel')}
          value={settings.logLevel}
          options={['trace', 'debug', 'info', 'warn', 'error'].map((o) => ({ value: o, label: o }))}
          onChange={(v) => patch({ logLevel: v as AppSettings['logLevel'] })}
        />
        <SwitchRow
          label={t('settings.autoStart')}
          desc={t('settings.autoStartDesc')}
          on={settings.autoStart}
          onToggle={() => patch({ autoStart: !settings.autoStart })}
        />
        <SwitchRow
          label={t('settings.autoConnect')}
          desc={t('settings.autoConnectDesc')}
          on={settings.autoConnect}
          onToggle={() => patch({ autoConnect: !settings.autoConnect })}
        />
      </Section>

      {/* Diagnostics bundle export (P3-4) */}
      <DiagnosticsSection />

      <div className="muted" style={{ fontSize: 12, textAlign: 'center', marginTop: 24 }}>
        {t('settings.footer')}
      </div>
    </div>
  )
}

/** App version + auto-update controls (P3-2). Reacts to the `evtUpdate` stream. */
function UpdateSection(): JSX.Element {
  const update = useApp((s) => s.update)
  const appVersion = useApp((s) => s.appVersion)
  const toast = useApp((s) => s.toast)
  const t = useT()
  const [checking, setChecking] = useState(false)

  const status = update?.status
  const version = update?.currentVersion || appVersion || '—'
  const busy = checking || status === 'checking' || status === 'downloading'

  const check = async (): Promise<void> => {
    setChecking(true)
    const s = await window.maxmini.updateCheck()
    setChecking(false)
    if (s.status === 'error') toast('err', s.error ?? t('update.failed'))
  }

  let desc = t('update.current', { version })
  if (status === 'available') desc = t('update.available', { version: update?.version ?? '' })
  else if (status === 'downloading') desc = t('update.downloading', { percent: update?.percent ?? 0 })
  else if (status === 'downloaded') desc = t('update.downloaded', { version: update?.version ?? '' })
  else if (status === 'not-available') desc = t('update.latest', { version })
  else if (status === 'error') desc = update?.error ?? t('update.failed')

  return (
    <Section title={t('settings.secUpdate')}>
      <Row label={t('settings.appVersion')} desc={desc}>
        {status === 'available' ? (
          <button className="btn primary" onClick={() => window.maxmini.updateDownload()}>
            <IconDownload size={16} /> {t('update.download')}
          </button>
        ) : status === 'downloaded' ? (
          <button className="btn primary" onClick={() => window.maxmini.updateInstall()}>
            <IconRefresh size={16} /> {t('update.install')}
          </button>
        ) : (
          <button className="btn" onClick={check} disabled={busy}>
            <IconRefresh size={16} className={busy ? 'spin' : ''} /> {t('settings.checkUpdate')}
          </button>
        )}
      </Row>
    </Section>
  )
}

/** One-click redacted diagnostics bundle export (P3-4). */
function DiagnosticsSection(): JSX.Element {
  const toast = useApp((s) => s.toast)
  const t = useT()
  const [busy, setBusy] = useState(false)

  const exportBundle = async (): Promise<void> => {
    setBusy(true)
    toast('ok', t('diag.exporting'))
    const r = await window.maxmini.diagnosticsExport()
    setBusy(false)
    if (r.ok && r.data) toast('ok', t('diag.done', { path: r.data.path }))
    else if (r.error === 'canceled') toast('ok', t('diag.canceled'))
    else toast('err', r.error ?? t('diag.fail'))
  }

  return (
    <Section title={t('settings.secDiagnostics')}>
      <Row label={t('settings.exportDiagnostics')} desc={t('settings.exportDiagnosticsDesc')}>
        <button className="btn" onClick={exportBundle} disabled={busy}>
          <IconDownload size={16} className={busy ? 'spin' : ''} /> {t('settings.exportBtn')}
        </button>
      </Row>
    </Section>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }): JSX.Element {
  return (
    <div style={{ marginBottom: 20 }}>
      <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--navy)', marginBottom: 10, letterSpacing: 0.5 }}>
        {title}
      </div>
      <div className="card" style={{ padding: 0 }}>
        {children}
      </div>
    </div>
  )
}

function Row({ label, desc, children }: { label: string; desc?: string; children: React.ReactNode }): JSX.Element {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '14px 18px', borderTop: '1px solid var(--line)' }}>
      <div style={{ flex: 1 }}>
        <div style={{ fontSize: 13.5, fontWeight: 600 }}>{label}</div>
        {desc && (
          <div className="muted" style={{ fontSize: 12, marginTop: 3 }}>
            {desc}
          </div>
        )}
      </div>
      {children}
    </div>
  )
}

function SwitchRow(p: { label: string; desc?: string; on: boolean; onToggle: () => void }): JSX.Element {
  return (
    <Row label={p.label} desc={p.desc}>
      <div className={`switch ${p.on ? 'on' : ''}`} onClick={p.onToggle} />
    </Row>
  )
}

function TextRow(p: { label: string; value: string; onSave: (v: string) => void }): JSX.Element {
  const [v, setV] = useState(p.value)
  return (
    <Row label={p.label}>
      <input className="field" style={{ width: 260 }} value={v} onChange={(e) => setV(e.target.value)} onBlur={() => v !== p.value && p.onSave(v)} />
    </Row>
  )
}

function NumRow(p: { label: string; value: number; onSave: (v: number) => void }): JSX.Element {
  const [v, setV] = useState(String(p.value))
  return (
    <Row label={p.label}>
      <input
        className="field mono"
        style={{ width: 120, textAlign: 'right' }}
        value={v}
        onChange={(e) => setV(e.target.value.replace(/[^\d]/g, ''))}
        onBlur={() => {
          const n = Number(v)
          if (n > 0 && n < 65536 && n !== p.value) p.onSave(n)
        }}
      />
    </Row>
  )
}

function SelectRow(p: {
  label: string
  desc?: string
  value: string
  options: { value: string; label: string }[]
  onChange: (v: string) => void
}): JSX.Element {
  return (
    <Row label={p.label} desc={p.desc}>
      <select className="field" style={{ width: 160 }} value={p.value} onChange={(e) => p.onChange(e.target.value)}>
        {p.options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </Row>
  )
}

/** Coral accent picker with a live preview + reset (P1-5). */
function ColorRow(p: {
  label: string
  desc: string
  value: string
  theme: AppSettings['theme']
  reset: string
  onPreview: (v: string) => void
  onSave: (v: string) => void
}): JSX.Element {
  const [v, setV] = useState(p.value)
  return (
    <Row label={p.label} desc={p.desc}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <span className="mono muted" style={{ fontSize: 12 }}>
          {v}
        </span>
        <input
          type="color"
          className="color-swatch"
          value={v}
          onChange={(e) => {
            setV(e.target.value)
            p.onPreview(e.target.value)
          }}
          onBlur={() => v.toLowerCase() !== p.value.toLowerCase() && p.onSave(v)}
        />
        <button
          className="btn sm ghost"
          onClick={() => {
            setV(DEFAULT_SETTINGS.themeColor)
            p.onPreview(DEFAULT_SETTINGS.themeColor)
            p.onSave(DEFAULT_SETTINGS.themeColor)
          }}
        >
          {p.reset}
        </button>
      </div>
    </Row>
  )
}
