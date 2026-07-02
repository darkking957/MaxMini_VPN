import { execFile } from 'child_process'
import { promisify } from 'util'
import { platform } from 'os'
import type { ProcessInfo } from '@shared/types'
import { logger } from '../logger'

const run = promisify(execFile)

/**
 * Enumerate running processes for the app-rule picker (P2-2). Windows is the
 * primary target (process_name/process_path routing); macOS/Linux are supported
 * for development convenience. Results are de-duplicated by executable name.
 */
export async function listProcesses(): Promise<ProcessInfo[]> {
  try {
    if (platform() === 'win32') return await listWindows()
    return await listUnix()
  } catch (e: any) {
    logger.warn(`获取进程列表失败：${e?.message ?? e}`)
    return []
  }
}

async function listWindows(): Promise<ProcessInfo[]> {
  // PowerShell gives us the full path when accessible; tasklist is the fallback.
  try {
    const { stdout } = await run(
      'powershell',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        'Get-Process | Select-Object -Property ProcessName,Id,Path | ConvertTo-Json -Compress'
      ],
      { timeout: 8000, maxBuffer: 8 * 1024 * 1024, windowsHide: true }
    )
    const parsed = JSON.parse(stdout)
    const arr = Array.isArray(parsed) ? parsed : [parsed]
    const list: ProcessInfo[] = arr
      .filter((p) => p && p.ProcessName)
      .map((p) => ({
        name: /\.exe$/i.test(p.ProcessName) ? p.ProcessName : `${p.ProcessName}.exe`,
        path: p.Path || undefined,
        pid: typeof p.Id === 'number' ? p.Id : undefined
      }))
    if (list.length) return dedupe(list)
  } catch {
    /* fall through to tasklist */
  }
  const { stdout } = await run('tasklist', ['/fo', 'csv', '/nh'], {
    timeout: 8000,
    maxBuffer: 8 * 1024 * 1024,
    windowsHide: true
  })
  const list: ProcessInfo[] = stdout
    .split(/\r?\n/)
    .map((line) => line.match(/^"([^"]+)","(\d+)"/))
    .filter((m): m is RegExpMatchArray => !!m)
    .map((m) => ({ name: m[1], pid: Number(m[2]) }))
  return dedupe(list)
}

async function listUnix(): Promise<ProcessInfo[]> {
  const { stdout } = await run('ps', ['-axo', 'comm='], { timeout: 8000, maxBuffer: 8 * 1024 * 1024 })
  const list: ProcessInfo[] = stdout
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((full) => ({ name: full.split('/').pop() || full, path: full.startsWith('/') ? full : undefined }))
  return dedupe(list)
}

/** Collapse duplicate executable names, keeping the first path/pid seen. */
function dedupe(list: ProcessInfo[]): ProcessInfo[] {
  const byName = new Map<string, ProcessInfo>()
  for (const p of list) {
    const key = p.name.toLowerCase()
    if (!byName.has(key)) byName.set(key, p)
    else if (!byName.get(key)!.path && p.path) byName.set(key, { ...byName.get(key)!, path: p.path })
  }
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name))
}
