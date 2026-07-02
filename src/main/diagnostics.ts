import { app } from 'electron'
import { existsSync, readFileSync } from 'fs'
import { platform, arch, release } from 'os'
import { store } from './store'
import { logger } from './logger'
import { generatedConfigPath, coreLogPath } from './core/paths'

// ---------------------------------------------------------------------------
// Diagnostics bundle (P3-4): a single .zip a user can send to support. It packs
// version/system info, the *redacted* settings/profiles/generated config, and
// the rotated log files. Secrets (uuid / password / api keys / subscription
// URLs) are masked before anything leaves the machine.
// ---------------------------------------------------------------------------

/** Keys whose string values are credentials and must be masked. */
const SENSITIVE = /(uuid|password|passwd|secret|token|apikey|api[_-]?key|private[_-]?key|psk|auth)/i

/** Mask a secret, keeping just enough for a support engineer to eyeball it. */
function mask(s: string): string {
  if (!s) return s
  if (s.length <= 4) return '****'
  return `${s.slice(0, 2)}****${s.slice(-2)}`
}

/** Mask a URL: keep the scheme, hide host + path (subscription addresses). */
function maskUrl(s: string): string {
  try {
    const u = new URL(s)
    return `${u.protocol}//${mask(u.host)}${u.pathname && u.pathname !== '/' ? '/****' : ''}`
  } catch {
    return mask(s)
  }
}

/** Recursively clone `value`, masking sensitive keys and any `*url*` fields. */
function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact)
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (typeof v === 'string' && SENSITIVE.test(k)) out[k] = mask(v)
      else if (typeof v === 'string' && /url/i.test(k)) out[k] = maskUrl(v)
      else out[k] = redact(v)
    }
    return out
  }
  return value
}

function pretty(value: unknown): Buffer {
  return Buffer.from(JSON.stringify(value, null, 2), 'utf-8')
}

/** System + version info block. */
function systemInfo(coreVersion: string | undefined): Record<string, unknown> {
  return {
    app: app.getVersion(),
    singbox: coreVersion ?? 'unknown',
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
    os: `${platform()} ${arch()} ${release()}`,
    locale: app.getLocale(),
    packaged: app.isPackaged,
    exportedAt: new Date().toISOString()
  }
}

/** Gather the (name, data) entries that make up the bundle. */
function collect(coreVersion: string | undefined): { name: string; data: Buffer }[] {
  const files: { name: string; data: Buffer }[] = []

  files.push({ name: 'system.json', data: pretty(systemInfo(coreVersion)) })
  files.push({ name: 'settings.json', data: pretty(redact(store.settings)) })
  files.push({
    name: 'profiles.json',
    data: pretty({
      activeProfileId: store.activeProfileId,
      selectedNodeTag: store.selectedNodeTag,
      profiles: redact(store.profiles),
      nodeCount: store.nodes.length
    })
  })

  // The generated sing-box config, redacted (outbound uuid/password masked).
  const cfgPath = generatedConfigPath()
  if (existsSync(cfgPath)) {
    try {
      files.push({ name: 'config.json', data: pretty(redact(JSON.parse(readFileSync(cfgPath, 'utf-8')))) })
    } catch {
      /* skip an unparseable config */
    }
  }

  // In-memory recent log (includes app-level lines that predate the file sink).
  const recent = logger
    .recent()
    .map((l) => `${new Date(l.ts).toISOString()} [${l.level}] ${l.message}`)
    .join('\n')
  files.push({ name: 'recent.log', data: Buffer.from(recent, 'utf-8') })

  // The rotated on-disk log files.
  const base = coreLogPath()
  for (const path of [base, `${base}.1`, `${base}.2`]) {
    if (existsSync(path)) {
      try {
        files.push({ name: path.slice(path.lastIndexOf('core.log')), data: readFileSync(path) })
      } catch {
        /* skip a log we can't read */
      }
    }
  }

  return files
}

// ---- minimal ZIP writer (STORE method, no external deps) -------------------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()

function crc32(buf: Buffer): number {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function zipStore(files: { name: string; data: Buffer }[]): Buffer {
  const locals: Buffer[] = []
  const central: Buffer[] = []
  let offset = 0

  for (const f of files) {
    const name = Buffer.from(f.name, 'utf-8')
    const data = f.data
    const crc = crc32(data)

    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0, 6)
    local.writeUInt16LE(0, 8) // method: store
    local.writeUInt16LE(0, 10)
    local.writeUInt16LE(0, 12)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(data.length, 18)
    local.writeUInt32LE(data.length, 22)
    local.writeUInt16LE(name.length, 26)
    local.writeUInt16LE(0, 28)
    locals.push(local, name, data)

    const cen = Buffer.alloc(46)
    cen.writeUInt32LE(0x02014b50, 0)
    cen.writeUInt16LE(20, 4)
    cen.writeUInt16LE(20, 6)
    cen.writeUInt16LE(0, 8)
    cen.writeUInt16LE(0, 10)
    cen.writeUInt16LE(0, 12)
    cen.writeUInt16LE(0, 14)
    cen.writeUInt32LE(crc, 16)
    cen.writeUInt32LE(data.length, 20)
    cen.writeUInt32LE(data.length, 24)
    cen.writeUInt16LE(name.length, 28)
    cen.writeUInt16LE(0, 30)
    cen.writeUInt16LE(0, 32)
    cen.writeUInt16LE(0, 34)
    cen.writeUInt16LE(0, 36)
    cen.writeUInt32LE(0, 38)
    cen.writeUInt32LE(offset, 42)
    central.push(cen, name)

    offset += local.length + name.length + data.length
  }

  const centralBuf = Buffer.concat(central)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(files.length, 8)
  end.writeUInt16LE(files.length, 10)
  end.writeUInt32LE(centralBuf.length, 12)
  end.writeUInt32LE(offset, 16)

  return Buffer.concat([...locals, centralBuf, end])
}

/** Build the diagnostics .zip as a Buffer. */
export function buildDiagnosticsBundle(coreVersion: string | undefined): Buffer {
  return zipStore(collect(coreVersion))
}

/** Suggested default filename, e.g. maxmini-diagnostics-2026-07-01.zip. */
export function diagnosticsFilename(): string {
  const d = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')
  return `maxmini-diagnostics-${d}.zip`
}
