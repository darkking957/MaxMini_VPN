import { useState } from 'react'
import { useApp } from '../store'
import { useT } from '../i18n'
import { protoLabel } from '../utils'
import { IconTrash } from './icons'
import type { NodeFormInput, ProxyType } from '@shared/types'

/** Protocols the manual editor can produce (P2-4). */
const EDITABLE: ProxyType[] = ['vless', 'vmess', 'trojan', 'shadowsocks', 'hysteria2', 'tuic']
const NETWORKS = ['tcp', 'ws', 'grpc', 'http'] as const
const FPS = ['', 'chrome', 'firefox', 'safari', 'ios', 'edge', 'random']
const SS_METHODS = [
  '2022-blake3-aes-128-gcm',
  '2022-blake3-aes-256-gcm',
  '2022-blake3-chacha20-poly1305',
  'aes-256-gcm',
  'aes-128-gcm',
  'chacha20-ietf-poly1305',
  'none'
]
const VMESS_CIPHERS = ['auto', 'none', 'aes-128-gcm', 'chacha20-poly1305']
const TUIC_CC = ['bbr', 'cubic', 'new_reno']
const UDP_RELAY = ['native', 'quic']

/** Manual node create / edit modal. Produces a sing-box outbound via the main process. */
export function NodeEditor({
  initial,
  canDelete,
  onClose,
  onSaved
}: {
  initial: NodeFormInput
  canDelete: boolean
  onClose: () => void
  onSaved: () => void | Promise<void>
}): JSX.Element {
  const t = useT()
  const toast = useApp((s) => s.toast)
  const [f, setF] = useState<NodeFormInput>(initial)
  const [busy, setBusy] = useState(false)
  const set = (p: Partial<NodeFormInput>): void => setF((prev) => ({ ...prev, ...p }))

  const isTuicOrHy2 = f.type === 'hysteria2' || f.type === 'tuic'
  const hasTls = f.type === 'vless' || f.type === 'vmess' || f.type === 'trojan'
  const hasTransport = f.type === 'vless' || f.type === 'vmess' || f.type === 'trojan'

  const save = async (): Promise<void> => {
    if (!f.name.trim()) return toast('err', t('edit.name') + ' ?')
    setBusy(true)
    const r = await window.maxmini.nodeUpsert({ ...f, port: Number(f.port) })
    setBusy(false)
    if (r.ok) {
      toast('ok', t('edit.saved'))
      await onSaved()
      onClose()
    } else {
      toast('err', r.error ?? t('edit.saveFail'))
    }
  }

  const del = async (): Promise<void> => {
    if (!f.id) return
    setBusy(true)
    await window.maxmini.nodeDelete(f.id)
    setBusy(false)
    toast('ok', t('edit.deleted'))
    await onSaved()
    onClose()
  }

  return (
    <div className="modal-mask" onClick={onClose}>
      <div className="modal" style={{ width: 560, maxHeight: '84vh', overflowY: 'auto' }} onClick={(e) => e.stopPropagation()}>
        <h3>{f.id ? t('edit.titleEdit') : t('edit.titleNew')}</h3>

        <Sec title={t('edit.secBasic')}>
          <Grid>
            <Field label={t('edit.name')} span={2}>
              <input className="field" value={f.name} onChange={(e) => set({ name: e.target.value })} />
            </Field>
            <Field label={t('edit.protocol')}>
              <select className="field" value={f.type} onChange={(e) => set({ type: e.target.value as ProxyType })}>
                {EDITABLE.map((p) => (
                  <option key={p} value={p}>
                    {protoLabel(p)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={t('edit.port')}>
              <input
                className="field mono"
                value={String(f.port ?? '')}
                onChange={(e) => set({ port: Number(e.target.value.replace(/[^\d]/g, '')) || 0 })}
              />
            </Field>
            <Field label={t('edit.server')} span={2}>
              <input className="field mono" value={f.server} onChange={(e) => set({ server: e.target.value })} placeholder="example.com" />
            </Field>
          </Grid>
        </Sec>

        <Sec title={t('edit.secProtocol')}>
          <Grid>
            {(f.type === 'vmess' || f.type === 'vless' || f.type === 'tuic') && (
              <Field label={t('edit.uuid')} span={2}>
                <input className="field mono" value={f.uuid ?? ''} onChange={(e) => set({ uuid: e.target.value })} />
              </Field>
            )}
            {(f.type === 'trojan' || f.type === 'shadowsocks' || f.type === 'hysteria2' || f.type === 'tuic') && (
              <Field label={t('edit.password')} span={2}>
                <input className="field mono" value={f.password ?? ''} onChange={(e) => set({ password: e.target.value })} />
              </Field>
            )}
            {f.type === 'shadowsocks' && (
              <Field label={t('edit.method')} span={2}>
                <select className="field" value={f.method ?? SS_METHODS[0]} onChange={(e) => set({ method: e.target.value })}>
                  {SS_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            {f.type === 'vmess' && (
              <>
                <Field label={t('edit.cipher')}>
                  <select className="field" value={f.cipher ?? 'auto'} onChange={(e) => set({ cipher: e.target.value })}>
                    {VMESS_CIPHERS.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label={t('edit.alterId')}>
                  <input
                    className="field mono"
                    value={String(f.alterId ?? 0)}
                    onChange={(e) => set({ alterId: Number(e.target.value.replace(/[^\d]/g, '')) || 0 })}
                  />
                </Field>
              </>
            )}
            {f.type === 'vless' && (
              <Field label={t('edit.flow')} span={2}>
                <select className="field" value={f.flow ?? ''} onChange={(e) => set({ flow: e.target.value })}>
                  <option value="">{t('edit.none')}</option>
                  <option value="xtls-rprx-vision">xtls-rprx-vision</option>
                </select>
              </Field>
            )}
            {f.type === 'hysteria2' && (
              <>
                <Field label={t('edit.obfs')}>
                  <select className="field" value={f.obfs ?? ''} onChange={(e) => set({ obfs: e.target.value })}>
                    <option value="">{t('edit.none')}</option>
                    <option value="salamander">salamander</option>
                  </select>
                </Field>
                <Field label={t('edit.obfsPassword')}>
                  <input className="field mono" value={f.obfsPassword ?? ''} onChange={(e) => set({ obfsPassword: e.target.value })} />
                </Field>
                <Field label={t('edit.upMbps')}>
                  <input
                    className="field mono"
                    value={String(f.upMbps ?? '')}
                    onChange={(e) => set({ upMbps: Number(e.target.value.replace(/[^\d]/g, '')) || 0 })}
                  />
                </Field>
                <Field label={t('edit.downMbps')}>
                  <input
                    className="field mono"
                    value={String(f.downMbps ?? '')}
                    onChange={(e) => set({ downMbps: Number(e.target.value.replace(/[^\d]/g, '')) || 0 })}
                  />
                </Field>
              </>
            )}
            {f.type === 'tuic' && (
              <>
                <Field label={t('edit.cc')}>
                  <select className="field" value={f.congestionControl ?? 'bbr'} onChange={(e) => set({ congestionControl: e.target.value })}>
                    {TUIC_CC.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label={t('edit.udpRelay')}>
                  <select className="field" value={f.udpRelayMode ?? 'native'} onChange={(e) => set({ udpRelayMode: e.target.value })}>
                    {UDP_RELAY.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </Field>
              </>
            )}
          </Grid>
        </Sec>

        {(hasTls || isTuicOrHy2) && (
          <Sec title={t('edit.secTls')}>
            <Grid>
              {hasTls && (
                <ToggleField label={t('edit.tls')} on={!!f.tls} onToggle={() => set({ tls: !f.tls })} />
              )}
              {(f.tls || isTuicOrHy2 || f.reality) && (
                <>
                  <Field label={t('edit.sni')} span={2}>
                    <input className="field mono" value={f.sni ?? ''} onChange={(e) => set({ sni: e.target.value })} placeholder={f.server} />
                  </Field>
                  <Field label={t('edit.alpn')} span={2}>
                    <input className="field mono" value={f.alpn ?? ''} onChange={(e) => set({ alpn: e.target.value })} placeholder="h2,http/1.1" />
                  </Field>
                  {hasTls && (
                    <Field label={t('edit.fp')}>
                      <select className="field" value={f.fingerprint ?? ''} onChange={(e) => set({ fingerprint: e.target.value })}>
                        {FPS.map((fp) => (
                          <option key={fp} value={fp}>
                            {fp || t('edit.none')}
                          </option>
                        ))}
                      </select>
                    </Field>
                  )}
                  <ToggleField label={t('edit.insecure')} on={!!f.insecure} onToggle={() => set({ insecure: !f.insecure })} />
                </>
              )}
              {f.type === 'vless' && (
                <ToggleField label={t('edit.reality')} on={!!f.reality} onToggle={() => set({ reality: !f.reality })} />
              )}
              {f.type === 'vless' && f.reality && (
                <>
                  <Field label={t('edit.pbk')} span={2}>
                    <input className="field mono" value={f.publicKey ?? ''} onChange={(e) => set({ publicKey: e.target.value })} />
                  </Field>
                  <Field label={t('edit.sid')} span={2}>
                    <input className="field mono" value={f.shortId ?? ''} onChange={(e) => set({ shortId: e.target.value })} />
                  </Field>
                </>
              )}
            </Grid>
          </Sec>
        )}

        {hasTransport && (
          <Sec title={t('edit.secTransport')}>
            <Grid>
              <Field label={t('edit.network')} span={2}>
                <div className="segment" style={{ width: '100%' }}>
                  {NETWORKS.map((n) => (
                    <button key={n} className={f.network === n ? 'active' : ''} onClick={() => set({ network: n })} style={{ flex: 1 }}>
                      {n.toUpperCase()}
                    </button>
                  ))}
                </div>
              </Field>
              {(f.network === 'ws' || f.network === 'http') && (
                <>
                  <Field label={t('edit.wsPath')}>
                    <input className="field mono" value={f.wsPath ?? ''} onChange={(e) => set({ wsPath: e.target.value })} placeholder="/" />
                  </Field>
                  <Field label={t('edit.wsHost')}>
                    <input className="field mono" value={f.wsHost ?? ''} onChange={(e) => set({ wsHost: e.target.value })} />
                  </Field>
                </>
              )}
              {f.network === 'grpc' && (
                <Field label={t('edit.grpcService')} span={2}>
                  <input className="field mono" value={f.grpcServiceName ?? ''} onChange={(e) => set({ grpcServiceName: e.target.value })} />
                </Field>
              )}
            </Grid>
          </Sec>
        )}

        <div className="modal-actions">
          {canDelete && (
            <button className="btn ghost" style={{ marginRight: 'auto', color: 'var(--bad)' }} onClick={del} disabled={busy}>
              <IconTrash size={15} /> {t('detail.delete')}
            </button>
          )}
          <button className="btn ghost" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button className="btn primary" onClick={save} disabled={busy}>
            {t('edit.save')}
          </button>
        </div>
      </div>
    </div>
  )
}

function Sec({ title, children }: { title: string; children: React.ReactNode }): JSX.Element {
  return (
    <div style={{ marginBottom: 8 }}>
      <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--coral)', margin: '10px 0 8px', letterSpacing: 0.4 }}>{title}</div>
      {children}
    </div>
  )
}

function Grid({ children }: { children: React.ReactNode }): JSX.Element {
  return <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>{children}</div>
}

function Field({ label, span, children }: { label: string; span?: number; children: React.ReactNode }): JSX.Element {
  return (
    <div style={{ gridColumn: span === 2 ? '1 / 3' : undefined }}>
      <label style={{ display: 'block', fontSize: 12, color: 'var(--text-dim)', marginBottom: 5 }}>{label}</label>
      {children}
    </div>
  )
}

function ToggleField({ label, on, onToggle }: { label: string; on: boolean; onToggle: () => void }): JSX.Element {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gridColumn: '1 / 3', padding: '2px 0' }}>
      <label style={{ fontSize: 12.5, color: 'var(--text-dim)' }}>{label}</label>
      <div className={`switch ${on ? 'on' : ''}`} onClick={onToggle} />
    </div>
  )
}
