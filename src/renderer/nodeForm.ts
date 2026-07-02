import type { NodeFormInput, ProxyNode } from '@shared/types'

/**
 * Reconstruct the manual-editor form from a stored node's sing-box `raw`
 * outbound (P2-4). The inverse of the main-process `buildNode`, used to prefill
 * the editor when cloning/editing an existing node.
 */
export function formFromNode(n: ProxyNode): NodeFormInput {
  const raw = n.raw as any
  const f: NodeFormInput = { id: n.id, name: n.name, type: n.type, server: n.server, port: n.port }

  const tls = raw.tls
  if (tls?.enabled) {
    f.tls = true
    f.sni = tls.server_name
    f.insecure = !!tls.insecure
    if (Array.isArray(tls.alpn)) f.alpn = tls.alpn.join(',')
    if (tls.utls?.fingerprint) f.fingerprint = tls.utls.fingerprint
    if (tls.reality?.enabled) {
      f.reality = true
      f.publicKey = tls.reality.public_key
      f.shortId = tls.reality.short_id
    }
  }

  const tr = raw.transport
  if (tr?.type === 'ws') {
    f.network = 'ws'
    f.wsPath = tr.path
    f.wsHost = tr.headers?.Host ?? tr.headers?.host
  } else if (tr?.type === 'grpc') {
    f.network = 'grpc'
    f.grpcServiceName = tr.service_name
  } else if (tr?.type === 'http') {
    f.network = 'http'
    f.wsPath = tr.path
    f.wsHost = Array.isArray(tr.host) ? tr.host.join(',') : tr.host
  } else {
    f.network = 'tcp'
  }

  switch (n.type) {
    case 'vmess':
      f.uuid = raw.uuid
      f.cipher = raw.security
      f.alterId = raw.alter_id
      break
    case 'vless':
      f.uuid = raw.uuid
      f.flow = raw.flow
      break
    case 'trojan':
      f.password = raw.password
      break
    case 'shadowsocks':
      f.method = raw.method
      f.password = raw.password
      break
    case 'hysteria2':
      f.password = raw.password
      f.obfs = raw.obfs?.type
      f.obfsPassword = raw.obfs?.password
      f.upMbps = raw.up_mbps
      f.downMbps = raw.down_mbps
      break
    case 'tuic':
      f.uuid = raw.uuid
      f.password = raw.password
      f.congestionControl = raw.congestion_control
      f.udpRelayMode = raw.udp_relay_mode
      break
  }
  return f
}

/** A blank form for a new node of the given protocol. */
export function blankForm(type: NodeFormInput['type'] = 'vless'): NodeFormInput {
  return { name: '', type, server: '', port: 443, network: 'tcp', tls: type !== 'shadowsocks' && type !== 'vmess' }
}
