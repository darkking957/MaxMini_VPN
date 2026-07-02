import type { AppRule, AppSettings, CustomRule, ProxyNode } from '@shared/types'
import { TAGS, RULE_SETS, RULE_SET_BASE, RULE_SET_UPDATE_INTERVAL } from '@shared/constants'
import { cacheDbPath } from './paths'

/**
 * A remote rule-set definition with a periodic refresh interval so the geo data
 * (CN / ads / geoip) stays current instead of being cached once forever. The
 * refresh is persisted through `experimental.cache_file`.
 */
function remoteRuleSet(tag: string, url: string): Record<string, unknown> {
  return {
    type: 'remote',
    tag,
    format: 'binary',
    url,
    download_detour: TAGS.direct,
    update_interval: RULE_SET_UPDATE_INTERVAL
  }
}

/**
 * Translate the user's custom rules (P1-1) into sing-box route rules + any
 * rule-sets they reference. Disabled/empty rules are skipped. `geosite`/`geoip`
 * rules resolve to a remote rule-set download; `seenSets` seeds the built-in
 * rule-set tags so a user rule never emits a duplicate rule_set definition.
 */
function buildCustomRules(customRules: CustomRule[]): {
  rules: Record<string, unknown>[]
  ruleSets: Record<string, unknown>[]
} {
  const rules: Record<string, unknown>[] = []
  const ruleSets: Record<string, unknown>[] = []
  const seenSets = new Set(['geosite-cn', 'geoip-cn', 'geosite-ads'])

  for (const r of customRules) {
    if (r.enabled === false) continue
    const value = r.value.trim()
    if (!value) continue
    const outbound = r.outbound // 'PROXY' | 'DIRECT' | 'BLOCK' === sing-box tags

    switch (r.type) {
      case 'domain':
        rules.push({ domain: [value], outbound })
        break
      case 'domain-suffix':
        rules.push({ domain_suffix: [value], outbound })
        break
      case 'domain-keyword':
        rules.push({ domain_keyword: [value], outbound })
        break
      case 'ip-cidr':
        rules.push({ ip_cidr: [value], outbound })
        break
      case 'process':
        rules.push({ process_name: [value], outbound })
        break
      case 'geosite': {
        const tag = `geosite-${value}`
        rules.push({ rule_set: tag, outbound })
        if (!seenSets.has(tag)) {
          seenSets.add(tag)
          ruleSets.push(remoteRuleSet(tag, `${RULE_SET_BASE.geosite}${value}.srs`))
        }
        break
      }
      case 'geoip': {
        const tag = `geoip-${value}`
        rules.push({ rule_set: tag, outbound })
        if (!seenSets.has(tag)) {
          seenSets.add(tag)
          ruleSets.push(remoteRuleSet(tag, `${RULE_SET_BASE.geoip}${value}.srs`))
        }
        break
      }
    }
  }
  return { rules, ruleSets }
}

/**
 * Translate per-application rules (P2-2) into sing-box `process_name` /
 * `process_path` route rules. Enabled rules are grouped by (match, outbound) so
 * many processes going to the same outbound collapse into one route rule.
 */
function buildAppRules(appRules: AppRule[]): Record<string, unknown>[] {
  const groups = new Map<string, { field: 'process_name' | 'process_path'; outbound: string; values: string[] }>()
  for (const r of appRules) {
    if (r.enabled === false) continue
    const value = r.value.trim()
    if (!value) continue
    const field = r.match === 'path' ? 'process_path' : 'process_name'
    const key = `${field}|${r.outbound}`
    const g = groups.get(key) ?? { field, outbound: r.outbound, values: [] }
    if (!g.values.includes(value)) g.values.push(value)
    groups.set(key, g)
  }
  return [...groups.values()].map((g) => ({ [g.field]: g.values, outbound: g.outbound }))
}

/**
 * Build a complete sing-box configuration object from the active nodes and app
 * settings. Targets sing-box 1.9.x config schema.
 *
 * Global / Rule / Direct modes are implemented through sing-box `clash_mode`
 * route + dns rules so the mode can be flipped live via the clash_api without
 * regenerating the whole config.
 */
