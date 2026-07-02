import { spawn, ChildProcess, execFileSync } from 'child_process'
import { randomBytes } from 'crypto'
import { EventEmitter } from 'events'
import { writeFileSync, chmodSync, mkdirSync, existsSync } from 'fs'
import { platform } from 'os'
import type { AppRule, AppSettings, CoreStatus, CustomRule, ProxyNode } from '@shared/types'
import { TAGS } from '@shared/constants'
import { buildConfig, clashModeValue } from './config-gen'
import { coreBinaryPath, coreBinaryPresent, generatedConfigPath, runtimeDir } from './paths'
import { ClashApi } from './clash-api'
import { isElevated, needsElevation } from './elevate'
import { logger } from '../logger'

/** Max consecutive auto-restart attempts after an unexpected core exit. */
const MAX_RESTARTS = 5
/** Backoff base / cap for the exponential restart schedule. */
const BACKOFF_BASE_MS = 1000
const BACKOFF_CAP_MS = 30000
/** Periodic clash-api readiness probe interval + failure tolerance. */
const HEALTH_INTERVAL_MS = 10000
const HEALTH_FAIL_LIMIT = 3

interface StartArgs {
  nodes: ProxyNode[]
  settings: AppSettings
  selectedTag?: string | null
  customRules?: CustomRule[]
  appRules?: AppRule[]
}

/**
 * Owns the sing-box child process lifecycle and exposes a small event surface:
 *   'status'  -> CoreStatus
 *   'traffic' -> { up, down, upTotal, downTotal }
 *
 * Beyond spawn/stop it also:
 *   - gates TUN starts that would fail for lack of Administrator rights
 *     (see elevate.ts) and reports `needsElevation` to the UI;
 *   - auto-restarts the core with exponential backoff when it exits
 *     unexpectedly (crash self-heal), up to MAX_RESTARTS;
 *   - runs a periodic clash-api health probe and restarts a hung core.
 */
export class SingBoxCore extends EventEmitter {
  private proc: ChildProcess | null = null
  private api: ClashApi
  /**
   * Random per-process token guarding the clash_api control plane. Baked into
   * every generated config and sent by `api` on each call, so a local attacker
   * can't drive the controller (switch nodes, read live connections) blind.
   */
  private readonly secret = randomBytes(18).toString('hex')
  private status: CoreStatus = {
    running: false,
    binaryPresent: coreBinaryPresent(),
    elevated: isElevated()
  }
  private stopTraffic: (() => void) | null = null
  private stopLogs: (() => void) | null = null
  private upTotal = 0
  private downTotal = 0
  private manualStop = false

  // crash self-heal / health-check state
  private lastStart: StartArgs | null = null
  private restartAttempts = 0
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null
  private healthTimer: ReturnType<typeof setInterval> | null = null
  private healthFails = 0

  constructor(controllerPort: number) {
    super()
    this.api = new ClashApi(controllerPort)
    this.api.setSecret(this.secret)
  }

  get clash(): ClashApi {
    return this.api
  }

  getStatus(): CoreStatus {
    return { ...this.status, binaryPresent: coreBinaryPresent(), elevated: isElevated() }
  }

  private setStatus(patch: Partial<CoreStatus>): void {
    this.status = { ...this.status, ...patch }
    this.emit('status', this.getStatus())
  }

  /** Detect the sing-box version by invoking the binary. */
  detectVersion(): string | undefined {
    if (!coreBinaryPresent()) return undefined
    try {
      const out = execFileSync(coreBinaryPath(), ['version'], { timeout: 5000 }).toString()
      const m = out.match(/version\s+(\S+)/i)
      return m ? m[1] : out.split('\n')[0].trim()
    } catch {
      return undefined
    }
  }

  /**
   * Public entry: (re)start the core with the given nodes/settings. Resets the
   * self-heal counters and, on Windows, refuses to bring up TUN without the
   * Administrator rights it needs (signalling `needsElevation` to the UI).
   */
  async start(
    nodes: ProxyNode[],
    settings: AppSettings,
    selectedTag?: string | null,
    customRules?: CustomRule[],
    appRules?: AppRule[]
  ): Promise<CoreStatus> {
    this.cancelReconnect()
    if (this.proc) await this.stop()

    // Elevation gate: a TUN inbound cannot be created without admin on Windows.
    if (needsElevation(settings.tunEnabled)) {
      const msg = 'TUN 模式需要管理员权限，请点击「以管理员身份重启」后再连接'
      logger.warn(msg)
      this.setStatus({
        running: false,
        pid: undefined,
        error: msg,
        needsElevation: true,
        reconnecting: false,
        retry: 0
      })
      return this.getStatus()
    }

    this.manualStop = false
    this.upTotal = 0
    this.downTotal = 0
    this.restartAttempts = 0
    this.lastStart = { nodes, settings, selectedTag, customRules, appRules }
    return this.spawnCore()
  }

