import { execFileSync } from 'child_process'
import { platform } from 'os'
import { app } from 'electron'
import { logger } from '../logger'

/**
 * Privilege / elevation helpers.
 *
 * TUN mode brings up a virtual network adapter, which on Windows requires
 * Administrator rights. Rather than trying to elevate only the core process
 * from an unelevated parent (which makes the elevated child impossible to
 * cleanly track, stop or kill without a second UAC prompt), we elevate the
 * whole application via a single UAC prompt. Once the app runs elevated the
 * core is an ordinary child process and every lifecycle operation — spawn,
 * pipe, exit-tracking, kill — works normally, and TUN just works.
 *
 * On non-Windows platforms there is no UAC concept here, so `isElevated`
 * reports true and no elevation flow is triggered.
 */

/** Command-line flag we pass to the elevated relaunch so it auto-connects once. */
export const AUTOCONNECT_FLAG = '--maxmini-autoconnect'

let cachedElevated: boolean | null = null

export function isWindows(): boolean {
  return platform() === 'win32'
}

/**
 * Whether the current process has Administrator privileges. The result is
 * cached for the process lifetime (elevation never changes at runtime).
 * Non-Windows always returns true.
 */
export function isElevated(): boolean {
  if (!isWindows()) return true
  if (cachedElevated !== null) return cachedElevated
  try {
    // `net session` enumerates SMB sessions and requires Administrator; it
    // exits non-zero (throws here) for a standard user. A cheap, dependency
    // free elevation probe used widely on Windows.
    execFileSync('net', ['session'], { stdio: 'ignore', timeout: 4000, windowsHide: true })
    cachedElevated = true
  } catch {
    cachedElevated = false
  }
  return cachedElevated
}

/** Whether starting the core with these settings needs privileges we lack. */
export function needsElevation(tunEnabled: boolean): boolean {
  return isWindows() && tunEnabled && !isElevated()
}

/**
 * Relaunch the whole application with Administrator rights through a UAC
 * prompt. On success the caller should quit the current (unelevated) instance
 * so the elevated copy can take over the single-instance lock.
 *
 * Returns false if the relaunch could not be started (non-Windows, or the user
 * dismissed the UAC prompt).
 */
export function relaunchElevated(extraArgs: string[] = []): boolean {
  if (!isWindows()) return false

  const exe = process.execPath
  // In dev, execPath is electron itself, so we must forward the app entry args
  // (argv[1..]); packaged builds launch the app exe directly with no extra args.
  const baseArgs = app.isPackaged ? [] : process.argv.slice(1)
  const allArgs = [...baseArgs, ...extraArgs]

  const psQuote = (s: string): string => `'${s.replace(/'/g, "''")}'`
  const argListClause = allArgs.length
    ? ` -ArgumentList ${allArgs.map(psQuote).join(',')}`
    : ''
  const command = `Start-Process -FilePath ${psQuote(exe)}${argListClause} -Verb RunAs`

  try {
    // Free the single-instance lock first so the elevated copy can acquire it
    // instead of forwarding to (and being swallowed by) this dying instance.
    try {
      app.releaseSingleInstanceLock()
    } catch {
      /* older electron / not held — ignore */
    }
    execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', command], {
      timeout: 20000,
      windowsHide: true,
      stdio: 'ignore'
    })
    logger.info('已请求以管理员身份重启应用')
    return true
  } catch (e: any) {
    // Non-zero exit → UAC was cancelled or the launch failed.
    logger.warn(`提权重启被取消或失败：${e?.message ?? e}`)
    return false
  }
}
