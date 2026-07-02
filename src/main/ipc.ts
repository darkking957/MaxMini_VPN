import { ipcMain, dialog, shell, app, BrowserWindow, clipboard, desktopCapturer, screen } from 'electron'
import { IPC } from '@shared/types'
import type {
  AppRule,
  AppSettings,
  CustomRule,
  ImportRequest,
  NodeFormInput,
  ProcessInfo,
  Result,
  RiskResult
} from '@shared/types'
import { store } from './store'
import { SingBoxCore } from './core/singbox'
import { AutoUpdater } from './scheduler'
import { AppUpdater } from './updater'
import { ClipboardWatcher } from './system/clipboard-watch'
import { setSystemProxy } from './system/proxy'
import { listProcesses } from './system/process'
import { downloadCore } from './core/downloader'
import { AUTOCONNECT_FLAG, isElevated, isWindows, relaunchElevated } from './core/elevate'
import { importSubscription, importText, importFile } from './profiles/subscription'
import { buildNode } from './profiles/build-node'
import { nodeToShareLink } from './profiles/export'
import { assessNode, assessNodes, detectLanding, detectUnlock } from './risk/assess'
import { buildDiagnosticsBundle, diagnosticsFilename } from './diagnostics'
import { runtimeDir } from './core/paths'
import { logger } from './logger'
import { writeFileSync } from 'fs'
import { join } from 'path'

