import { promises as dns } from 'dns'
import { isIP } from 'net'
import { ProxyAgent, fetch as pFetch } from 'undici'
import type {
  AppSettings,
  LandingInfo,
  ProxyNode,
  RiskProviderName,
  RiskResult,
  UnlockResult,
  UnlockService
} from '@shared/types'
import { logger } from '../logger'

/**
 * Node risk / IP-purity assessment (P2-1).
 *
 * The engine is provider-based: a `RiskProvider` resolves an IP to geo + fraud
 * signals. IPQualityScore / Scamalytics are used when an API key is configured
 * in settings, otherwise it falls back to the free ip-api.com service. On top of
 * the static IP lookup it can, while the core is running, route requests through
 * the node to detect the real landing (egress) IP — flagging relay/landing
 * mismatches — and probe streaming/service unlock (Netflix, YouTube, ChatGPT,
 * Disney+).
 */

// ---------------------------------------------------------------------------
// Providers
// ---------------------------------------------------------------------------

/** Normalised output of any provider lookup. */
interface ProviderLookup {
  country?: string
  countryCode?: string
  region?: string
  city?: string
  asn?: string
  org?: string
  flags: RiskResult['flags']
  /** Provider-native fraud/abuse score, normalised to 0-100. */
  fraudScore?: number
  provider: RiskProviderName
}

interface RiskProvider {
  readonly name: RiskProviderName
  /** Returns null when the lookup fails softly (bad key / rate-limit / miss). */
  lookup(ip: string): Promise<ProviderLookup | null>
}

