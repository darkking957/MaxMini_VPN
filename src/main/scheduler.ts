import { Notification } from 'electron'
import { store } from './store'
import type { SingBoxCore } from './core/singbox'
import { importSubscription } from './profiles/subscription'
import { logger } from './logger'
import { APP_NAME } from '@shared/constants'

/** How often the scheduler wakes to look for subscriptions that are due. */
const TICK_MS = 60_000

/**
 * Periodically refreshes subscription profiles on a timer (P1-3). The global
 * switch + interval live in AppSettings; each tick refreshes any subscription
 * whose age exceeds the interval. Successes/failures surface via the logger and
 * a system notification, and the active profile is hot-reloaded if the core is
 * running. `onChange` lets the caller tell the renderer to refresh its lists.
 */
export class AutoUpdater {
  private timer: ReturnType<typeof setInterval> | null = null

  constructor(
    private core: SingBoxCore,
    private onChange: () => void
  ) {}

  /** (Re)arm the timer from the current settings. Safe to call repeatedly. */
  start(): void {
    this.stop()
    if (!store.settings.autoUpdateEnabled) return
    this.timer = setInterval(() => {
      this.tick().catch((e) => logger.error(`自动更新出错：${(e as Error).message}`))
    }, TICK_MS)
    logger.info(`订阅自动更新已启用（每 ${store.settings.autoUpdateInterval} 分钟检查一次）`)
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
  }

  /** Re-read settings and re-arm — call after the user changes the settings. */
  reschedule(): void {
    this.start()
  }

  private async tick(): Promise<void> {
    const { autoUpdateEnabled, autoUpdateInterval } = store.settings
    if (!autoUpdateEnabled) return
    const intervalMs = Math.max(1, autoUpdateInterval) * 60_000
    const now = Date.now()
    const due = store.profiles.filter(
      (p) => p.kind === 'subscription' && !!p.url && now - p.updatedAt >= intervalMs
    )
    for (const p of due) await this.updateOne(p.id)
  }

  private async updateOne(id: string): Promise<void> {
    const profile = store.profiles.find((p) => p.id === id)
    if (!profile?.url) return
    logger.info(`自动更新订阅：${profile.name}`)
    const r = await importSubscription(profile.url, profile.name)
    if (!r.ok || !r.data) {
      logger.error(`自动更新失败：${profile.name} — ${r.error ?? '未知错误'}`)
      this.notify('订阅更新失败', `${profile.name}：${r.error ?? '未知错误'}`)
      return
    }
    store.upsertProfile(
      { ...r.data.profile, id: profile.id },
      r.data.nodes.map((n) => ({ ...n, profileId: profile.id }))
    )
    logger.info(`自动更新成功：${profile.name}（${r.data.nodes.length} 个节点）`)
    this.notify('订阅已更新', `${profile.name} · ${r.data.nodes.length} 个节点`)

    // Hot-reload the running core when the active subscription changed.
    if (store.activeProfileId === id && this.core.getStatus().running) {
      await this.core.start(store.activeNodes(), store.settings, store.selectedNodeTag, store.customRules, store.appRules)
      logger.info('活动订阅已热重载')
    }
    this.onChange()
  }

  private notify(title: string, body: string): void {
    try {
      if (Notification.isSupported()) new Notification({ title: `${APP_NAME} · ${title}`, body }).show()
    } catch {
      /* notifications are best-effort */
    }
  }
}
