// ---------------------------------------------------------------------------
// Shared types — the single source of truth for the IPC contract between the
// Electron main process and the React renderer. Both sides import from here.
// ---------------------------------------------------------------------------

/** Supported proxy protocols (mapped onto sing-box outbound types). */
export type ProxyType =
  | 'vmess'
  | 'vless'
  | 'trojan'
  | 'shadowsocks'
  | 'hysteria2'
  | 'tuic'
  | 'socks'
  | 'http'

/** A single parsed proxy node. `raw` holds the sing-box outbound object. */
export interface ProxyNode {
  /** Stable id derived from the node content (host+port+type). */
  id: string
  /** Human friendly name / remark. */
  name: string
  type: ProxyType
  server: string
  port: number
  /** Origin profile id this node belongs to. */
  profileId: string
  /** Display group this node belongs to (defaults to its subscription name). */
  group?: string
  /** Whether the user has favorited (pinned) this node. */
  favorite?: boolean
  /** sing-box outbound object, ready to be embedded into the generated config. */
  raw: Record<string, unknown>
  /** Latest measured latency in ms; -1 = failed, undefined = untested. */
  latency?: number
  /** Latest risk assessment result, if any. */
  risk?: RiskResult
}

/** A profile = an imported config (subscription URL, clash yaml, or share links). */
export interface Profile {
  id: string
  name: string
  /** How the profile was imported. */
  kind: 'subscription' | 'local' | 'links'
  /** Subscription URL when kind === 'subscription'. */
  url?: string
  /** Number of nodes contained. */
  nodeCount: number
  /** Auto-update interval in minutes; 0 = disabled. */
  updateInterval: number
  createdAt: number
  updatedAt: number
  /** Optional traffic info parsed from subscription-userinfo header. */
  traffic?: {
    upload: number
    download: number
    total: number
    expire: number
  }
}

/** Proxy routing mode, mapped to sing-box clash_mode. */
export type ProxyMode = 'rule' | 'global' | 'direct'

/** Supported custom-rule match types (mapped onto sing-box route rule fields). */
export type CustomRuleType =
  | 'domain'
  | 'domain-suffix'
  | 'domain-keyword'
  | 'ip-cidr'
  | 'geosite'
  | 'geoip'
  | 'process'

/** Where a custom rule sends matching traffic. Values equal the sing-box tags. */
export type CustomRuleOutbound = 'PROXY' | 'DIRECT' | 'BLOCK'

/** How an application rule identifies a process (P2-2). */
export type AppRuleMatch = 'name' | 'path'

/**
 * A per-application routing rule (P2-2). Maps a process (by executable name or
 * full path) to an outbound, translated into a sing-box `process_name` /
 * `process_path` route rule. Windows is the primary target.
 */
export interface AppRule {
  id: string
  /** Match by executable name (e.g. `chrome.exe`) or absolute path. */
  match: AppRuleMatch
  /** The process name or path to match. */
  value: string
  outbound: CustomRuleOutbound
  enabled: boolean
}

/** A running process surfaced by the Windows process picker (P2-2). */
export interface ProcessInfo {
  name: string
  path?: string
  pid?: number
}

/** A user-defined routing rule injected ahead of the built-in rules. */
export interface CustomRule {
  /** Stable local id. */
  id: string
  type: CustomRuleType
  /** Domain / keyword / CIDR / geosite code / process name to match. */
  value: string
  outbound: CustomRuleOutbound
  /** Disabled rules are kept but not emitted into the generated config. */
  enabled: boolean
}

/** UI theme selection. `system` follows the OS colour-scheme preference. */
export type ThemeMode = 'dark' | 'light' | 'system'

/**
 * uTLS ClientHello fingerprint to imitate on TLS-based outbounds (anti-DPI).
 * `off` leaves every node's TLS exactly as imported.
 */
export type TlsFingerprint = 'chrome' | 'firefox' | 'safari' | 'ios' | 'random' | 'off'