/** Free ip-api.com — no key, ~45 req/min. The default fallback. */
class IpApiProvider implements RiskProvider {
  readonly name = 'ipapi'
  async lookup(ip: string): Promise<ProviderLookup | null> {
    const fields = 'status,message,country,countryCode,regionName,city,isp,org,as,proxy,hosting,mobile,query'
    const res = await fetch(`http://ip-api.com/json/${ip}?fields=${fields}`, {
      signal: AbortSignal.timeout(10000)
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const j: any = await res.json()
    if (j.status !== 'success') return null
    const flags: RiskResult['flags'] = {
      proxy: !!j.proxy,
      hosting: !!j.hosting,
      mobile: !!j.mobile,
      // ip-api's `proxy` flag also covers VPN/Tor exit nodes; heuristic split
      vpn: !!j.proxy && !!j.hosting,
      tor: false
    }
    return {
      country: j.country,
      countryCode: j.countryCode,
      region: j.regionName,
      city: j.city,
      asn: j.as,
      org: j.org || j.isp,
      flags,
      provider: 'ipapi'
    }
  }
}

/** IPQualityScore — richer proxy/vpn/tor/fraud signals (needs an API key). */
class IpqsProvider implements RiskProvider {
  readonly name = 'ipqs'
  constructor(private key: string) {}
  async lookup(ip: string): Promise<ProviderLookup | null> {
    const url = `https://ipqualityscore.com/api/json/ip/${encodeURIComponent(this.key)}/${ip}?strictness=1&allow_public_access_points=true`
    const res = await fetch(url, { signal: AbortSignal.timeout(12000) })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const j: any = await res.json()
    if (!j.success) return null
    const flags: RiskResult['flags'] = {
      proxy: !!j.proxy,
      vpn: !!j.vpn,
      tor: !!j.tor,
      hosting: !!(j.hosting ?? j.is_datacenter),
      mobile: !!j.mobile
    }
    return {
      country: j.country_code,
      countryCode: j.country_code,
      region: j.region,
      city: j.city,
      asn: j.ASN ? `AS${j.ASN}${j.ISP ? ' ' + j.ISP : ''}` : undefined,
      org: j.organization || j.ISP,
      flags,
      fraudScore: typeof j.fraud_score === 'number' ? j.fraud_score : undefined,
      provider: 'ipqs'
    }
  }
}

/** Scamalytics — fraud score focused (needs username + API key). */
class ScamalyticsProvider implements RiskProvider {
  readonly name = 'scamalytics'
  constructor(
    private user: string,
    private key: string
  ) {}
  async lookup(ip: string): Promise<ProviderLookup | null> {
    const url = `https://api11.scamalytics.com/${encodeURIComponent(this.user)}/?key=${encodeURIComponent(this.key)}&ip=${ip}`
    const res = await fetch(url, { signal: AbortSignal.timeout(12000) })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const j: any = await res.json()
    const s = j?.scamalytics ?? j
    if (s?.status && s.status !== 'ok') return null
    const score = Number(s?.scamalytics_score ?? s?.score)
    const proxyType = String(s?.scamalytics_proxy?.proxy_type ?? s?.proxy_type ?? '').toLowerCase()
    const flags: RiskResult['flags'] = {
      proxy: /proxy|anonymizing/.test(proxyType),
      vpn: /vpn/.test(proxyType),
      tor: /tor/.test(proxyType),
      hosting: /server|datacenter|hosting/.test(proxyType),
      mobile: false
    }
    return {
      flags,
      fraudScore: Number.isFinite(score) ? Math.max(0, Math.min(100, score)) : undefined,
      provider: 'scamalytics'
    }
  }
}

/** Pick a provider from settings, honouring the explicit choice + key presence. */
function selectProvider(s: AppSettings): RiskProvider {
  const pref = s.riskProvider ?? 'auto'
  const ipqsKey = s.ipqsApiKey?.trim()
  const scUser = s.scamalyticsUser?.trim()
  const scKey = s.scamalyticsApiKey?.trim()
  if ((pref === 'ipqs' || pref === 'auto') && ipqsKey) return new IpqsProvider(ipqsKey)
  if ((pref === 'scamalytics' || pref === 'auto') && scUser && scKey) return new ScamalyticsProvider(scUser, scKey)
  return new IpApiProvider()
}

// ---------------------------------------------------------------------------
// Scoring
// ---------------------------------------------------------------------------

/**
 * Turn the provider flags (+ optional fraud score) into an IP-purity risk
 * score (0 = clean → 100 = dirty).
 *
 * Design (recalibrated): the score models the IP's *reputation* — how likely a
 * service is to captcha / block it — NOT merely whether it lives in a
 * datacenter. Every self-hosted proxy node is a datacenter IP, so treating
 * `hosting` as a heavy penalty (the old +35 / floor-45) mislabelled virtually
 * every working node as medium/high risk. Here the dominant signals are the
 * ones that actually get an IP flagged: a known proxy/VPN/Tor listing, or the
 * provider's own fraud score. Plain datacenter residency is a mild, largely
 * informational factor; a mobile/residential IP is treated as clean.
 */
function scoreFrom(
  flags: RiskResult['flags'],
  fraudScore?: number
): { score: number; level: RiskResult['level'] } {
  let score: number
  if (typeof fraudScore === 'number') {
    // The provider's fraud score is authoritative for purity. Only enforce
    // gentle floors for definitively abusable exit types — a plain datacenter
    // IP (expected for a VPS node) gets NO floor.
    score = fraudScore
    if (flags.tor) score = Math.max(score, 85)
    else if (flags.proxy || flags.vpn) score = Math.max(score, 50)
  } else {
    // ip-api heuristic (no numeric fraud score): weight the reputation signal
    // (listed as proxy / VPN / Tor) far above mere datacenter residency.
    score = 8 // clean residential baseline
    const listed = flags.proxy || flags.vpn
    if (flags.tor) score += 80
    else if (listed) score += 48 // in a proxy/VPN database → captcha-prone
    if (flags.hosting) score += listed ? 10 : 22 // datacenter: mild on its own
    if (flags.mobile) score = Math.min(score, 15) // mobile/residential → clean
  }
  score = Math.max(0, Math.min(100, Math.round(score)))
  const level: RiskResult['level'] = score >= 65 ? 'high' : score >= 35 ? 'medium' : 'low'
  return { score, level }
}

async function resolveIp(host: string): Promise<string | null> {
  if (isIP(host)) return host
  try {
    const addrs = await dns.resolve4(host)
    return addrs[0] ?? null
  } catch {
    try {
      const addrs6 = await dns.resolve6(host)
      return addrs6[0] ?? null
    } catch {
      return null
    }
  }
}

// ---------------------------------------------------------------------------
// Static per-IP assessment
// ---------------------------------------------------------------------------

export async function assessNode(node: ProxyNode, settings: AppSettings): Promise<RiskResult> {
  const ip = await resolveIp(node.server)
  if (!ip) {
    return { ip: node.server, score: 0, level: 'unknown', flags: {}, checkedAt: Date.now() }
  }
  const provider = selectProvider(settings)
  try {
    let look = await provider.lookup(ip)
    if (!look) {
      // primary provider missed — fall back to ip-api unless it already was ip-api
      look = provider.name === 'ipapi' ? null : await new IpApiProvider().lookup(ip)
    }
    if (!look) throw new Error('lookup failed')

    // Supplement missing geo (Scamalytics returns no geo) from ip-api.
    if (!look.countryCode && provider.name !== 'ipapi') {
      const geo = await new IpApiProvider().lookup(ip).catch(() => null)
      if (geo) {
        look = {
          ...look,
          country: geo.country,
          countryCode: geo.countryCode,
          region: geo.region,
          city: geo.city,
          asn: look.asn ?? geo.asn,
          org: look.org ?? geo.org
        }
      }
    }

    const { score, level } = scoreFrom(look.flags, look.fraudScore)
    // preserve any previously-computed landing/unlock detail
    const prior = node.risk
    return {
      ip,
      country: look.country,
      countryCode: look.countryCode,
      region: look.region,
      city: look.city,
      asn: look.asn,
      org: look.org,
      score,
      level,
      flags: look.flags,
      provider: look.provider,
      fraudScore: look.fraudScore,
      landing: prior?.landing,
      unlock: prior?.unlock,
      checkedAt: Date.now()
    }
  } catch (e: any) {
    logger.warn(`风险评估失败 ${node.name}：${e?.message ?? e}`)
    return { ip, score: 0, level: 'unknown', flags: {}, checkedAt: Date.now() }
  }
}

/** Assess many nodes with limited concurrency (respects free API rate limits). */
export async function assessNodes(
  nodes: ProxyNode[],
  settings: AppSettings,
  onEach: (id: string, risk: RiskResult) => void,
  concurrency = 5
): Promise<void> {
  // A paid provider has generous limits; the free ip-api needs gentle pacing.
  const usingFree = selectProvider(settings).name === 'ipapi'
  const queue = [...nodes]
  const workers = Array.from({ length: Math.min(concurrency, queue.length) }, async () => {
    while (queue.length) {
      const node = queue.shift()!
      const risk = await assessNode(node, settings)
      onEach(node.id, risk)
      if (usingFree) await new Promise((r) => setTimeout(r, 350))
    }
  })
  await Promise.all(workers)
}

// ---------------------------------------------------------------------------
// Landing-IP + unlock detection (routed through the node via the mixed proxy)
// ---------------------------------------------------------------------------

/**
 * Detect the node's real egress IP by fetching an IP-echo endpoint through the
 * local mixed proxy (which must already be pointed at the target node). A
 * country mismatch vs. the node's entry server means the node relays elsewhere.
 */
export async function detectLanding(
  mixedPort: number,
  entryCountryCode?: string
): Promise<LandingInfo | undefined> {
  const agent = new ProxyAgent(`http://127.0.0.1:${mixedPort}`)
  try {
    const res = await pFetch('http://ip-api.com/json/?fields=status,country,countryCode,org,as,query', {
      dispatcher: agent,
      signal: AbortSignal.timeout(12000)
    })
    if (!res.ok) return undefined
    const j: any = await res.json()
    if (j.status !== 'success' || !j.query) return undefined
    const mismatch = !!entryCountryCode && !!j.countryCode && entryCountryCode !== j.countryCode
    return {
      ip: j.query,
      country: j.country,
      countryCode: j.countryCode,
      org: j.org || j.as,
      mismatch
    }
  } catch {
    return undefined
  } finally {
    agent.close().catch(() => {})
  }
}

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Safari/537.36'

async function probeNetflix(agent: ProxyAgent): Promise<UnlockResult> {
  try {
    // A non-Netflix-Original title: 404 => only originals available (restricted).
    const res = await pFetch('https://www.netflix.com/title/81280792', {
      dispatcher: agent,
      redirect: 'manual',
      headers: { 'User-Agent': UA },
      signal: AbortSignal.timeout(12000)
    })
    const region = res.headers.get('x-originating-url')?.match(/netflix\.com\/([a-z]{2})[-/]/i)?.[1]?.toUpperCase()
    if (res.status === 200) return { service: 'netflix', status: 'yes', region }
    if (res.status === 404) return { service: 'netflix', status: 'restricted', region }
    if (res.status === 403) return { service: 'netflix', status: 'no', region }
    return { service: 'netflix', status: 'unknown', region }
  } catch {
    return { service: 'netflix', status: 'unknown' }
  }
}

async function probeYouTube(agent: ProxyAgent): Promise<UnlockResult> {
  try {
    const res = await pFetch('https://www.youtube.com/premium', {
      dispatcher: agent,
      headers: { 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.9' },
      signal: AbortSignal.timeout(12000)
    })
    const body = await res.text()
    if (body.includes('www.google.cn')) return { service: 'youtube', status: 'no', region: 'CN' }
    const region = body.match(/"countryCode":"([A-Z]{2})"/)?.[1]
    if (region) return { service: 'youtube', status: 'yes', region }
    return { service: 'youtube', status: res.ok ? 'yes' : 'unknown' }
  } catch {
    return { service: 'youtube', status: 'unknown' }
  }
}

// ChatGPT/OpenAI blocked regions (kept short; extend as needed).
const CHATGPT_BLOCKED = new Set(['CN', 'HK', 'RU', 'IR', 'KP', 'CU', 'SY', 'VE'])

async function probeChatGPT(agent: ProxyAgent): Promise<UnlockResult> {
  try {
    const res = await pFetch('https://chatgpt.com/cdn-cgi/trace', {
      dispatcher: agent,
      headers: { 'User-Agent': UA },
      signal: AbortSignal.timeout(12000)
    })
    const body = await res.text()
    const region = body.match(/loc=([A-Z]{2})/)?.[1]
    if (!region) return { service: 'chatgpt', status: res.ok ? 'yes' : 'unknown' }
    return { service: 'chatgpt', status: CHATGPT_BLOCKED.has(region) ? 'restricted' : 'yes', region }
  } catch {
    return { service: 'chatgpt', status: 'unknown' }
  }
}

async function probeDisney(agent: ProxyAgent): Promise<UnlockResult> {
  try {
    const res = await pFetch('https://www.disneyplus.com/', {
      dispatcher: agent,
      redirect: 'manual',
      headers: { 'User-Agent': UA },
      signal: AbortSignal.timeout(12000)
    })
    const loc = res.headers.get('location') ?? ''
    if (/unavailable|blocked/i.test(loc)) return { service: 'disney', status: 'no' }
    const region = loc.match(/disneyplus\.com\/([a-z]{2})[-/]/i)?.[1]?.toUpperCase()
    if (res.status === 200 || (res.status >= 300 && res.status < 400 && !/unavailable/i.test(loc))) {
      return { service: 'disney', status: 'yes', region }
    }
    return { service: 'disney', status: 'unknown', region }
  } catch {
    return { service: 'disney', status: 'unknown' }
  }
}

/** Run every unlock probe through the node (concurrently). Order is stable. */
export async function detectUnlock(mixedPort: number): Promise<UnlockResult[]> {
  const agent = new ProxyAgent(`http://127.0.0.1:${mixedPort}`)
  try {
    const order: UnlockService[] = ['netflix', 'youtube', 'chatgpt', 'disney']
    const results = await Promise.all([
      probeNetflix(agent),
      probeYouTube(agent),
      probeChatGPT(agent),
      probeDisney(agent)
    ])
    return order.map((s) => results.find((r) => r.service === s)!).filter(Boolean)
  } finally {
    agent.close().catch(() => {})
  }
}