export function buildConfig(
  nodes: ProxyNode[],
  settings: AppSettings,
  selectedTag?: string | null,
  customRules: CustomRule[] = [],
  appRules: AppRule[] = []
): Record<string, unknown> {
  const nodeTags = nodes.map((n) => n.name)
  const listenAddr = settings.allowLan ? '0.0.0.0' : '127.0.0.1'
  const custom = buildCustomRules(customRules)
  const appRouteRules = buildAppRules(appRules)

  // ---- outbounds ---------------------------------------------------------
  const proxyOutbounds = nodes.map((n) => n.raw)

  const selector: Record<string, unknown> = {
    type: 'selector',
    tag: TAGS.proxy,
    outbounds: [TAGS.auto, ...nodeTags],
    default: selectedTag && [TAGS.auto, ...nodeTags].includes(selectedTag) ? selectedTag : TAGS.auto
  }

  const urltest: Record<string, unknown> = {
    type: 'urltest',
    tag: TAGS.auto,
    outbounds: nodeTags.length ? nodeTags : [TAGS.direct],
    url: settings.testUrl,
    interval: '5m',
    tolerance: 50
  }

  const outbounds: Record<string, unknown>[] = [
    selector,
    urltest,
    ...proxyOutbounds,
    { type: 'direct', tag: TAGS.direct },
    { type: 'block', tag: TAGS.block },
    { type: 'dns', tag: TAGS.dns }
  ]

  // ---- inbounds ----------------------------------------------------------
  const inbounds: Record<string, unknown>[] = [
    {
      type: 'mixed',
      tag: TAGS.mixedIn,
      listen: listenAddr,
      listen_port: settings.mixedPort,
      sniff: true,
      sniff_override_destination: false
    }
  ]

  if (settings.tunEnabled) {
    inbounds.push({
      type: 'tun',
      tag: TAGS.tunIn,
      interface_name: 'MaxMini',
      inet4_address: '172.19.0.1/30',
      inet6_address: 'fdfe:dcba:9876::1/126',
      auto_route: true,
      strict_route: true,
      stack: 'system',
      sniff: true,
      sniff_override_destination: false
    })
  }

  // ---- dns ---------------------------------------------------------------
  const dns = {
    servers: [
      { tag: 'dns-remote', address: settings.remoteDns, detour: TAGS.proxy },
      { tag: 'dns-direct', address: settings.directDns, detour: TAGS.direct },
      { tag: 'dns-block', address: 'rcode://success' }
    ],
    rules: [
      { outbound: 'any', server: 'dns-direct' },
      { clash_mode: 'Direct', server: 'dns-direct' },
      { clash_mode: 'Global', server: 'dns-remote' },
      { rule_set: 'geosite-cn', server: 'dns-direct' },
      { rule_set: 'geosite-ads', server: 'dns-block', disable_cache: true }
    ],
    final: 'dns-remote',
    strategy: 'prefer_ipv4',
    independent_cache: true
  }

  // ---- route -------------------------------------------------------------
  // User custom rules are injected *before* the built-in geo rules so they take
  // precedence (e.g. domain-suffix openai.com -> PROXY wins over geosite-cn).
  const route = {
    rules: [
      { protocol: 'dns', outbound: TAGS.dns },
      { clash_mode: 'Direct', outbound: TAGS.direct },
      { clash_mode: 'Global', outbound: TAGS.proxy },
      { ip_is_private: true, outbound: TAGS.direct },
      // Per-app process rules take priority over domain/geo rules (P2-2).
      ...appRouteRules,
      ...custom.rules,
      { rule_set: 'geosite-ads', outbound: TAGS.block },
      { rule_set: 'geosite-cn', outbound: TAGS.direct },
      { rule_set: 'geoip-cn', outbound: TAGS.direct }
    ],
    rule_set: [
      remoteRuleSet('geosite-cn', RULE_SETS.geositeCN),
      remoteRuleSet('geoip-cn', RULE_SETS.geoipCN),
      remoteRuleSet('geosite-ads', RULE_SETS.geositeAds),
      ...custom.ruleSets
    ],
    final: TAGS.proxy,
    auto_detect_interface: true
  }

  return {
    log: { level: settings.logLevel, timestamp: true },
    dns,
    inbounds,
    outbounds,
    route,
    experimental: {
      clash_api: {
        external_controller: `127.0.0.1:${settings.controllerPort}`,
        default_mode: capitalize(settings.mode)
      },
      cache_file: { enabled: true, path: cacheDbPath(), store_fakeip: true }
    }
  }
}

function capitalize(mode: string): string {
  return mode.charAt(0).toUpperCase() + mode.slice(1)
}

/** sing-box clash_mode value for a given app ProxyMode. */
export function clashModeValue(mode: AppSettings['mode']): string {
  return capitalize(mode)
}