export interface AppSettings {
  /** Local mixed (socks+http) inbound port. */
  mixedPort: number
  /** clash_api external controller port. */
  controllerPort: number
  /** Whether to enable TUN mode (requires elevation on Windows). */
  tunEnabled: boolean
  /** Whether to set the OS system proxy while connected. */
  systemProxy: boolean
  /** Launch app on system startup. */
  autoStart: boolean
  /** Start the core automatically when the app launches. */
  autoConnect: boolean
  /** Allow connections from the LAN (bind 0.0.0.0). */
  allowLan: boolean
  /**
   * Leak protection: while connected, force IPv4-only DNS and route all IPv6
   * traffic to `block`. Stops the classic WebRTC / IPv6 real-IP leak where a
   * browser gathers an IPv6 STUN candidate over native IPv6 that never entered
   * the tunnel. Default on. Note: WebRTC's *public-IPv4* leak is only fully
   * closed in TUN mode — system-proxy mode cannot see the STUN UDP at all.
   */
  leakProtection: boolean
  /**
   * uTLS ClientHello fingerprint to imitate for TLS outbounds (vless / vmess /
   * trojan) that don't already carry one. Makes the TLS handshake look like a
   * real browser (Chrome by default) instead of Go's crypto/tls, defeating
   * passive JA3/JA4 fingerprinting used by censors/DPI to spot proxy traffic.
   * `off` leaves each node's TLS untouched. Reality nodes always keep their own
   * server-mandated fingerprint regardless of this setting.
   */
  tlsFingerprint: TlsFingerprint
  /** Routing mode. */
  mode: ProxyMode
  /** Log verbosity for the core. */
  logLevel: 'trace' | 'debug' | 'info' | 'warn' | 'error'
  /** DNS server for remote resolution. */
  remoteDns: string
  /** DNS server used for direct/CN resolution. */
  directDns: string
  /** URL used for latency / delay tests. */
  testUrl: string
  /** UI language. */
  language: 'zh' | 'en'
  /** UI theme (dark / light / follow system). */
  theme: ThemeMode
  /** Adjustable brand primary colour (coral), as a #rrggbb hex string. */
  themeColor: string
  /** Whether subscriptions are auto-refreshed on a timer. */
  autoUpdateEnabled: boolean
  /** Global auto-update interval in minutes. */
  autoUpdateInterval: number
  /** Whether the first-launch onboarding wizard has been completed. */
  onboarded: boolean
  /** Preferred IP-intelligence provider for risk assessment (P2-1). */
  riskProvider: RiskProviderName | 'auto'
  /** IPQualityScore API key; empty falls back to ip-api (P2-1). */
  ipqsApiKey: string
  /** Scamalytics username + API key; both required to use it (P2-1). */
  scamalyticsUser: string
  scamalyticsApiKey: string
  /** Watch the clipboard for share links and offer to import them (P2-5). */
  clipboardWatch: boolean
}

/** Overall connection / core status. */
export interface CoreStatus {
  running: boolean
  /** sing-box version string, once detected. */
  version?: string
  /** PID of the running core. */
  pid?: number
  /** Whether the core binary exists on disk. */
  binaryPresent: boolean
  /** Currently selected outbound tag in the PROXY selector. */
  selected?: string
  /** Last error message, if the core crashed or failed to start. */
  error?: string
  /** Whether the app process currently has Administrator/root privileges. */
  elevated?: boolean
  /** TUN requested on Windows but the process lacks the privileges to bring it up. */
  needsElevation?: boolean
  /** Core exited unexpectedly and an automatic reconnect is in progress. */
  reconnecting?: boolean
  /** Current auto-restart attempt count (0 when healthy). */
  retry?: number
}

/** Real-time traffic sample from the clash_api. */
export interface TrafficSample {
  up: number
  down: number
  /** cumulative totals */
  upTotal: number
  downTotal: number
  ts: number
}

/** A core log line. */
export interface LogLine {
  ts: number
  level: string
  message: string
}

/** IP-intelligence providers supported by the risk engine (P2-1). */
export type RiskProviderName = 'ipapi' | 'ipqs' | 'scamalytics'

/** Streaming / service unlock probe targets (P2-1). */
export type UnlockService = 'netflix' | 'youtube' | 'chatgpt' | 'disney'

/** Result of a single service unlock probe (P2-1). */
export interface UnlockResult {
  service: UnlockService
  /** yes = unlocked, restricted = originals-only/limited, no = blocked. */
  status: 'yes' | 'no' | 'restricted' | 'unknown'
  /** Detected region code, when the probe can read it. */
  region?: string
}

/**
 * Landing (egress) IP detected by routing a request through the node itself,
 * versus the node's entry server. A country/ASN mismatch means the node relays
 * to a different exit (中转/落地不一致) (P2-1).
 */
export interface LandingInfo {
  ip: string
  country?: string
  countryCode?: string
  org?: string
  /** True when the egress differs from the node's entry server geo. */
  mismatch: boolean
}

/** Result of assessing a node's IP for risk / purity. */
export interface RiskResult {
  ip: string
  country?: string
  countryCode?: string
  region?: string
  city?: string
  asn?: string
  org?: string
  /** 0-100, higher = riskier. */
  score: number
  /** Coarse risk band derived from score. */
  level: 'low' | 'medium' | 'high' | 'unknown'
  /** Individual risk signals. */
  flags: {
    proxy?: boolean
    hosting?: boolean
    tor?: boolean
    vpn?: boolean
    mobile?: boolean
  }
  /** Which provider produced this result (P2-1). */
  provider?: RiskProviderName
  /** Raw provider fraud/abuse score (0-100) when available (P2-1). */
  fraudScore?: number
  /** Landing-IP detection (populated on demand while connected) (P2-1). */
  landing?: LandingInfo
  /** Streaming / service unlock probes (populated on demand) (P2-1). */
  unlock?: UnlockResult[]
  checkedAt: number
}

/** A routing rule shown in the Rules page (read from the running config). */
export interface RoutingRule {
  type: string
  payload: string
  outbound: string
}

