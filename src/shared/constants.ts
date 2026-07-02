import type { AppSettings } from './types'

export const APP_NAME = 'MaxMini VPN'

/** Fixed id of the profile that holds hand-edited manual nodes (P2-4). */
export const MANUAL_PROFILE_ID = 'manual-nodes'

/** Brand palette — 藏蓝 navy + 珊瑚橙 coral orange. Mirrored in theme.css. */
export const COLORS = {
  navy: '#12224a',
  navyDeep: '#0b1730',
  navySoft: '#1c3163',
  coral: '#ff6f5e',
  coralSoft: '#ff8a7a',
  coralDeep: '#e8533f'
} as const

export const DEFAULT_SETTINGS: AppSettings = {
  mixedPort: 7890,
  controllerPort: 9090,
  tunEnabled: false,
  systemProxy: true,
  autoStart: false,
  autoConnect: false,
  allowLan: false,
  leakProtection: true,
  tlsFingerprint: 'chrome',
  mode: 'rule',
  logLevel: 'info',
  remoteDns: 'tls://1.1.1.1',
  directDns: '223.5.5.5',
  testUrl: 'https://www.gstatic.com/generate_204',
  language: 'zh',
  theme: 'light',
  themeColor: '#ff6f5e',
  autoUpdateEnabled: false,
  autoUpdateInterval: 1440,
  onboarded: false,
  riskProvider: 'auto',
  ipqsApiKey: '',
  scamalyticsUser: '',
  scamalyticsApiKey: '',
  clipboardWatch: false
}

/** Special outbound tags used by the generated sing-box config. */
export const TAGS = {
  proxy: 'PROXY',
  auto: 'AUTO',
  direct: 'DIRECT',
  block: 'BLOCK',
  dns: 'dns-out',
  mixedIn: 'mixed-in',
  tunIn: 'tun-in'
} as const

/**
 * How often sing-box refreshes remote rule-sets (geosite/geoip `.srs`). Requires
 * `experimental.cache_file.enabled` (which the generated config sets). Without
 * this the sets are fetched once and cached forever, so CN/ads/geoip routing
 * data goes stale. Duration string per sing-box (e.g. '24h', '12h', '7d').
 */
export const RULE_SET_UPDATE_INTERVAL = '24h'

/** Remote rule-set sources (sing-box binary geo rule-sets). */
export const RULE_SETS = {
  geositeCN: 'https://raw.githubusercontent.com/SagerNet/sing-geosite/rule-set/geosite-cn.srs',
  geoipCN: 'https://raw.githubusercontent.com/SagerNet/sing-geoip/rule-set/geoip-cn.srs',
  geositeAds: 'https://raw.githubusercontent.com/SagerNet/sing-geosite/rule-set/geosite-category-ads-all.srs'
} as const

/**
 * Base URLs for user-referenced geosite/geoip rule-sets. A custom rule of type
 * `geosite`/`geoip` with value `netflix` resolves to `<base>geosite-netflix.srs`.
 */
export const RULE_SET_BASE = {
  geosite: 'https://raw.githubusercontent.com/SagerNet/sing-geosite/rule-set/geosite-',
  geoip: 'https://raw.githubusercontent.com/SagerNet/sing-geoip/rule-set/geoip-'
} as const
