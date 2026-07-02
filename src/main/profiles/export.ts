import type { ProxyNode } from '@shared/types'

/**
 * Serialise a stored ProxyNode back into a share link (P2-5). This is the
 * inverse of the parsers in `parsers.ts`, so `parseLink(nodeToShareLink(n))`
 * round-trips to an equivalent node. Reads from the sing-box `raw` outbound.
 */

function b64encode(s: string): string {
  return Buffer.from(s, 'utf-8').toString('base64')
}

function tlsFrom(raw: any): {
  security?: string
  sni?: string
  alpn?: string
  fp?: string
  pbk?: string
  sid?: string
  insecure?: boolean
} {
  const tls = raw.tls
  if (!tls?.enabled) return {}
  const out: ReturnType<typeof tlsFrom> = {
    security: tls.reality?.enabled ? 'reality' : 'tls',
    sni: tls.server_name,
    insecure: !!tls.insecure
  }
  if (Array.isArray(tls.alpn)) out.alpn = tls.alpn.join(',')
  if (tls.utls?.fingerprint) out.fp = tls.utls.fingerprint
  if (tls.reality?.enabled) {
    out.pbk = tls.reality.public_key
    out.sid = tls.reality.short_id
  }
  return out
}

function transportParams(raw: any, p: URLSearchParams): void {
  const tr = raw.transport
  if (!tr) {
    p.set('type', 'tcp')
    return
  }
  if (tr.type === 'ws') {
    p.set('type', 'ws')
    if (tr.path) p.set('path', tr.path)
    const host = tr.headers?.Host ?? tr.headers?.host
    if (host) p.set('host', host)
  } else if (tr.type === 'grpc') {
    p.set('type', 'grpc')
    if (tr.service_name) p.set('serviceName', tr.service_name)
  } else if (tr.type === 'http') {
    p.set('type', 'http')
    if (tr.path) p.set('path', tr.path)
    if (Array.isArray(tr.host) && tr.host.length) p.set('host', tr.host.join(','))
  } else {
    p.set('type', String(tr.type))
  }
}

export function nodeToShareLink(node: ProxyNode): string {
  const raw: any = node.raw
  const server = raw.server ?? node.server
  const port = raw.server_port ?? node.port
  const name = encodeURIComponent(node.name)

  switch (node.type) {
    case 'vmess': {
      const tr = raw.transport
      const v = {
        v: '2',
        ps: node.name,
        add: server,
        port: String(port),
        id: raw.uuid,
        aid: String(raw.alter_id ?? 0),
        scy: raw.security ?? 'auto',
        net: tr?.type ?? 'tcp',
        type: 'none',
        host: tr?.headers?.Host ?? '',
        path: tr?.path ?? (tr?.type === 'grpc' ? tr?.service_name : '') ?? '',
        tls: raw.tls?.enabled ? 'tls' : '',
        sni: raw.tls?.server_name ?? ''
      }
      return 'vmess://' + b64encode(JSON.stringify(v))
    }
    case 'vless': {
      const p = new URLSearchParams()
      const t = tlsFrom(raw)
      if (t.security) p.set('security', t.security)
      if (t.sni) p.set('sni', t.sni)
      if (t.alpn) p.set('alpn', t.alpn)
      if (t.fp) p.set('fp', t.fp)
      if (t.pbk) p.set('pbk', t.pbk)
      if (t.sid) p.set('sid', t.sid)
      if (t.insecure) p.set('allowInsecure', '1')
      if (raw.flow) p.set('flow', raw.flow)
      transportParams(raw, p)
      return `vless://${raw.uuid}@${server}:${port}?${p.toString()}#${name}`
    }
    case 'trojan': {
      const p = new URLSearchParams()
      const t = tlsFrom(raw)
      if (t.sni) p.set('sni', t.sni)
      if (t.alpn) p.set('alpn', t.alpn)
      if (t.fp) p.set('fp', t.fp)
      if (t.insecure) p.set('allowInsecure', '1')
      transportParams(raw, p)
      return `trojan://${encodeURIComponent(raw.password)}@${server}:${port}?${p.toString()}#${name}`
    }
    case 'shadowsocks': {
      const cred = b64encode(`${raw.method}:${raw.password}`)
      return `ss://${cred}@${server}:${port}#${name}`
    }
    case 'hysteria2': {
      const p = new URLSearchParams()
      if (raw.tls?.server_name) p.set('sni', raw.tls.server_name)
      if (raw.tls?.insecure) p.set('insecure', '1')
      if (raw.obfs?.type) {
        p.set('obfs', raw.obfs.type)
        if (raw.obfs.password) p.set('obfs-password', raw.obfs.password)
      }
      return `hysteria2://${encodeURIComponent(raw.password)}@${server}:${port}?${p.toString()}#${name}`
    }
    case 'tuic': {
      const p = new URLSearchParams()
      if (raw.congestion_control) p.set('congestion_control', raw.congestion_control)
      if (raw.tls?.server_name) p.set('sni', raw.tls.server_name)
      if (Array.isArray(raw.tls?.alpn)) p.set('alpn', raw.tls.alpn.join(','))
      if (raw.udp_relay_mode) p.set('udp_relay_mode', raw.udp_relay_mode)
      if (raw.tls?.insecure) p.set('allow_insecure', '1')
      const cred = `${raw.uuid}:${encodeURIComponent(raw.password ?? '')}`
      return `tuic://${cred}@${server}:${port}?${p.toString()}#${name}`
    }
    default:
      throw new Error(`不支持导出的协议：${node.type}`)
  }
}
