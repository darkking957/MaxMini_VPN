import { describe, it, expect } from 'vitest'
import { buildConfig, clashModeValue } from '../src/main/core/config-gen'
import { DEFAULT_SETTINGS, TAGS } from '@shared/constants'
import type { AppRule, AppSettings, CustomRule, ProxyNode } from '@shared/types'

const settings = (patch: Partial<AppSettings> = {}): AppSettings => ({ ...DEFAULT_SETTINGS, ...patch })

const node = (name: string, server = '1.1.1.1', port = 443): ProxyNode => ({
  id: name,
  name,
  type: 'trojan',
  server,
  port,
  profileId: 'p',
  raw: { type: 'trojan', tag: name, server, server_port: port, password: 'x' }
})

/** Find an outbound by tag in a generated config. */
const outbound = (cfg: any, tag: string): any => cfg.outbounds.find((o: any) => o.tag === tag)
const ruleIndex = (cfg: any, pred: (r: any) => boolean): number => cfg.route.rules.findIndex(pred)

describe('buildConfig — top-level shape', () => {
  const cfg: any = buildConfig([node('A'), node('B', '2.2.2.2')], settings())

  it('emits the core sing-box sections', () => {
    for (const key of ['log', 'dns', 'inbounds', 'outbounds', 'route', 'experimental']) {
      expect(cfg[key], key).toBeTruthy()
    }
  })

  it('honours the configured log level', () => {
    expect(cfg.log.level).toBe(DEFAULT_SETTINGS.logLevel)
  })
})

describe('buildConfig — outbounds', () => {
  const nodes = [node('A'), node('B', '2.2.2.2')]
  const cfg: any = buildConfig(nodes, settings())

  it('builds a PROXY selector over AUTO + every node', () => {
    const sel = outbound(cfg, TAGS.proxy)
    expect(sel.type).toBe('selector')
    expect(sel.outbounds).toEqual([TAGS.auto, 'A', 'B'])
    expect(sel.default).toBe(TAGS.auto)
  })

  it('builds an AUTO urltest using the test URL', () => {
    const auto = outbound(cfg, TAGS.auto)
    expect(auto.type).toBe('urltest')
    expect(auto.outbounds).toEqual(['A', 'B'])
    expect(auto.url).toBe(DEFAULT_SETTINGS.testUrl)
  })

  it('embeds every node raw + the DIRECT/BLOCK/dns outbounds', () => {
    expect(outbound(cfg, 'A')).toMatchObject({ type: 'trojan', server: '1.1.1.1' })
    expect(outbound(cfg, TAGS.direct).type).toBe('direct')
    expect(outbound(cfg, TAGS.block).type).toBe('block')
    expect(outbound(cfg, TAGS.dns).type).toBe('dns')
  })

  it('pins the selector default to a valid selectedTag, else AUTO', () => {
    expect((buildConfig(nodes, settings(), 'B') as any).outbounds.find((o: any) => o.tag === TAGS.proxy).default).toBe('B')
    expect((buildConfig(nodes, settings(), 'nope') as any).outbounds.find((o: any) => o.tag === TAGS.proxy).default).toBe(
      TAGS.auto
    )
  })

  it('falls back AUTO to DIRECT when there are no nodes', () => {
    const empty: any = buildConfig([], settings())
    expect(outbound(empty, TAGS.auto).outbounds).toEqual([TAGS.direct])
  })
})

describe('buildConfig — inbounds', () => {
  it('binds loopback by default and 0.0.0.0 when allowLan', () => {
    const mixed = (s: AppSettings) => (buildConfig([node('A')], s) as any).inbounds.find((i: any) => i.type === 'mixed')
    expect(mixed(settings()).listen).toBe('127.0.0.1')
    expect(mixed(settings()).listen_port).toBe(DEFAULT_SETTINGS.mixedPort)
    expect(mixed(settings({ allowLan: true })).listen).toBe('0.0.0.0')
  })

  it('adds a TUN inbound only when tunEnabled', () => {
    const has = (s: AppSettings) => (buildConfig([node('A')], s) as any).inbounds.some((i: any) => i.type === 'tun')
    expect(has(settings())).toBe(false)
    expect(has(settings({ tunEnabled: true }))).toBe(true)
  })
})

