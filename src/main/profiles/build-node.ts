import { createHash } from 'crypto'
import type { NodeFormInput, ProxyNode } from '@shared/types'

/**
 * Build a sing-box outbound + ProxyNode from the manual node editor form (P2-4).
 * The produced `raw` object mirrors the shapes emitted by the share-link parsers
 * so generated configs are byte-for-byte compatible with imported nodes.
 */

function stableId(...parts: (string | number | undefined)[]): string {
  return createHash('sha1').update(parts.join('|')).digest('hex').slice(0, 12)
}

/** Build the TLS block shared by vless/trojan/… from the form. */
function buildTls(f: NodeFormInput): Record<string, unknown> | undefined {
  if (!f.tls && !f.reality) return undefined
  const tls: Record<string, unknown> = {
    enabled: true,
    server_name: (f.sni || f.server || '').trim(),
    insecure: !!f.insecure
  }
  const alpn = f.alpn?.trim()
  if (alpn) tls.alpn = alpn.split(',').map((s) => s.trim()).filter(Boolean)
  if (f.fingerprint) tls.utls = { enabled: true, fingerprint: f.fingerprint }
  if (f.reality && f.publicKey?.trim()) {
    tls.reality = { enabled: true, public_key: f.publicKey.trim(), short_id: f.shortId?.trim() ?? '' }
    // reality mandates utls
    if (!tls.utls) tls.utls = { enabled: true, fingerprint: f.fingerprint || 'chrome' }
  }
  return tls
}

/** Build the transport block (ws / grpc / http) from the form. */
function buildTransport(f: NodeFormInput): Record<string, unknown> | undefined {
  switch (f.network) {
    case 'ws':
      return {
        type: 'ws',
        path: f.wsPath?.trim() || '/',
        ...(f.wsHost?.trim() ? { headers: { Host: f.wsHost.trim() } } : {})
      }
    case 'grpc':
      return { type: 'grpc', service_name: f.grpcServiceName?.trim() ?? '' }
    case 'http':
      return {
        type: 'http',
        ...(f.wsHost?.trim() ? { host: f.wsHost.trim().split(',') } : {}),
        path: f.wsPath?.trim() || '/'
      }
    default:
      return undefined
  }
}

/** Convert the editor form into a stored ProxyNode. Throws on invalid input. */
export function buildNode(input: NodeFormInput, profileId: string): ProxyNode {
  const name = (input.name || '').trim() || `${input.server}:${input.port}`
  const server = (input.server || '').trim()
  const port = Number(input.port)
  if (!server) throw new Error('服务器地址不能为空')
  if (!port || port < 1 || port > 65535) throw new Error('端口无效')

  const raw: Record<string, unknown> = { type: input.type, tag: name, server, server_port: port }
  let idSeed: string | number | undefined = ''

  switch (input.type) {
    case 'vmess': {
      if (!input.uuid?.trim()) throw new Error('VMess 需要 UUID')
      raw.uuid = input.uuid.trim()
      raw.security = input.cipher || 'auto'
      raw.alter_id = Number(input.alterId ?? 0)
      const tls = buildTls(input)
      if (tls) raw.tls = tls
      const tr = buildTransport(input)
      if (tr) raw.transport = tr
      idSeed = input.uuid
      break
    }
    case 'vless': {
      if (!input.uuid?.trim()) throw new Error('VLESS 需要 UUID')
      raw.uuid = input.uuid.trim()
      if (input.flow?.trim()) raw.flow = input.flow.trim()
      const tls = buildTls(input)
      if (tls) raw.tls = tls
      const tr = buildTransport(input)
      if (tr) raw.transport = tr
      idSeed = input.uuid
      break
    }
    case 'trojan': {
      if (!input.password?.trim()) throw new Error('Trojan 需要密码')
      raw.password = input.password.trim()
      raw.tls = buildTls(input) ?? { enabled: true, server_name: input.sni || server, insecure: !!input.insecure }
      const tr = buildTransport(input)
      if (tr) raw.transport = tr
      idSeed = input.password
      break
    }
    case 'shadowsocks': {
      if (!input.method?.trim()) throw new Error('Shadowsocks 需要加密方式')
      if (!input.password?.trim()) throw new Error('Shadowsocks 需要密码')
      raw.method = input.method.trim()
      raw.password = input.password.trim()
      idSeed = input.password
      break
    }
    case 'hysteria2': {
      if (!input.password?.trim()) throw new Error('Hysteria2 需要密码')
      raw.password = input.password.trim()
      raw.tls = { enabled: true, server_name: input.sni || server, insecure: !!input.insecure }
      if (input.alpn?.trim()) (raw.tls as any).alpn = input.alpn.split(',').map((s) => s.trim()).filter(Boolean)
      if (input.obfs?.trim()) raw.obfs = { type: input.obfs.trim(), password: input.obfsPassword?.trim() ?? '' }
      if (input.upMbps && input.upMbps > 0) raw.up_mbps = Number(input.upMbps)
      if (input.downMbps && input.downMbps > 0) raw.down_mbps = Number(input.downMbps)
      idSeed = input.password
      break
    }
    case 'tuic': {
      if (!input.uuid?.trim()) throw new Error('TUIC 需要 UUID')
      raw.uuid = input.uuid.trim()
      raw.password = input.password?.trim() ?? ''
      raw.congestion_control = input.congestionControl || 'bbr'
      if (input.udpRelayMode) raw.udp_relay_mode = input.udpRelayMode
      raw.tls = {
        enabled: true,
        server_name: input.sni || server,
        insecure: !!input.insecure,
        alpn: (input.alpn?.trim() || 'h3').split(',').map((s) => s.trim()).filter(Boolean)
      }
      idSeed = input.uuid
      break
    }
    default:
      throw new Error(`不支持手工编辑的协议：${input.type}`)
  }

  const id = input.id?.trim() || stableId('manual', input.type, server, port, idSeed, name)
  return { id, name, type: input.type, server, port, profileId, raw }
}