/** Register every ipcMain.handle channel. `core` is the shared process manager. */
export function registerIpc(
  core: SingBoxCore,
  getWindow: () => BrowserWindow | null,
  updater: AutoUpdater,
  clip: ClipboardWatcher,
  appUpdater: AppUpdater
): void {
  const send = (channel: string, payload: unknown) => getWindow()?.webContents.send(channel, payload)

  /**
   * Settings that are compiled into the generated sing-box config and thus
   * require a full core restart to take effect while connected (they cannot be
   * hot-patched over the clash-api the way `mode` can).
   */
  const REBUILD_KEYS: (keyof AppSettings)[] = [
    'tunEnabled',
    'mixedPort',
    'controllerPort',
    'allowLan',
    'leakProtection',
    'tlsFingerprint',
    'remoteDns',
    'directDns',
    'testUrl',
    'logLevel'
  ]

  // ---- core lifecycle ---------------------------------------------------
  const applySystemProxy = async (on: boolean) => {
    try {
      await setSystemProxy(on, store.settings.mixedPort)
    } catch {
      /* surfaced via logger */
    }
  }

  ipcMain.handle(IPC.coreStart, async (): Promise<Result> => {
    const nodes = store.activeNodes()
    if (!nodes.length) return { ok: false, error: '没有可用节点，请先导入配置' }
    const status = await core.start(nodes, store.settings, store.selectedNodeTag, store.customRules, store.appRules)
    if (!status.running) return { ok: false, error: status.error ?? '内核启动失败' }
    if (store.settings.systemProxy && !store.settings.tunEnabled) await applySystemProxy(true)
    return { ok: true }
  })

  ipcMain.handle(IPC.coreStop, async (): Promise<Result> => {
    await core.stop()
    if (store.settings.systemProxy) await applySystemProxy(false)
    return { ok: true }
  })

  ipcMain.handle(IPC.coreRestart, async (): Promise<Result> => {
    await core.stop()
    const nodes = store.activeNodes()
    const status = await core.start(nodes, store.settings, store.selectedNodeTag, store.customRules, store.appRules)
    if (store.settings.systemProxy && !store.settings.tunEnabled) await applySystemProxy(true)
    return status.running ? { ok: true } : { ok: false, error: status.error }
  })

  ipcMain.handle(IPC.coreStatus, async () => core.getStatus())

  ipcMain.handle(IPC.coreDownload, async (): Promise<Result<{ path: string }>> => {
    const r = await downloadCore()
    send(IPC.evtStatus, core.getStatus())
    return r
  })

  // Relaunch the whole app elevated (UAC) so TUN can bring up its adapter.
  ipcMain.handle(IPC.coreElevate, async (): Promise<Result> => {
    if (!isWindows()) return { ok: false, error: '仅 Windows 下 TUN 需要管理员权限' }
    if (isElevated()) return { ok: true }
    // tear down the unelevated instance's side effects before handing over
    await core.stop()
    if (store.settings.systemProxy) await applySystemProxy(false)
    const launched = relaunchElevated([AUTOCONNECT_FLAG])
    if (!launched) return { ok: false, error: '提权被取消或失败' }
    // let the elevated copy take the single-instance lock, then exit
    setTimeout(() => app.quit(), 300)
    return { ok: true }
  })

  // ---- settings ---------------------------------------------------------
  ipcMain.handle(IPC.settingsGet, async () => store.settings)

  ipcMain.handle(IPC.settingsSet, async (_e, patch: Partial<AppSettings>): Promise<AppSettings> => {
    const before = store.settings
    const next = store.setSettings(patch)
    const running = core.getStatus().running
    if (running) {
      // These settings are baked into the generated sing-box config (the TUN
      // inbound, listen port, LAN exposure, DNS servers, log level…). Unlike
      // `mode`, they cannot be hot-patched over the clash-api — the core must be
      // rebuilt and restarted for them to take effect. Flipping the TUN switch
      // while connected used to silently do nothing for this reason.
      const needsRebuild = REBUILD_KEYS.some((k) => patch[k] !== undefined && patch[k] !== before[k])
      if (needsRebuild) {
        const status = await core.start(
          store.activeNodes(),
          next,
          store.selectedNodeTag,
          store.customRules,
          store.appRules
        )
        // System proxy and TUN are mutually exclusive: TUN captures everything
        // at the adapter level, so the OS proxy is reconciled to off whenever
        // TUN is active (and restored when it is turned back off).
        await applySystemProxy(status.running && next.systemProxy && !next.tunEnabled)
      } else {
        if (patch.mode && patch.mode !== before.mode) await core.setMode(next.mode)
        if (patch.systemProxy !== undefined && patch.systemProxy !== before.systemProxy) {
          await applySystemProxy(next.systemProxy && !next.tunEnabled)
        }
      }
    }
    // Re-arm the auto-update scheduler when its switch/interval changed.
    if (
      (patch.autoUpdateEnabled !== undefined && patch.autoUpdateEnabled !== before.autoUpdateEnabled) ||
      (patch.autoUpdateInterval !== undefined && patch.autoUpdateInterval !== before.autoUpdateInterval)
    ) {
      updater.reschedule()
    }
    // Re-arm the clipboard watcher when its switch changed (P2-5).
    if (patch.clipboardWatch !== undefined && patch.clipboardWatch !== before.clipboardWatch) {
      clip.reschedule()
    }
    return next
  })

  // ---- profiles ---------------------------------------------------------
  ipcMain.handle(IPC.profilesList, async () => ({
    profiles: store.profiles,
    activeProfileId: store.activeProfileId
  }))

  ipcMain.handle(IPC.profileImport, async (_e, req: ImportRequest): Promise<Result> => {
    let result
    if (req.kind === 'subscription') result = await importSubscription(req.value, req.name)
    else if (req.kind === 'clipboard') result = importText(req.value || clipboard.readText(), req.name)
    else result = importFile(req.value, req.name)
    if (!result.ok || !result.data) return { ok: false, error: result.error }
    store.upsertProfile(result.data.profile, result.data.nodes)
    return { ok: true }
  })

  ipcMain.handle(IPC.profileDelete, async (_e, id: string): Promise<Result> => {
    store.deleteProfile(id)
    return { ok: true }
  })

  ipcMain.handle(IPC.profileUpdate, async (_e, id: string): Promise<Result> => {
    const profile = store.profiles.find((p) => p.id === id)
    if (!profile?.url) return { ok: false, error: '该配置没有可更新的订阅地址' }
    const r = await importSubscription(profile.url, profile.name)
    if (!r.ok || !r.data) return { ok: false, error: r.error }
    store.upsertProfile({ ...r.data.profile, id: profile.id }, r.data.nodes.map((n) => ({ ...n, profileId: profile.id })))
    if (core.getStatus().running && store.activeProfileId === id) {
      await core.start(store.activeNodes(), store.settings, store.selectedNodeTag, store.customRules, store.appRules)
    }
    return { ok: true }
  })

  ipcMain.handle(IPC.profileSelect, async (_e, id: string): Promise<Result> => {
    store.setActiveProfile(id)
    if (core.getStatus().running) {
      await core.start(store.activeNodes(), store.settings, store.selectedNodeTag, store.customRules, store.appRules)
      if (store.settings.systemProxy && !store.settings.tunEnabled) await applySystemProxy(true)
    }
    return { ok: true }
  })

  // ---- nodes ------------------------------------------------------------
  ipcMain.handle(IPC.nodesList, async () => store.activeNodes())

  // Every node across all subscriptions, for the grouped Proxies view (P1-2).
  ipcMain.handle(IPC.nodesListAll, async () => store.allNodes())

  ipcMain.handle(IPC.nodeFavorite, async (_e, p: { id: string; favorite: boolean }): Promise<Result> => {
    store.toggleFavorite(p.id, p.favorite)
    return { ok: true }
  })

  ipcMain.handle(IPC.nodeSelect, async (_e, name: string): Promise<Result> => {
    store.setSelectedNode(name)
    const ok = await core.selectNode(name)
    return ok ? { ok: true } : { ok: false, error: '切换节点失败（内核未运行？）' }
  })

  ipcMain.handle(IPC.nodeTest, async (_e, id: string): Promise<Result<number>> => {
    const node = store.activeNodes().find((n) => n.id === id)
    if (!node) return { ok: false, error: '节点不存在' }
    const delay = await core.clash.delay(node.name, store.settings.testUrl)
    store.patchNode(id, { latency: delay })
    return { ok: true, data: delay }
  })

  ipcMain.handle(IPC.nodeTestAll, async (): Promise<Result> => {
    const nodes = store.activeNodes()
    if (!core.getStatus().running) return { ok: false, error: '请先连接后再测速' }
    await Promise.all(
      nodes.map(async (n) => {
        const delay = await core.clash.delay(n.name, store.settings.testUrl)
        store.patchNode(n.id, { latency: delay })
        send(IPC.nodeTest, { id: n.id, latency: delay })
      })
    )
    return { ok: true }
  })

  // Create or edit a manual node (P2-4). Reloads the running core when the
  // edited node belongs to the active profile so the change takes effect.
  ipcMain.handle(IPC.nodeUpsert, async (_e, input: NodeFormInput): Promise<Result<{ id: string }>> => {
    try {
      const node = buildNode(input, 'manual-nodes')
      const stored = store.upsertNode(node)
      if (core.getStatus().running && store.activeProfileId === stored.profileId) {
        await core.start(store.activeNodes(), store.settings, store.selectedNodeTag, store.customRules, store.appRules)
      }
      send(IPC.evtProfiles, null)
      return { ok: true, data: { id: stored.id } }
    } catch (e: any) {
      return { ok: false, error: e?.message ?? String(e) }
    }
  })

  ipcMain.handle(IPC.nodeDelete, async (_e, id: string): Promise<Result> => {
    const node = store.findNode(id)
    store.deleteNode(id)
    if (node && core.getStatus().running && store.activeProfileId === node.profileId) {
      await core.start(store.activeNodes(), store.settings, store.selectedNodeTag, store.customRules, store.appRules)
    }
    send(IPC.evtProfiles, null)
    return { ok: true }
  })

  // Serialise a node back to a share link for export / QR (P2-5).
  ipcMain.handle(IPC.nodeShareLink, async (_e, id: string): Promise<Result<string>> => {
    const node = store.findNode(id)
    if (!node) return { ok: false, error: '节点不存在' }
    try {
      return { ok: true, data: nodeToShareLink(node) }
    } catch (e: any) {
      return { ok: false, error: e?.message ?? String(e) }
    }
  })

  // ---- mode -------------------------------------------------------------
  ipcMain.handle(IPC.modeSet, async (_e, mode: AppSettings['mode']): Promise<Result> => {
    store.setSettings({ mode })
    if (core.getStatus().running) await core.setMode(mode)
    return { ok: true }
  })

  // ---- rules / connections ---------------------------------------------
  ipcMain.handle(IPC.customRulesGet, async () => store.customRules)

  // Persist the user's custom rules and hot-reload the running core so a newly
  // added rule (e.g. domain-suffix openai.com -> PROXY) takes effect at once.
  ipcMain.handle(IPC.customRulesSet, async (_e, rules: CustomRule[]): Promise<Result> => {
    store.setCustomRules(rules)
    if (core.getStatus().running) {
      await core.start(store.activeNodes(), store.settings, store.selectedNodeTag, store.customRules, store.appRules)
    }
    return { ok: true }
  })

  // ---- app rules (P2-2) -------------------------------------------------
  ipcMain.handle(IPC.appRulesGet, async () => store.appRules)

  ipcMain.handle(IPC.appRulesSet, async (_e, rules: AppRule[]): Promise<Result> => {
    store.setAppRules(rules)
    if (core.getStatus().running) {
      await core.start(store.activeNodes(), store.settings, store.selectedNodeTag, store.customRules, store.appRules)
    }
    return { ok: true }
  })

  ipcMain.handle(IPC.processList, async (): Promise<ProcessInfo[]> => listProcesses())

  // ---- connections (P2-3) ----------------------------------------------
  ipcMain.handle(IPC.connectionsList, async () => core.clash.getConnections())

  ipcMain.handle(IPC.connectionClose, async (_e, id: string): Promise<Result> => {
    const ok = await core.clash.closeConnection(id)
    return ok ? { ok: true } : { ok: false, error: '关闭连接失败（内核未运行？）' }
  })

  ipcMain.handle(IPC.connectionsCloseAll, async (): Promise<Result> => {
    const ok = await core.clash.closeAllConnections()
    return ok ? { ok: true } : { ok: false, error: '关闭连接失败（内核未运行？）' }
  })

  // ---- risk -------------------------------------------------------------
  ipcMain.handle(IPC.riskAssess, async (_e, id: string): Promise<Result<RiskResult>> => {
    const node = store.findNode(id)
    if (!node) return { ok: false, error: '节点不存在' }
    const risk = await assessNode(node, store.settings)
    store.patchNode(id, { risk })
    return { ok: true, data: risk }
  })

  ipcMain.handle(IPC.riskAssessAll, async (): Promise<Result> => {
    const nodes = store.activeNodes()
    await assessNodes(nodes, store.settings, (id, risk) => {
      store.patchNode(id, { risk })
      send(IPC.riskAssess, { id, risk })
    })
    return { ok: true }
  })

  // Landing-IP + streaming/service unlock detection for one node (P2-1). This
  // routes probes through the node itself, so it selects the node first and
  // requires the core to be running.
  ipcMain.handle(IPC.riskDetail, async (_e, id: string): Promise<Result<RiskResult>> => {
    const node = store.findNode(id)
    if (!node) return { ok: false, error: '节点不存在' }
    if (!core.getStatus().running) return { ok: false, error: '请先连接内核后再检测落地 / 解锁' }
    // Ensure a base assessment exists so we know the entry-server country.
    let risk = node.risk
    if (!risk || risk.level === 'unknown') {
      risk = await assessNode(node, store.settings)
      store.patchNode(id, { risk })
    }
    // Point the PROXY selector at this node, then probe through the mixed proxy.
    if (node.profileId !== store.activeProfileId) {
      return { ok: false, error: '请先在「节点」页切换到该订阅后再检测' }
    }
    await core.selectNode(node.name)
    await new Promise((r) => setTimeout(r, 600))
    const [landing, unlock] = await Promise.all([
      detectLanding(store.settings.mixedPort, risk?.countryCode),
      detectUnlock(store.settings.mixedPort)
    ])
    const merged: RiskResult = { ...risk!, landing, unlock, checkedAt: Date.now() }
    store.patchNode(id, { risk: merged })
    send(IPC.riskAssess, { id, risk: merged })
    return { ok: true, data: merged }
  })

  // ---- system -----------------------------------------------------------
  ipcMain.handle(IPC.systemProxySet, async (_e, on: boolean): Promise<Result> => {
    try {
      await setSystemProxy(on, store.settings.mixedPort)
      return { ok: true }
    } catch (e: any) {
      return { ok: false, error: e?.message ?? String(e) }
    }
  })

  ipcMain.handle(IPC.openLogsDir, async (): Promise<Result> => {
    await shell.openPath(runtimeDir())
    return { ok: true }
  })

  // Grab full-resolution screenshots of every display so the renderer can scan
  // them for a QR code (P2-5). Returns data URLs.
  ipcMain.handle(IPC.captureScreen, async (): Promise<Result<string[]>> => {
    try {
      const factor = screen.getPrimaryDisplay().scaleFactor || 1
      const size = screen.getAllDisplays().reduce(
        (acc, d) => ({
          width: Math.max(acc.width, Math.round(d.size.width * factor)),
          height: Math.max(acc.height, Math.round(d.size.height * factor))
        }),
        { width: 1920, height: 1080 }
      )
      const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: size })
      const images = sources
        .map((s) => s.thumbnail)
        .filter((t) => !t.isEmpty())
        .map((t) => t.toDataURL())
      return { ok: true, data: images }
    } catch (e: any) {
      return { ok: false, error: e?.message ?? String(e) }
    }
  })

  // ---- app auto-update (P3-2) ------------------------------------------
  ipcMain.handle('app:version', () => app.getVersion())
  ipcMain.handle(IPC.updateCheck, async () => appUpdater.check(true))
  ipcMain.handle(IPC.updateDownload, async (): Promise<Result> => {
    await appUpdater.download()
    return { ok: true }
  })
  ipcMain.handle(IPC.updateInstall, async (): Promise<Result> => {
    appUpdater.install()
    return { ok: true }
  })

  // ---- diagnostics bundle (P3-4) ---------------------------------------
  ipcMain.handle(IPC.diagnosticsExport, async (): Promise<Result<{ path: string }>> => {
    try {
      const version = core.getStatus().version ?? core.detectVersion()
      const zip = buildDiagnosticsBundle(version)
      const win = getWindow()
      const suggested = join(app.getPath('downloads'), diagnosticsFilename())
      const res = await dialog.showSaveDialog(win!, {
        title: '导出诊断包',
        defaultPath: suggested,
        filters: [{ name: 'Zip', extensions: ['zip'] }]
      })
      if (res.canceled || !res.filePath) return { ok: false, error: 'canceled' }
      writeFileSync(res.filePath, zip)
      logger.info(`诊断包已导出：${res.filePath}`)
      return { ok: true, data: { path: res.filePath } }
    } catch (e: any) {
      return { ok: false, error: e?.message ?? String(e) }
    }
  })

  // file picker used by the renderer for local imports
  ipcMain.handle('dialog:openFile', async (): Promise<string | null> => {
    const win = getWindow()
    const res = await dialog.showOpenDialog(win!, {
      title: '选择配置文件',
      filters: [
        { name: '配置文件', extensions: ['yaml', 'yml', 'txt', 'json', 'conf'] },
        { name: '全部文件', extensions: ['*'] }
      ],
      properties: ['openFile']
    })
    return res.canceled ? null : res.filePaths[0]
  })

  logger.info('IPC 处理器已注册')
}
