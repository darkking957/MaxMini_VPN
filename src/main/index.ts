import { app, BrowserWindow, ipcMain, Tray, Menu, nativeImage, nativeTheme } from 'electron'
import { join } from 'path'
import { IPC } from '@shared/types'
import { store } from './store'
import { SingBoxCore } from './core/singbox'
import { AutoUpdater } from './scheduler'
import { AppUpdater } from './updater'
import { ClipboardWatcher } from './system/clipboard-watch'
import { registerIpc } from './ipc'
import { setSystemProxy } from './system/proxy'
import { logger } from './logger'
import { AUTOCONNECT_FLAG, isElevated } from './core/elevate'
import { trayIconPath } from './core/paths'
import { APP_NAME } from '@shared/constants'

let mainWindow: BrowserWindow | null = null
let tray: Tray | null = null
let core: SingBoxCore
let updater: AutoUpdater
let appUpdater: AppUpdater
let clip: ClipboardWatcher
let quitting = false

const isDev = !app.isPackaged

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1080,
    height: 720,
    minWidth: 900,
    minHeight: 600,
    show: false,
    frame: false,
    titleBarStyle: 'hidden',
    backgroundColor: '#0b1730',
    webPreferences: {
      preload: join(__dirname, '../preload/index.mjs'),
      sandbox: false,
      contextIsolation: true
    }
  })

  // Defence-in-depth: never let the app's own webContents gather a WebRTC
  // candidate over a path that bypasses the proxy. Harmless for the local UI
  // (which does no WebRTC) and closes the hole if it ever renders remote content.
  mainWindow.webContents.setWebRTCIPHandlingPolicy('disable_non_proxied_udp')

  mainWindow.on('ready-to-show', () => mainWindow?.show())

  // hide to tray instead of quitting when the user closes the window
  mainWindow.on('close', (e) => {
    if (!quitting) {
      e.preventDefault()
      mainWindow?.hide()
    }
  })

  if (isDev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

/**
 * Load the tray glyph that best fits the current OS chrome: on a dark taskbar /
 * menu bar the light (coral) glyph reads best, on a light one the navy glyph.
 * Falls back to the tiny inline PNG if the asset is somehow missing.
 */
function trayImage(): Electron.NativeImage {
  const dark = nativeTheme.shouldUseDarkColors
  const img = nativeImage.createFromPath(trayIconPath(!dark))
  return img.isEmpty() ? nativeImage.createFromDataURL(TRAY_ICON_DATA_URL) : img
}

function createTray(): void {
  try {
    tray = new Tray(trayImage())
    // Re-skin the tray when the user flips the OS between light / dark.
    nativeTheme.on('updated', () => tray?.setImage(trayImage()))
    const menu = Menu.buildFromTemplate([
      { label: `显示 ${APP_NAME}`, click: () => showWindow() },
      { type: 'separator' },
      {
        label: '断开连接',
        click: async () => {
          await core.stop()
          if (store.settings.systemProxy) await setSystemProxy(false, store.settings.mixedPort).catch(() => {})
        }
      },
      { label: '退出', click: () => quitApp() }
    ])
    tray.setToolTip(APP_NAME)
    tray.setContextMenu(menu)
    tray.on('click', () => showWindow())
  } catch (e) {
    logger.warn(`托盘创建失败：${(e as Error).message}`)
  }
}

function showWindow(): void {
  if (!mainWindow) createWindow()
  mainWindow?.show()
  mainWindow?.focus()
}

function wireCoreEvents(): void {
  core.on('status', (s) => mainWindow?.webContents.send(IPC.evtStatus, s))
  core.on('traffic', (t) => mainWindow?.webContents.send(IPC.evtTraffic, t))
  logger.on('log', (l) => mainWindow?.webContents.send(IPC.evtLog, l))
}

function registerWindowControls(): void {
  ipcMain.handle('win:minimize', () => mainWindow?.minimize())
  ipcMain.handle('win:maximize', () => {
    if (mainWindow?.isMaximized()) mainWindow.unmaximize()
    else mainWindow?.maximize()
  })
  ipcMain.handle('win:close', () => mainWindow?.hide())
}

async function quitApp(): Promise<void> {
  quitting = true
  try {
    updater?.stop()
    clip?.stop()
    await core.stop()
    if (store.settings.systemProxy) await setSystemProxy(false, store.settings.mixedPort)
  } catch {
    /* best effort */
  }
  app.quit()
}

// single instance lock
const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => showWindow())

  app.whenReady().then(async () => {
    core = new SingBoxCore(store.settings.controllerPort)
    updater = new AutoUpdater(core, () => mainWindow?.webContents.send(IPC.evtProfiles, null))
    appUpdater = new AppUpdater((state) => mainWindow?.webContents.send(IPC.evtUpdate, state))
    clip = new ClipboardWatcher((link) => mainWindow?.webContents.send(IPC.evtClipboard, link))
    wireCoreEvents()
    registerIpc(core, () => mainWindow, updater, clip, appUpdater)
    registerWindowControls()
    createWindow()
    createTray()
    updater.start()
    clip.start()
    appUpdater.checkOnStartup()

    logger.info(`${APP_NAME} 已启动${isElevated() ? '（管理员）' : ''}`)

    // Auto-connect on launch when configured, or right after an elevated
    // relaunch (the unelevated instance passes AUTOCONNECT_FLAG so the user
    // ends up connected with TUN in a single flow).
    const autoFromElevation = process.argv.includes(AUTOCONNECT_FLAG)
    if ((store.settings.autoConnect || autoFromElevation) && store.activeNodes().length) {
      const status = await core.start(store.activeNodes(), store.settings, store.selectedNodeTag, store.customRules, store.appRules)
      if (status.running && store.settings.systemProxy && !store.settings.tunEnabled) {
        await setSystemProxy(true, store.settings.mixedPort).catch(() => {})
      }
    }

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
      else showWindow()
    })
  })

  app.on('window-all-closed', () => {
    // keep running in tray on all platforms; explicit quit via tray/menu
  })

  app.on('before-quit', () => {
    quitting = true
  })
}

// Last-resort inline PNG fallback for the tray, used only if the bundled
// resources/tray/*.png assets are missing (normally never — see gen-icons.mjs).
const TRAY_ICON_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAP0lEQVR4nGNgGAWjYBSMglEwCkbBKBgFo2AUjIJRMApGwSgYBaNgFIyCUTAKRsEoGAWjYBSMglEwCkbBKBgFAK5kAAF3f9y8AAAAAElFTkSuQmCC'
