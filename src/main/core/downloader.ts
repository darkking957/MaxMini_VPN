import { createWriteStream, mkdirSync, existsSync, renameSync, chmodSync, readdirSync, rmSync } from 'fs'
import { join, dirname } from 'path'
import { pipeline } from 'stream/promises'
import { Readable } from 'stream'
import { execFileSync } from 'child_process'
import { platform } from 'os'
import { app } from 'electron'
import type { Result } from '@shared/types'
import { coreBinaryName, coreBinaryPath, coreDownloadInfo } from './paths'
import { logger } from '../logger'

/**
 * Download the sing-box release archive for the current platform and extract
 * the binary into userData/bin. Uses the system `tar`/`Expand-Archive` so we
 * avoid bundling an archive library.
 */
export async function downloadCore(version = '1.9.3'): Promise<Result<{ path: string }>> {
  try {
    const { url, assetDir } = coreDownloadInfo(version)
    const binDir = join(app.getPath('userData'), 'bin')
    const tmpDir = join(app.getPath('userData'), 'bin-tmp')
    if (!existsSync(binDir)) mkdirSync(binDir, { recursive: true })
    if (existsSync(tmpDir)) rmSync(tmpDir, { recursive: true, force: true })
    mkdirSync(tmpDir, { recursive: true })

    const isWin = platform() === 'win32'
    const archive = join(tmpDir, isWin ? 'core.zip' : 'core.tar.gz')

    logger.info(`正在下载内核：${url}`)
    const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(120000) })
    if (!res.ok || !res.body) return { ok: false, error: `下载失败 HTTP ${res.status}` }
    await pipeline(Readable.fromWeb(res.body as any), createWriteStream(archive))

    // extract
    if (isWin) {
      execFileSync('powershell', ['-NoProfile', '-Command', `Expand-Archive -Path '${archive}' -DestinationPath '${tmpDir}' -Force`])
    } else {
      execFileSync('tar', ['-xzf', archive, '-C', tmpDir])
    }

    // locate the extracted binary (release archives nest it under assetDir/)
    const name = coreBinaryName()
    const found = findBinary(tmpDir, name) ?? join(tmpDir, assetDir, name)
    if (!existsSync(found)) return { ok: false, error: '解压后未找到 sing-box 可执行文件' }

    const dest = coreBinaryPath()
    if (!existsSync(dirname(dest))) mkdirSync(dirname(dest), { recursive: true })
    renameSync(found, dest)
    if (!isWin) chmodSync(dest, 0o755)
    rmSync(tmpDir, { recursive: true, force: true })

    logger.info(`内核已就绪：${dest}`)
    return { ok: true, data: { path: dest } }
  } catch (e: any) {
    logger.error(`内核下载失败：${e?.message ?? e}`)
    return { ok: false, error: e?.message ?? String(e) }
  }
}

function findBinary(dir: string, name: string): string | null {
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
