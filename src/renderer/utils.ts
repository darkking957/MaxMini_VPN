/** Format bytes to a human readable string. */
export function fmtBytes(n: number, perSec = false): string {
  if (!n || n < 0) return perSec ? '0 B/s' : '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let i = 0
  let v = n
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024
    i++
  }
  return `${v.toFixed(v >= 100 || i === 0 ? 0 : 1)} ${units[i]}${perSec ? '/s' : ''}`
}

/** Classify latency for styling. */
export function latClass(latency?: number): string {
  if (latency === undefined) return 'none'
  if (latency < 0) return 'slow'
  if (latency < 200) return 'good'
  if (latency < 500) return 'mid'
  return 'slow'
}

export function latText(latency?: number, timeoutLabel = '超时'): string {
  if (latency === undefined) return '—'
  if (latency < 0) return timeoutLabel
  return `${latency} ms`
}

/** Days until a unix-seconds expiry, or null. */
export function daysUntil(expireSec?: number): number | null {
  if (!expireSec) return null
  const ms = expireSec * 1000 - Date.now()
  return Math.max(0, Math.round(ms / 86400000))
}

export function fmtTime(ts: number): string {
  const d = new Date(ts)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

/** Flag emoji from an ISO country code. */
export function flagEmoji(cc?: string): string {
  if (!cc || cc.length !== 2) return '🌐'
  return String.fromCodePoint(...[...cc.toUpperCase()].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65))
}

const PROTO_LABEL: Record<string, string> = {
  vmess: 'VMess',
  vless: 'VLESS',
  trojan: 'Trojan',
  shadowsocks: 'SS',
  hysteria2: 'Hy2',
  tuic: 'TUIC',
  socks: 'SOCKS',
  http: 'HTTP'
}
export function protoLabel(t: string): string {
  return PROTO_LABEL[t] ?? t.toUpperCase()
}
