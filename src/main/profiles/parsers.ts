import { createHash } from 'crypto'
import yaml from 'js-yaml'
import type { ProxyNode, ProxyType } from '@shared/types'

// ---------------------------------------------------------------------------
// Share link + subscription parsers. Every parser produces a sing-box outbound
// object stored on `node.raw`; the config generator embeds these verbatim.
// ---------------------------------------------------------------------------

function stableId(...parts: (string | number | undefined)[]): string {
  return createHash('sha1').update(parts.join('|')).digest('hex').slice(0, 12)
}

/** Base64 (standard or url-safe, padded or not) -> utf8. Returns '' on failure. */
export function b64decode(input: string): string {
  try {
    const s = input.replace(/-/g, '+').replace(/_/g, '/').trim()
    const pad = s.length % 4 ? '='.repeat(4 - (s.length % 4)) : ''
    return Buffer.from(s + pad, 'base64').toString('utf-8')
  } catch {
    return ''
  }
}

/** Heuristic: is this whole blob a base64-encoded list of share links? */
export function looksBase64(text: string): boolean {
  const t = text.trim()
  if (/^[A-Za-z0-9+/_=\-\s]+$/.test(t) && t.length > 24 && !t.includes('://')) {
    const decoded = b64decode(t)
    return decoded.includes('://')
  }
  return false
}

function sanitizeName(name: string | undefined, fallback: string): string {
  const n = (name ?? '').trim()
  return n.length ? n : fallback
}

function tlsBlock(params: URLSearchParams, defaultSni: string): Record<string, unknown> | undefined {
  const security = params.get('security') ?? (params.get('tls') === '1' ? 'tls' : '')
  if (security !== 'tls' && security !== 'reality' && security !== 'xtls') return undefined
  const sni = params.get('sni') || params.get('host') || defaultSni
  const tls: Record<string, unknown> = {
    enabled: true,
    server_name: sni,
    insecure: params.get('allowInsecure') === '1' || params.get('insecure') === '1'
  }
  const alpn = params.get('alpn')
  if (alpn) tls.alpn = alpn.split(',')
  const fp = params.get('fp')
  if (fp) tls.utls = { enabled: true, fingerprint: fp }
  if (security === 'reality') {
    const pbk = params.get('pbk')
    const sid = params.get('sid')
    if (pbk) {
      tls.reality = { enabled: true, public_key: pbk, short_id: sid ?? '' }
      // reality mandates utls
      if (!tls.utls) tls.utls = { enabled: true, fingerprint: fp || 'chrome' }
    }
  }
  return tls
}

function transportBlock(params: URLSearchParams): Record<string, unknown> | undefined {
  const net = params.get('type') ?? 'tcp'
  const host = params.get('host') ?? ''
  const path = params.get('path') ?? ''
  switch (net) {
    case 'ws':
      return {
        type: 'ws',
        path: path || '/',
        ...(host ? { headers: { Host: host } } : {})
      }
    case 'grpc':
      return { type: 'grpc', service_name: params.get('serviceName') ?? path ?? '' }
    case 'http':
    case 'h2':
      return {
        type: 'http',
        ...(host ? { host: host.split(',') } : {}),
        path: path || '/'
      }
    default:
      return undefined
  }
}

// ---- vmess://  (base64 JSON payload) --------------------------------------
function parseVmess(link: string, profileId: string): ProxyNode | null {
  const json = b64decode(link.slice('vmess://'.length))
  if (!json) return null
  let v: any
  try {
    v = JSON.parse(json)
  } catch {
    return null
  }
  const server = String(v.add)
  const port = Number(v.port)
  if (!server || !port) return null
  const raw: Record<string, unknown> = {
    type: 'vmess',
    server,
    server_port: port,
    uuid: String(v.id),
    security: v.scy || 'auto',
    alter_id: Number(v.aid ?? 0)
  }
  const net = v.net ?? 'tcp'
  if (net === 'ws') {
    raw.transport = { type: 'ws', path: v.path || '/', ...(v.host ? { headers: { Host: v.host } } : {}) }
  } else if (net === 'grpc') {
    raw.transport = { type: 'grpc', service_name: v.path ?? '' }
  }
  if (v.tls === 'tls') {
    raw.tls = { enabled: true, server_name: v.sni || v.host || server, insecure: false }
  }
  const name = sanitizeName(v.ps, `${server}:${port}`)
  raw.tag = name
  return {
    id: stableId('vmess', server, port, v.id),
    name,
    type: 'vmess',
    server,
    port,
    profileId,
    raw
  }
}