  /** Spawn (or re-spawn during self-heal) the core from the saved StartArgs. */
  private async spawnCore(): Promise<CoreStatus> {
    if (!this.lastStart) return this.getStatus()
    const { nodes, settings, selectedTag, customRules, appRules } = this.lastStart

    this.api.setPort(settings.controllerPort)

    if (!coreBinaryPresent()) {
      const msg = 'sing-box 内核不存在，请在「设置」中下载内核或手动放入 resources/bin/'
      logger.error(msg)
      this.setStatus({ running: false, error: msg, binaryPresent: false, reconnecting: false })
      return this.getStatus()
    }

    if (!existsSync(runtimeDir())) mkdirSync(runtimeDir(), { recursive: true })
    const config = buildConfig(nodes, settings, selectedTag, customRules, appRules, this.secret)
    const configPath = generatedConfigPath()
    // The config embeds node credentials (uuid/password) and the control-plane
    // secret in cleartext, so keep it owner-only. `mode` only applies on create,
    // hence the explicit chmod to also tighten a pre-existing file.
    writeFileSync(configPath, JSON.stringify(config, null, 2), { encoding: 'utf-8', mode: 0o600 })
    if (platform() !== 'win32') {
      try {
        chmodSync(configPath, 0o600)
      } catch {
        /* best effort — a failed chmod must not block connecting */
      }
    }

    const args = ['run', '-c', configPath, '-D', runtimeDir()]
    logger.info(`启动内核：${coreBinaryPath()} ${args.join(' ')}`)

    try {
      this.proc = spawn(coreBinaryPath(), args, {
        cwd: runtimeDir(),
        windowsHide: true
      })
    } catch (e: any) {
      const msg = e?.message ?? String(e)
      this.setStatus({ running: false, error: msg })
      this.scheduleReconnect(msg)
      return this.getStatus()
    }

    this.proc.stdout?.on('data', (d) => this.ingestCoreLog(d.toString()))
    this.proc.stderr?.on('data', (d) => this.ingestCoreLog(d.toString()))
    this.proc.on('exit', (code, signal) => this.onExit(code, signal))

    this.setStatus({
      running: true,
      pid: this.proc.pid,
      error: undefined,
      needsElevation: false,
      reconnecting: false,
      version: this.detectVersion(),
      binaryPresent: true
    })

    // give the core a moment to bring up the clash_api, then wire up streams
    await this.waitForApi(settings.controllerPort)
    await this.api.setMode(clashModeValue(settings.mode) as any)
    this.attachStreams()
    this.startHealthMonitor()

    return this.getStatus()
  }

  private onExit(code: number | null, signal: NodeJS.Signals | null): void {
    const wasManual = this.manualStop
    this.cleanupStreams()
    this.stopHealthMonitor()
    this.proc = null

    if (wasManual) {
      logger.info('内核已停止')
      this.setStatus({ running: false, pid: undefined, error: undefined, reconnecting: false, retry: 0 })
      return
    }

    const msg = `内核异常退出 (code=${code}, signal=${signal})`
    logger.error(msg)
    this.setStatus({ running: false, pid: undefined, error: msg })
    this.scheduleReconnect(msg)
  }