/** Active connection tracked by the core. */
export interface Connection {
  id: string
  host: string
  network: string
  type: string
  chain: string[]
  rule: string
  upload: number
  download: number
  start: number
}

/** Standard result wrapper for IPC calls that can fail gracefully. */
export interface Result<T = void> {
  ok: boolean
  data?: T
  error?: string
}

/**
 * App auto-update state (P3-2), driven by electron-updater against the GitHub
 * releases feed. Streamed to the renderer via `evtUpdate`; the Settings page
 * renders it and offers download / install actions.
 */
export interface UpdateState {
  status: 'idle' | 'checking' | 'available' | 'not-available' | 'downloading' | 'downloaded' | 'error'
  /** Version currently installed. */
  currentVersion: string
  /** Latest version offered by the feed, when one is available. */
  version?: string
  /** Release notes for the available version (plain text / html). */
  notes?: string
  /** Download progress percentage (0–100) while `status === 'downloading'`. */
  percent?: number
  /** Human-readable error when `status === 'error'`. */
  error?: string
}

/**
 * Structured input for the manual node editor (P2-4). The main process turns
 * this into a sing-box outbound + a ProxyNode. Fields are per-protocol; only the
 * relevant subset is read for each `type`.
 */
export interface NodeFormInput {
  /** Present when editing an existing manual node. */
  id?: string
  name: string
  type: ProxyType
  server: string
  port: number
  // credentials
  uuid?: string // vmess / vless / tuic
  password?: string // trojan / shadowsocks / hysteria2 / tuic
  method?: string // shadowsocks (incl. 2022-blake3-* series)
  alterId?: number // vmess
  cipher?: string // vmess security
  // vless
  flow?: string // e.g. xtls-rprx-vision
  // TLS
  tls?: boolean
  sni?: string
  alpn?: string // comma-separated
  fingerprint?: string // utls fp: chrome / firefox / safari …
  insecure?: boolean
  // Reality (vless)
  reality?: boolean
  publicKey?: string // pbk
  shortId?: string // sid
  // transport
  network?: 'tcp' | 'ws' | 'grpc' | 'http'
  wsPath?: string
  wsHost?: string
  grpcServiceName?: string
  // hysteria2
  obfs?: string // salamander
  obfsPassword?: string
  upMbps?: number
  downMbps?: number
  // tuic
  congestionControl?: string // cubic / bbr / new_reno
  udpRelayMode?: string // native / quic
}

/** Import request payload. */
export interface ImportRequest {
  kind: 'subscription' | 'clipboard' | 'file'
  /** URL for subscription, raw text for clipboard, file path for file. */
  value: string
  name?: string
}

// ---------------------------------------------------------------------------
// IPC channel names — keep in sync with preload + main handlers.
// ---------------------------------------------------------------------------
export const IPC = {
  // core lifecycle
  coreStart: 'core:start',
  coreStop: 'core:stop',
  coreRestart: 'core:restart',
  coreStatus: 'core:status',
  coreDownload: 'core:download',
  coreElevate: 'core:elevate',
  // settings
  settingsGet: 'settings:get',
  settingsSet: 'settings:set',
  // profiles
  profilesList: 'profiles:list',
  profileImport: 'profiles:import',
  profileDelete: 'profiles:delete',
  profileUpdate: 'profiles:update',
  profileSelect: 'profiles:select',
  // nodes
  nodesList: 'nodes:list',
  nodesListAll: 'nodes:listAll',
  nodeSelect: 'nodes:select',
  nodeFavorite: 'nodes:favorite',
  nodeTest: 'nodes:test',
  nodeTestAll: 'nodes:testAll',
  nodeUpsert: 'nodes:upsert',
  nodeDelete: 'nodes:delete',
  nodeShareLink: 'nodes:shareLink',
  // mode
  modeSet: 'mode:set',
  // rules / connections
  rulesList: 'rules:list',
  customRulesGet: 'rules:customGet',
  customRulesSet: 'rules:customSet',
  appRulesGet: 'rules:appGet',
  appRulesSet: 'rules:appSet',
  processList: 'system:processList',
  connectionsList: 'connections:list',
  connectionClose: 'connections:close',
  connectionsCloseAll: 'connections:closeAll',
  // risk
  riskAssess: 'risk:assess',
  riskAssessAll: 'risk:assessAll',
  riskDetail: 'risk:detail',
  // system
  systemProxySet: 'system:proxySet',
  openLogsDir: 'system:openLogs',
  captureScreen: 'system:captureScreen',
  // app auto-update (P3-2)
  updateCheck: 'update:check',
  updateDownload: 'update:download',
  updateInstall: 'update:install',
  // diagnostics (P3-4)
  diagnosticsExport: 'diagnostics:export',
  // events (main -> renderer)
  evtStatus: 'evt:status',
  evtTraffic: 'evt:traffic',
  evtLog: 'evt:log',
  evtProfiles: 'evt:profiles',
  evtClipboard: 'evt:clipboard',
  evtUpdate: 'evt:update'
} as const
