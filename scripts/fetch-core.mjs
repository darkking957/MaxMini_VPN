// ---------------------------------------------------------------------------
// fetch-core.mjs — download the sing-box core into resources/bin before packing.
//
// Invoked from the `prebuild:*` npm hooks so the packaged app ships a working
// kernel out of the box (extraResources → resources/bin in electron-builder.yml).
//
// Usage:
//   node scripts/fetch-core.mjs [--platform win32|darwin|linux]
//                               [--arch x64|arm64|ia32]
//                               [--version 1.9.3] [--force] [--dry-run]
//
// Defaults to the host platform/arch. When packaging for a specific target, the
// prebuild hooks pass an explicit --platform. Version can also come from the
// SINGBOX_VERSION env var. Keep the default version in sync with paths.ts.
// ---------------------------------------------------------------------------
import {
  createWriteStream,
  existsSync,
  mkdirSync,
  rmSync,
  renameSync,
  chmodSync,
  readdirSync
} from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { pipeline } from 'node:stream/promises'
import { Readable } from 'node:stream'
import { execFileSync } from 'node:child_process'
import { platform as hostPlatform, arch as hostArch } from 'node:os'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = join(__dirname, '..')
const BIN_DIR = join(ROOT, 'resources', 'bin')
const DEFAULT_VERSION = '1.9.3'

const log = (msg) => console.log(`[fetch-core] ${msg}`)
const fail = (msg) => {
  console.error(`[fetch-core] ✗ ${msg}`)
  process.exit(1)
}

// ---- args ------------------------------------------------------------------
function parseArgs() {
  const argv = process.argv.slice(2)
  const opts = {
    platform: hostPlatform(),
    arch: hostArch(),
    version: process.env.SINGBOX_VERSION || DEFAULT_VERSION,
    force: false,
    dryRun: false
  }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--platform') opts.platform = argv[++i]
    else if (a === '--arch') opts.arch = argv[++i]
    else if (a === '--version') opts.version = argv[++i]
    else if (a === '--force') opts.force = true
    else if (a === '--dry-run') opts.dryRun = true
    else fail(`未知参数：${a}`)
  }
  return opts
}

/** Normalise assorted platform aliases to sing-box release GOOS values. */
function normOs(p) {
  const v = String(p).toLowerCase()
  if (v === 'win32' || v === 'windows' || v === 'win') return 'windows'
  if (v === 'darwin' || v === 'mac' || v === 'macos' || v === 'osx') return 'darwin'
  return 'linux'
}

/** Normalise assorted arch aliases to sing-box release GOARCH values. */
function normArch(a) {
  const v = String(a).toLowerCase()
  if (v === 'arm64' || v === 'aarch64') return 'arm64'
  if (v === 'ia32' || v === '386' || v === 'x86') return '386'
  return 'amd64'
}

function releaseInfo(platform, arch, version) {
  const goOs = normOs(platform)
  const goArch = normArch(arch)
  const isWin = goOs === 'windows'
  const ext = isWin ? 'zip' : 'tar.gz'
  const assetDir = `sing-box-${version}-${goOs}-${goArch}`
  const url = `https://github.com/SagerNet/sing-box/releases/download/v${version}/${assetDir}.${ext}`
  const binaryName = isWin ? 'sing-box.exe' : 'sing-box'
  return { goOs, goArch, isWin, ext, assetDir, url, binaryName }
}

// ---- extraction ------------------------------------------------------------
function extract(archive, destDir, isZip) {
  if (isZip) {
    if (hostPlatform() === 'win32') {
      execFileSync(
        'powershell',
        ['-NoProfile', '-Command', `Expand-Archive -Path '${archive}' -DestinationPath '${destDir}' -Force`],
        { stdio: 'inherit' }
      )
    } else {
      // A zip target (Windows core) unpacked on a POSIX build host needs `unzip`.
      try {
        execFileSync('unzip', ['-o', '-q', archive, '-d', destDir], { stdio: 'inherit' })
      } catch {
        fail('解压 zip 需要 `unzip`，请安装后重试（或在 Windows 上打包）')
      }
    }
  } else {
    execFileSync('tar', ['-xzf', archive, '-C', destDir], { stdio: 'inherit' })
  }
}

/** Recursively locate a file named `name` under `dir`. */
function findBinary(dir, name) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      const nested = findBinary(full, name)
      if (nested) return nested
    } else if (entry.name === name) {
      return full
    }
  }
  return null
}

// ---- main ------------------------------------------------------------------
async function main() {
  const opts = parseArgs()
  const info = releaseInfo(opts.platform, opts.arch, opts.version)
  log(`目标：${info.goOs}/${info.goArch} · sing-box v${opts.version}`)
  log(`下载地址：${info.url}`)

  if (opts.dryRun) {
    log('dry-run：仅打印信息，不下载')
    return
  }

  const dest = join(BIN_DIR, info.binaryName)
  if (existsSync(dest) && !opts.force) {
    log(`已存在，跳过：${dest}（使用 --force 覆盖）`)
    return
  }

  if (!existsSync(BIN_DIR)) mkdirSync(BIN_DIR, { recursive: true })
  const tmpDir = join(BIN_DIR, '.tmp-fetch')
  if (existsSync(tmpDir)) rmSync(tmpDir, { recursive: true, force: true })
  mkdirSync(tmpDir, { recursive: true })

  const archive = join(tmpDir, info.isWin ? 'core.zip' : 'core.tar.gz')

  try {
    log('正在下载…')
    const res = await fetch(info.url, { redirect: 'follow', signal: AbortSignal.timeout(180000) })
    if (!res.ok || !res.body) fail(`下载失败 HTTP ${res.status}`)
    await pipeline(Readable.fromWeb(res.body), createWriteStream(archive))

    log('正在解压…')
    extract(archive, tmpDir, info.isWin)

    const found = findBinary(tmpDir, info.binaryName) ?? join(tmpDir, info.assetDir, info.binaryName)
    if (!existsSync(found)) fail('解压后未找到 sing-box 可执行文件')

    if (existsSync(dest)) rmSync(dest, { force: true })
    renameSync(found, dest)
    if (!info.isWin) chmodSync(dest, 0o755)
    log(`✓ 内核已就绪：${dest}`)
  } finally {
    rmSync(tmpDir, { recursive: true, force: true })
  }
}

main().catch((e) => fail(e?.message ?? String(e)))