describe('buildConfig — routing', () => {
  it('routes to PROXY by default and injects the geo rule-sets', () => {
    const cfg: any = buildConfig([node('A')], settings())
    expect(cfg.route.final).toBe(TAGS.proxy)
    const tags = cfg.route.rule_set.map((r: any) => r.tag)
    expect(tags).toEqual(expect.arrayContaining(['geosite-cn', 'geoip-cn', 'geosite-ads']))
  })

  it('gives every remote rule-set a periodic update_interval (so geo data refreshes)', () => {
    const custom: CustomRule[] = [{ id: '1', type: 'geoip', value: 'us', outbound: 'PROXY', enabled: true }]
    const cfg: any = buildConfig([node('A')], settings(), null, custom)
    const remotes = cfg.route.rule_set.filter((r: any) => r.type === 'remote')
    expect(remotes.length).toBeGreaterThanOrEqual(4) // 3 built-in + 1 custom
    for (const r of remotes) expect(typeof r.update_interval).toBe('string')
    // built-in and user-referenced sets alike
    expect(cfg.route.rule_set.find((r: any) => r.tag === 'geosite-cn').update_interval).toBeTruthy()
    expect(cfg.route.rule_set.find((r: any) => r.tag === 'geoip-us').update_interval).toBeTruthy()
  })

  it('injects custom rules ahead of the built-in geo rules', () => {
    const custom: CustomRule[] = [{ id: '1', type: 'domain-suffix', value: 'openai.com', outbound: 'PROXY', enabled: true }]
    const cfg: any = buildConfig([node('A')], settings(), null, custom)
    const customIdx = ruleIndex(cfg, (r) => Array.isArray(r.domain_suffix) && r.domain_suffix.includes('openai.com'))
    const geoIdx = ruleIndex(cfg, (r) => r.rule_set === 'geosite-cn')
    expect(customIdx).toBeGreaterThanOrEqual(0)
    expect(customIdx).toBeLessThan(geoIdx)
    expect(cfg.route.rules[customIdx].outbound).toBe('PROXY')
  })

  it('adds a remote rule_set for a geosite custom rule', () => {
    const custom: CustomRule[] = [{ id: '1', type: 'geosite', value: 'netflix', outbound: 'PROXY', enabled: true }]
    const cfg: any = buildConfig([node('A')], settings(), null, custom)
    expect(cfg.route.rules.some((r: any) => r.rule_set === 'geosite-netflix')).toBe(true)
    const set = cfg.route.rule_set.find((r: any) => r.tag === 'geosite-netflix')
    expect(set).toMatchObject({ type: 'remote', format: 'binary', download_detour: TAGS.direct })
    expect(set.url).toContain('geosite-netflix.srs')
  })

  it('skips disabled and empty custom rules', () => {
    const custom: CustomRule[] = [
      { id: '1', type: 'domain', value: 'a.com', outbound: 'DIRECT', enabled: false },
      { id: '2', type: 'domain', value: '   ', outbound: 'DIRECT', enabled: true }
    ]
    const cfg: any = buildConfig([node('A')], settings(), null, custom)
    expect(cfg.route.rules.some((r: any) => Array.isArray(r.domain) && r.domain.includes('a.com'))).toBe(false)
  })

  it('groups app rules by (match, outbound) and puts them before custom/geo rules', () => {
    const appRules: AppRule[] = [
      { id: '1', match: 'name', value: 'chrome.exe', outbound: 'PROXY', enabled: true },
      { id: '2', match: 'name', value: 'firefox.exe', outbound: 'PROXY', enabled: true },
      { id: '3', match: 'path', value: 'C:/x.exe', outbound: 'DIRECT', enabled: true }
    ]
    const cfg: any = buildConfig([node('A')], settings(), null, [], appRules)
    const grouped = cfg.route.rules.find((r: any) => Array.isArray(r.process_name) && r.process_name.includes('chrome.exe'))
    expect(grouped.process_name).toEqual(['chrome.exe', 'firefox.exe'])
    expect(grouped.outbound).toBe('PROXY')
    expect(cfg.route.rules.some((r: any) => Array.isArray(r.process_path) && r.process_path.includes('C:/x.exe'))).toBe(true)
  })
})

describe('buildConfig — leak protection (WebRTC / IPv6)', () => {
  it('blocks all IPv6 and forces ipv4-only DNS when enabled (default)', () => {
    const cfg: any = buildConfig([node('A')], settings())
    expect(cfg.dns.strategy).toBe('ipv4_only')
    const v6 = cfg.route.rules.find((r: any) => r.ip_version === 6)
    expect(v6).toMatchObject({ ip_version: 6, outbound: TAGS.block })
    // must sit after the private-IP direct rule so LAN/link-local still works
    const privIdx = ruleIndex(cfg, (r) => r.ip_is_private === true)
    const v6Idx = ruleIndex(cfg, (r) => r.ip_version === 6)
    expect(v6Idx).toBeGreaterThan(privIdx)
  })

  it('leaves IPv6 reachable and softens DNS when disabled', () => {
    const cfg: any = buildConfig([node('A')], settings({ leakProtection: false }))
    expect(cfg.dns.strategy).toBe('prefer_ipv4')
    expect(cfg.route.rules.some((r: any) => r.ip_version === 6)).toBe(false)
  })

  it('still keeps the TUN inet6 address so native IPv6 is captured then blocked, not leaked', () => {
    const cfg: any = buildConfig([node('A')], settings({ tunEnabled: true }))
    const tun = cfg.inbounds.find((i: any) => i.type === 'tun')
    expect(tun.inet6_address).toBeTruthy()
    expect(cfg.route.rules.some((r: any) => r.ip_version === 6 && r.outbound === TAGS.block)).toBe(true)
  })
})

