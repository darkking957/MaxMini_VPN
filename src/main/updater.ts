import { app, Notification } from 'electron'
// electron-updater is a CJS module whose `autoUpdater` singleton is exposed via
// an inline getter that Node's CJS→ESM lexer does NOT surface as a named export.
// So we take the default import (the whole module) and read `.autoUpdater` off it
// lazily (in the constructor, i.e. after app-ready) rather than via a named import.
import electronUpdater from 'electron-updater'
import { logger } from './logger'
import { APP_NAME } from '@shared/constants'
import type { UpdateState } from '@shared/types'

/**
 * App auto-update (P3-2). Wraps electron-updater's `autoUpdater` against the
 * GitHub releases feed configured in electron-builder.yml (`publish`).
 *
 * Flow: a silent background check runs shortly after launch; the Settings page
 * can also trigger a manual check. When an update is available we surface it
 * (system notification + `evtUpdate` state) and let the user download, then
 * install (quit + relaunch). Downloads are opt-in (`autoDownload = false`) so
 * we never consume bandwidth without the user asking.
 */
export class AppUpdater {
  private readonly au = electronUpdater.autoUpdater
  private state: UpdateState = { status: 'idle', currentVersion: app.getVersion() }
  /** Whether the in-flight check was user-initiated (controls notifications). */
  private manual = false

  constructor(private send: (state: UpdateState) => void) {
    this.au.autoDownload = false
    this.au.autoInstallOnAppQuit = true
    this.au.logger = {
      info: (m?: unknown) => logger.info(`[更新] ${m}`),
      warn: (m?: unknown) => logger.warn(`[更新] ${m}`),
      error: (m?: unknown) => logger.error(`[更新] ${m}`),
      debug: () => {}
    }
    this.wire()
  }

  getState(): UpdateState {
    return this.state
  }

  private set(patch: Partial<UpdateState>): void {
    this.state = { ...this.state, ...patch }
    this.send(this.state)
  }

  private wire(): void {
    this.au.on('checking-for-update', () => this.set({ status: 'checking', error: undefined }))

    this.au.on('update-available', (info) => {
      this.set({
        status: 'available',
        version: info?.version,
        notes: typeof info?.releaseNotes === 'string' ? info.releaseNotes : undefined
      })
      this.notify('发现新版本', `MaxMini VPN ${info?.version} 可用，可在「设置」中下载更新`)
    })

    this.au.on('update-not-available', () => {
      this.set({ status: 'not-available' })
      if (this.manual) this.notify('已是最新版本', `当前版本 ${this.state.currentVersion} 已是最新`)
    })

    this.au.on('download-progress', (p) => {
      this.set({ status: 'downloading', percent: Math.round(p?.percent ?? 0) })
    })

    this.au.on('update-downloaded', (info) => {
      this.set({ status: 'downloaded', version: info?.version, percent: 100 })
      this.notify('更新已就绪', `${info?.version} 已下载完成，重启即可安装`)
    })

    this.au.on('error', (err) => {
      this.set({ status: 'error', error: err?.message ?? String(err) })
    })
  }

  /** Silent check a short while after launch (packaged builds only). */
  checkOnStartup(): void {
    if (!app.isPackaged) return
    setTimeout(() => void this.check(false), 8000)
  }

  /**
   * Check the feed for a newer version. `manual` distinguishes a user click
   * (which shows a "you're up to date" notification) from a background poll.
   */
  async check(manual = true): Promise<UpdateState> {
    this.manual = manual
    if (!app.isPackaged) {
      // No app-update.yml exists in dev, so electron-updater cannot run.
      this.set({ status: 'error', error: '开发模式下不支持检查更新，请使用打包后的版本' })
      return this.state
    }
    try {
      await this.au.checkForUpdates()
    } catch (e) {
      this.set({ status: 'error', error: (e as Error)?.message ?? String(e) })
    }
    return this.state
  }

  /** Begin downloading the available update. */
  async download(): Promise<void> {
    if (this.state.status !== 'available' && this.state.status !== 'error') return
    this.set({ status: 'downloading', percent: 0 })
    try {
      await this.au.downloadUpdate()
    } catch (e) {
      this.set({ status: 'error', error: (e as Error)?.message ?? String(e) })
    }
  }

  /** Quit and install a downloaded update (relaunches the app). */
  install(): void {
    if (this.state.status !== 'downloaded') return
    this.au.quitAndInstall()
  }

  private notify(title: string, body: string): void {
    try {
      if (Notification.isSupported()) new Notification({ title: `${APP_NAME} · ${title}`, body }).show()
    } catch {
      /* notifications are best-effort */
    }
  }
}