  /** Schedule an exponential-backoff restart after an unexpected exit. */
  private scheduleReconnect(reason: string): void {
    if (this.manualStop || !this.lastStart) return
    this.cancelReconnect()

    if (this.restartAttempts >= MAX_RESTARTS) {
      const msg = `内核多次异常退出（已重试 ${this.restartAttempts} 次），已停止自动重连`
      logger.error(msg)
      this.setStatus({ running: false, reconnecting: false, error: msg, retry: this.restartAttempts })
      return
    }

    this.restartAttempts++
    const delay = Math.min(BACKOFF_CAP_MS, BACKOFF_BASE_MS * 2 ** (this.restartAttempts - 1))
    logger.warn(`将在 ${Math.round(delay / 1000)}s 后尝试重启内核（第 ${this.restartAttempts}/${MAX_RESTARTS} 次）`)
    this.setStatus({ running: false, reconnecting: true, retry: this.restartAttempts, error: reason })

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null
      if (this.manualStop) return
      this.spawnCore().catch((e) => {
        const m = e?.message ?? String(e)
        logger.error(`重启内核失败：${m}`)
        this.scheduleReconnect(m)
      })
    }, delay)
  }

  private cancelReconnect(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
  }

  /**
   * Periodically probe the clash-api /version endpoint. A healthy response
   * resets the crash-restart counter; repeated failures mean the core is hung,
   * so we kill it and let onExit trigger the backoff restart.
   */
  private startHealthMonitor(): void {
    this.stopHealthMonitor()
    this.healthFails = 0
    this.healthTimer = setInterval(async () => {
      if (this.manualStop || !this.proc) return
      const v = await this.api.version()
      if (v) {
        this.healthFails = 0
        if (this.restartAttempts !== 0 || this.status.reconnecting) {
          this.restartAttempts = 0
          this.setStatus({ reconnecting: false, retry: 0 })
        }
        if (this.status.version !== v) this.setStatus({ version: v })
        return
      }
      this.healthFails++
      logger.warn(`内核健康检查失败 (${this.healthFails}/${HEALTH_FAIL_LIMIT})`)
      if (this.healthFails >= HEALTH_FAIL_LIMIT) {
        this.healthFails = 0
        logger.error('内核无响应，正在重启…')
        // killing triggers onExit → scheduleReconnect handles the backoff restart
        try {
          this.proc?.kill()
        } catch {
          /* noop */
        }
      }
    }, HEALTH_INTERVAL_MS)
  }

  private stopHealthMonitor(): void {
    if (this.healthTimer) {
      clearInterval(this.healthTimer)
      this.healthTimer = null
    }
  }

  private async waitForApi(port: number, tries = 20): Promise<void> {
    this.api.setPort(port)
    for (let i = 0; i < tries; i++) {
      const v = await this.api.version()
      if (v) return
      await new Promise((r) => setTimeout(r, 250))
    }
  }

  private attachStreams(): void {
    this.cleanupStreams()
    this.stopTraffic = this.api.streamTraffic((up, down) => {
      this.upTotal += up
      this.downTotal += down
      this.emit('traffic', { up, down, upTotal: this.upTotal, downTotal: this.downTotal, ts: Date.now() })
    })
    this.stopLogs = this.api.streamLogs((level, message) => logger.push(level, message))
  }

  private cleanupStreams(): void {
    this.stopTraffic?.()
    this.stopLogs?.()
    this.stopTraffic = null
    this.stopLogs = null
  }

  private ingestCoreLog(chunk: string): void {
    for (const line of chunk.split(/\r?\n/)) {
      const l = line.trim()
      if (!l) continue
      const level = /error|fatal|panic/i.test(l) ? 'error' : /warn/i.test(l) ? 'warn' : 'info'
      logger.push(level, l)
    }
  }

  async setMode(mode: AppSettings['mode']): Promise<boolean> {
    if (!this.status.running) return false
    return this.api.setMode(clashModeValue(mode) as any)
  }

  async selectNode(name: string): Promise<boolean> {
    if (!this.status.running) return false
    const ok = await this.api.selectProxy(TAGS.proxy, name)
    if (ok) this.setStatus({ selected: name })
    return ok
  }

  async stop(): Promise<void> {
    this.manualStop = true
    this.cancelReconnect()
    this.stopHealthMonitor()
    this.cleanupStreams()
    this.restartAttempts = 0
    if (this.proc) {
      const p = this.proc
      p.kill(platform() === 'win32' ? undefined : 'SIGTERM')
      // hard-kill fallback
      await new Promise<void>((resolve) => {
        const t = setTimeout(() => {
          try {
            p.kill('SIGKILL')
          } catch {
            /* noop */
          }
          resolve()
        }, 3000)
        p.once('exit', () => {
          clearTimeout(t)
          resolve()
        })
      })
      this.proc = null
    }
    this.setStatus({ running: false, pid: undefined, reconnecting: false, retry: 0, error: undefined })
  }
}