// ---- generic userinfo@host:port?params#name parser ------------------------
function parseUri(link: string): {
  userinfo: string
  password: string
  host: string
  port: number
  params: URLSearchParams
  name: string
} | null {
  try {
    const url = new URL(link)
    return {
      userinfo: decodeURIComponent(url.username),
      // `tuic://uuid:password@host` — the URL parser splits the credential on
      // the first ':', exposing the second half as url.password.
      password: decodeURIComponent(url.password),
      host: url.hostname,
      port: Number(url.port),
      params: url.searchParams,
      name: decodeURIComponent(url.hash.replace(/^#/, ''))
    }
  } catch {
    return null
  }
}

// ---- vless:// -------------------------------------------------------------
function parseVless(link: string, profileId: string): ProxyNode | null {
  const u = parseUri(link)
  if (!u || !u.host || !u.port) return null
  const raw: Record<string, unknown> = {
    type: 'vless',
    server: u.host,
    server_port: u.port,
    uuid: u.userinfo
  }
  const flow = u.params.get('flow')
  if (flow) raw.flow = flow
  const tls = tlsBlock(u.params, u.host)
  if (tls) raw.tls = tls
  const transport = transportBlock(u.params)
  if (transport) raw.transport = transport
  const name = sanitizeName(u.name, `${u.host}:${u.port}`)
  raw.tag = name
  return {
    id: stableId('vless', u.host, u.port, u.userinfo),
    name,
    type: 'vless',
    server: u.host,
    port: u.port,
    profileId,
    raw
  }
}

// ---- trojan:// -----------------------------------------------------------
function parseTrojan(link: string, profileId: string): ProxyNode | null {
  const u = parseUri(link)
  if (!u || !u.host || !u.port) return null
  const raw: Record<string, unknown> = {
    type: 'trojan',
    server: u.host,
    server_port: u.port,
    password: u.userinfo
  }
  const tls = tlsBlock(u.params, u.host) ?? { enabled: true, server_name: u.host, insecure: false }
  raw.tls = tls
  const transport = transportBlock(u.params)
  if (transport) raw.transport = transport
  const name = sanitizeName(u.name, `${u.host}:${u.port}`)
  raw.tag = name
  return {
    id: stableId('trojan', u.host, u.port, u.userinfo),
    name,
    type: 'trojan',
    server: u.host,
    port: u.port,
    profileId,
    raw
  }
}

// ---- ss://  (both SIP002 and legacy base64 forms) -------------------------
function parseShadowsocks(link: string, profileId: string): ProxyNode | null {
  let rest = link.slice('ss://'.length)
  let name = ''
  const hashIdx = rest.indexOf('#')
  if (hashIdx >= 0) {
    name = decodeURIComponent(rest.slice(hashIdx + 1))
    rest = rest.slice(0, hashIdx)
  }
  let method = ''
  let password = ''
  let host = ''
  let port = 0
  if (rest.includes('@')) {
    // SIP002: ss://base64(method:pass)@host:port  OR  ss://method:pass@host:port
    const atIdx = rest.lastIndexOf('@')
    const cred = rest.slice(0, atIdx)
    const hostPort = rest.slice(atIdx + 1).split('?')[0]
    const decodedCred = cred.includes(':') ? cred : b64decode(cred)
    const ci = decodedCred.indexOf(':')
    method = decodedCred.slice(0, ci)
    password = decodedCred.slice(ci + 1)
    const hp = hostPort.split(':')
    host = hp[0]
    port = Number(hp[1])
  } else {
    // legacy: ss://base64(method:pass@host:port)
    const decoded = b64decode(rest)
    const m = decoded.match(/^(.+?):(.+)@(.+):(\d+)$/)
    if (!m) return null
    method = m[1]
    password = m[2]
    host = m[3]
    port = Number(m[4])
  }
  if (!host || !port || !method) return null
  name = sanitizeName(name, `${host}:${port}`)
  const raw: Record<string, unknown> = {
    type: 'shadowsocks',
    tag: name,
    server: host,
    server_port: port,
    method,
    password
  }
  return {
    id: stableId('ss', host, port, password),
    name,
    type: 'shadowsocks',
    server: host,
    port,
    profileId,
    raw
  }
}

// ---- hysteria2:// / hy2:// ------------------------------------------------
function parseHysteria2(link: string, profileId: string): ProxyNode | null {
  const u = parseUri(link.replace(/^hy2:\/\//, 'hysteria2://'))
  if (!u || !u.host || !u.port) return null
  const raw: Record<string, unknown> = {
    type: 'hysteria2',
    server: u.host,
    server_port: u.port,
    password: u.userinfo,
    tls: {
      enabled: true,
      server_name: u.params.get('sni') || u.host,
      insecure: u.params.get('insecure') === '1'
    }
  }
  const obfs = u.params.get('obfs')
  if (obfs) raw.obfs = { type: obfs, password: u.params.get('obfs-password') ?? '' }
  const name = sanitizeName(u.name, `${u.host}:${u.port}`)
  raw.tag = name
  return {
    id: stableId('hy2', u.host, u.port, u.userinfo),
    name,
    type: 'hysteria2',
    server: u.host,
    port: u.port,
    profileId,
    raw
  }
}

// ---- tuic:// -------------------------------------------------------------
function parseTuic(link: string, profileId: string): ProxyNode | null {
  const u = parseUri(link)
  if (!u || !u.host || !u.port) return null
  // Credential may arrive as url user:password (u.userinfo + u.password) or, for
  // some encoders, as a single `uuid:password` string inside the username.
  const split = u.userinfo.split(':')
  const uuid = split[0]
  const password = u.password || split[1] || ''
  const raw: Record<string, unknown> = {
    type: 'tuic',
    server: u.host,
    server_port: u.port,
    uuid,
    password,
    congestion_control: u.params.get('congestion_control') ?? 'bbr',
    tls: {
      enabled: true,
      server_name: u.params.get('sni') || u.host,
      insecure: u.params.get('allow_insecure') === '1',
      alpn: (u.params.get('alpn') ?? 'h3').split(',')
    }
  }
  const name = sanitizeName(u.name, `${u.host}:${u.port}`)
  raw.tag = name
  return {
    id: stableId('tuic', u.host, u.port, uuid, password),
    name,
    type: 'tuic',
    server: u.host,
    port: u.port,
    profileId,
    raw
  }
}

/** Parse a single share link line into a node, or null if unsupported. */
export function parseLink(link: string, profileId: string): ProxyNode | null {
  const l = link.trim()
  if (l.startsWith('vmess://')) return parseVmess(l, profileId)
  if (l.startsWith('vless://')) return parseVless(l, profileId)
  if (l.startsWith('trojan://')) return parseTrojan(l, profileId)
  if (l.startsWith('ss://')) return parseShadowsocks(l, profileId)
  if (l.startsWith('hysteria2://') || l.startsWith('hy2://')) return parseHysteria2(l, profileId)
  if (l.startsWith('tuic://')) return parseTuic(l, profileId)
  return null
}

/** Parse many lines (already de-base64'd) into nodes; skips unsupported lines. */
export function parseLinks(text: string, profileId: string): ProxyNode[] {
  const out: ProxyNode[] = []
  const seen = new Set<string>()
  for (const line of text.split(/\r?\n/)) {
    const node = parseLink(line, profileId)
    if (node && !seen.has(node.id)) {
      seen.add(node.id)
      out.push(node)
    }
  }
  return out
}

// ---------------------------------------------------------------------------
// Clash YAML -> sing-box outbounds
// ---------------------------------------------------------------------------
function clashProxyToNode(p: any, profileId: string): ProxyNode | null {
  const server = String(p.server)
  const port = Number(p.port)
  const name = sanitizeName(p.name, `${server}:${port}`)
  if (!server || !port) return null
  let type: ProxyType
  const raw: Record<string, unknown> = { tag: name, server, server_port: port }
  switch (p.type) {
    case 'vmess':
      type = 'vmess'
      Object.assign(raw, {
        type: 'vmess',
        uuid: p.uuid,
        alter_id: Number(p.alterId ?? 0),
        security: p.cipher ?? 'auto'
      })
      if (p.network === 'ws')
        raw.transport = {
          type: 'ws',
          path: p['ws-opts']?.path ?? p['ws-path'] ?? '/',
          ...(p['ws-opts']?.headers?.Host ? { headers: { Host: p['ws-opts'].headers.Host } } : {})
        }
      if (p.tls) raw.tls = { enabled: true, server_name: p.servername ?? p.sni ?? server, insecure: !!p['skip-cert-verify'] }
      break
    case 'vless':
      type = 'vless'
      Object.assign(raw, { type: 'vless', uuid: p.uuid })
      if (p.flow) raw.flow = p.flow
      if (p.tls) {
        const tls: any = { enabled: true, server_name: p.servername ?? p.sni ?? server, insecure: !!p['skip-cert-verify'] }
        if (p['reality-opts']) {
          tls.reality = { enabled: true, public_key: p['reality-opts']['public-key'], short_id: p['reality-opts']['short-id'] ?? '' }
          tls.utls = { enabled: true, fingerprint: p['client-fingerprint'] ?? 'chrome' }
        }
        raw.tls = tls
      }
      if (p.network === 'ws')
        raw.transport = { type: 'ws', path: p['ws-opts']?.path ?? '/', ...(p['ws-opts']?.headers?.Host ? { headers: { Host: p['ws-opts'].headers.Host } } : {}) }
      if (p.network === 'grpc') raw.transport = { type: 'grpc', service_name: p['grpc-opts']?.['grpc-service-name'] ?? '' }
      break
    case 'trojan':
      type = 'trojan'
      Object.assign(raw, {
        type: 'trojan',
        password: p.password,
        tls: { enabled: true, server_name: p.sni ?? p.servername ?? server, insecure: !!p['skip-cert-verify'] }
      })
      if (p.network === 'ws')
        raw.transport = { type: 'ws', path: p['ws-opts']?.path ?? '/', ...(p['ws-opts']?.headers?.Host ? { headers: { Host: p['ws-opts'].headers.Host } } : {}) }
      break
    case 'ss':
      type = 'shadowsocks'
      Object.assign(raw, { type: 'shadowsocks', method: p.cipher, password: p.password })
      break
    case 'hysteria2':
      type = 'hysteria2'
      Object.assign(raw, {
        type: 'hysteria2',
        password: p.password ?? p.auth,
        tls: { enabled: true, server_name: p.sni ?? server, insecure: !!p['skip-cert-verify'] }
      })
      break
    case 'tuic':
      type = 'tuic'
      Object.assign(raw, {
        type: 'tuic',
        uuid: p.uuid,
        password: p.password,
        congestion_control: p['congestion-controller'] ?? 'bbr',
        tls: { enabled: true, server_name: p.sni ?? server, insecure: !!p['skip-cert-verify'], alpn: p.alpn ?? ['h3'] }
      })
      break
    default:
      return null
  }
  return { id: stableId(p.type, server, port, name), name, type, server, port, profileId, raw }
}

/** Parse a clash-style YAML config into nodes. */
export function parseClashYaml(text: string, profileId: string): ProxyNode[] {
  let doc: any
  try {
    doc = yaml.load(text)
  } catch {
    return []
  }
  const proxies = doc?.proxies
  if (!Array.isArray(proxies)) return []
  const out: ProxyNode[] = []
  const seen = new Set<string>()
  for (const p of proxies) {
    const node = clashProxyToNode(p, profileId)
    if (node && !seen.has(node.id)) {
      seen.add(node.id)
      out.push(node)
    }
  }
  return out
}

/**
 * Auto-detect the format of raw subscription content and parse into nodes.
 * Handles: base64 blob, plain share links, clash yaml.
 */
export function parseContent(text: string, profileId: string): ProxyNode[] {
  const t = text.trim()
  if (!t) return []
  // clash yaml
  if (t.includes('proxies:') && (t.includes('\n') || t.startsWith('proxies:'))) {
    const nodes = parseClashYaml(t, profileId)
    if (nodes.length) return nodes
  }
  // base64 blob
  if (looksBase64(t)) {
    return parseLinks(b64decode(t), profileId)
  }
  // plain links
  return parseLinks(t, profileId)
}