describe('buildConfig — experimental / clash_api', () => {
  it('wires the controller port and capitalised default mode', () => {
    const cfg: any = buildConfig([node('A')], settings({ controllerPort: 9091, mode: 'global' }))
    expect(cfg.experimental.clash_api.external_controller).toBe('127.0.0.1:9091')
    expect(cfg.experimental.clash_api.default_mode).toBe('Global')
    expect(cfg.experimental.cache_file.enabled).toBe(true)
  })

  it('bakes the control-plane secret when one is passed', () => {
    const cfg: any = buildConfig([node('A')], settings(), null, [], [], 'deadbeef')
    expect(cfg.experimental.clash_api.secret).toBe('deadbeef')
  })

  it('omits the secret key entirely when none is given (legacy open mode)', () => {
    const cfg: any = buildConfig([node('A')], settings())
    expect('secret' in cfg.experimental.clash_api).toBe(false)
  })
})

describe('buildConfig — TLS fingerprint mimicry (anti-DPI)', () => {
  // a plain-TLS vless node with no uTLS of its own
  const tlsNode = (): ProxyNode => ({
    id: 'v',
    name: 'V',
    type: 'vless',
    server: 'ex.com',
    port: 443,
    profileId: 'p',
    raw: { type: 'vless', tag: 'V', server: 'ex.com', server_port: 443, uuid: 'u', tls: { enabled: true, server_name: 'ex.com' } }
  })

  it('injects a chrome uTLS fingerprint by default', () => {
    const cfg: any = buildConfig([tlsNode()], settings())
    const out = cfg.outbounds.find((o: any) => o.tag === 'V')
    expect(out.tls.utls).toEqual({ enabled: true, fingerprint: 'chrome' })
  })

  it('honours the chosen fingerprint', () => {
    const cfg: any = buildConfig([tlsNode()], settings({ tlsFingerprint: 'firefox' }))
    expect(cfg.outbounds.find((o: any) => o.tag === 'V').tls.utls.fingerprint).toBe('firefox')
  })

  it('leaves TLS untouched when set to off', () => {
    const cfg: any = buildConfig([tlsNode()], settings({ tlsFingerprint: 'off' }))
    expect(cfg.outbounds.find((o: any) => o.tag === 'V').tls.utls).toBeUndefined()
  })

  it('never overrides a fingerprint the node already carries (e.g. Reality)', () => {
    const n = tlsNode()
    ;(n.raw.tls as any).utls = { enabled: true, fingerprint: 'safari' }
    ;(n.raw.tls as any).reality = { enabled: true, public_key: 'k' }
    const cfg: any = buildConfig([n], settings({ tlsFingerprint: 'firefox' }))
    expect(cfg.outbounds.find((o: any) => o.tag === 'V').tls.utls.fingerprint).toBe('safari')
  })

  it('does not mutate the caller-owned node.raw', () => {
    const n = tlsNode()
    buildConfig([n], settings())
    expect((n.raw.tls as any).utls).toBeUndefined()
  })

  it('skips protocols whose TLS takes no uTLS (hysteria2 QUIC)', () => {
    const hy: ProxyNode = {
      id: 'h', name: 'H', type: 'hysteria2', server: 'ex.com', port: 443, profileId: 'p',
      raw: { type: 'hysteria2', tag: 'H', server: 'ex.com', server_port: 443, password: 'x', tls: { enabled: true, server_name: 'ex.com' } }
    }
    const cfg: any = buildConfig([hy], settings())
    expect((cfg.outbounds.find((o: any) => o.tag === 'H').tls as any).utls).toBeUndefined()
  })
})

describe('buildConfig — dns', () => {
  it('uses the configured remote/direct resolvers with detours', () => {
    const cfg: any = buildConfig([node('A')], settings({ remoteDns: 'tls://8.8.8.8', directDns: '119.29.29.29' }))
    const remote = cfg.dns.servers.find((s: any) => s.tag === 'dns-remote')
    const direct = cfg.dns.servers.find((s: any) => s.tag === 'dns-direct')
    expect(remote).toMatchObject({ address: 'tls://8.8.8.8', detour: TAGS.proxy })
    expect(direct).toMatchObject({ address: '119.29.29.29', detour: TAGS.direct })
  })
})

describe('clashModeValue', () => {
  it('capitalises the app mode for the clash api', () => {
    expect(clashModeValue('rule')).toBe('Rule')
    expect(clashModeValue('global')).toBe('Global')
    expect(clashModeValue('direct')).toBe('Direct')
  })
})
