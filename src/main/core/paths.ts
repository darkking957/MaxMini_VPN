import { app } from 'electron'
import { join } from 'path'
import { existsSync } from 'fs'
import { platform, arch } from 'os'

/** Name of the sing-box executable for the current platform. */
export function coreBinaryName(): string {
  return platform() === 'win32' ? 'sing-box.exe' : 'sing-box'
}

/**
 * Resolve the sing-box binary location. Search order:
 *  1. packaged extraResources (`resources/bin`)
 *  2. project-local `resources/bin` (dev)
 *  3. userData/bin (downloaded at runtime)
 */
export function coreBinaryPath(): string {
  const name = coreBinaryName()
  const candidates = [
    join(process.resourcesPath ?? '', 'bin', name),
    join(app.getAppPath(), 'resources', 'bin', name),
    join(app.getPath('userData'), 'bin', name)
  ]
  for (const c of candidates) {
    if (c && existsSync(c)) return c
  }
  // default download target
  return join(app.getPath('userData'), 'bin', name)
}

export function coreBinaryPresent(): boolean {
  return existsSync(coreBinaryPath())
}

/**
 * Resolve a bundled tray-icon PNG. The generator (scripts/gen-icons.mjs) emits
 * `tray.png` (light glyph, for dark taskbars) and `tray-dark.png` (dark glyph,
 * for light taskbars) plus their `@2x` HiDPI variants. Search packaged
 * extraResources first, then the project-local dir (dev).
 */
export function trayIconPath(dark = false): string {
  const name = dark ? 'tray-dark.png' : 'tray.png'
  const candidates = [
    join(process.resourcesPath ?? '', 'tray', name),
    join(app.getAppPath(), 'resources', 'tray', name)
  ]
  for (const c of candidates) {
    if (c && existsSync(c)) return c
  }
  return candidates[candidates.length - 1]
}

/** Directory used to write generated configs, logs and cache. */
export function runtimeDir(): string {
  return join(app.getPath('userData'), 'runtime')
}

export function generatedConfigPath(): string {
  return join(runtimeDir(), 'config.json')
}

export function coreLogPath(): string {
  return join(runtimeDir(), 'core.log')
}

export function cacheDbPath(): string {
  return join(runtimeDir(), 'cache.db')
}

/** GitHub release asset naming for the current platform (for auto-download). */
export function coreDownloadInfo(version = '1.9.3'): { url: string; assetDir: string } {
  const os = platform()
  const a = arch()
  const goArch = a === 'arm64' ? 'arm64' : a === 'ia32' ? '386' : 'amd64'
  const goOs = os === 'win32' ? 'windows' : os === 'darwin' ? 'darwin' : 'linux'
  const ext = os === 'win32' ? 'zip' : 'tar.gz'
  const assetDir = `sing-box-${version}-${goOs}-${goArch}`
  const url = `https://github.com/SagerNet/sing-box/releases/download/v${version}/${assetDir}.${ext}`
  return { url, assetDir }
}
