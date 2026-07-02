import { contextBridge, ipcRenderer } from 'electron'
import { IPC } from '@shared/types'
import type {
  AppRule,
  AppSettings,
  CoreStatus,
  Connection,
  CustomRule,
  ImportRequest,
  LogLine,
  NodeFormInput,
  ProcessInfo,
  Profile,
  ProxyNode,
  ProxyMode,
  Result,
  RiskResult,
  TrafficSample,
  UpdateState
} from '@shared/types'

/** Strongly-typed bridge exposed to the renderer as `window.maxmini`. */
const api = {
  // core
  coreStart: (): Promise<Result> => ipcRenderer.invoke(IPC.coreStart),
  coreStop: (): Promise<Result> => ipcRenderer.invoke(IPC.coreStop),
  coreRestart: (): Promise<Result> => ipcRenderer.invoke(IPC.coreRestart),
  coreStatus: (): Promise<CoreStatus> => ipcRenderer.invoke(IPC.coreStatus),
  coreDownload: (): Promise<Result<{ path: string }>> => ipcRenderer.invoke(IPC.coreDownload),
  coreElevate: (): Promise<Result> => ipcRenderer.invoke(IPC.coreElevate),

  // settings
  settingsGet: (): Promise<AppSettings> => ipcRenderer.invoke(IPC.settingsGet),
  settingsSet: (patch: Partial<AppSettings>): Promise<AppSettings> => ipcRenderer.invoke(IPC.settingsSet, patch),

  // profiles
  profilesList: (): Promise<{ profiles: Profile[]; activeProfileId: string | null }> =>
    ipcRenderer.invoke(IPC.profilesList),
  profileImport: (req: ImportRequest): Promise<Result> => ipcRenderer.invoke(IPC.profileImport, req),
  profileDelete: (id: string): Promise<Result> => ipcRenderer.invoke(IPC.profileDelete, id),
  profileUpdate: (id: string): Promise<Result> => ipcRenderer.invoke(IPC.profileUpdate, id),
  profileSelect: (id: string): Promise<Result> => ipcRenderer.invoke(IPC.profileSelect, id),

  // nodes
  nodesList: (): Promise<ProxyNode[]> => ipcRenderer.invoke(IPC.nodesList),
  nodesListAll: (): Promise<ProxyNode[]> => ipcRenderer.invoke(IPC.nodesListAll),
  nodeSelect: (name: string): Promise<Result> => ipcRenderer.invoke(IPC.nodeSelect, name),
  nodeFavorite: (id: string, favorite: boolean): Promise<Result> =>
    ipcRenderer.invoke(IPC.nodeFavorite, { id, favorite }),
  nodeTest: (id: string): Promise<Result<number>> => ipcRenderer.invoke(IPC.nodeTest, id),
  nodeTestAll: (): Promise<Result> => ipcRenderer.invoke(IPC.nodeTestAll),
  nodeUpsert: (input: NodeFormInput): Promise<Result<{ id: string }>> => ipcRenderer.invoke(IPC.nodeUpsert, input),
  nodeDelete: (id: string): Promise<Result> => ipcRenderer.invoke(IPC.nodeDelete, id),
  nodeShareLink: (id: string): Promise<Result<string>> => ipcRenderer.invoke(IPC.nodeShareLink, id),

  // mode
  modeSet: (mode: ProxyMode): Promise<Result> => ipcRenderer.invoke(IPC.modeSet, mode),

  // rules / connections
  customRulesGet: (): Promise<CustomRule[]> => ipcRenderer.invoke(IPC.customRulesGet),
  customRulesSet: (rules: CustomRule[]): Promise<Result> => ipcRenderer.invoke(IPC.customRulesSet, rules),
  appRulesGet: (): Promise<AppRule[]> => ipcRenderer.invoke(IPC.appRulesGet),
  appRulesSet: (rules: AppRule[]): Promise<Result> => ipcRenderer.invoke(IPC.appRulesSet, rules),
  processList: (): Promise<ProcessInfo[]> => ipcRenderer.invoke(IPC.processList),
  connectionsList: (): Promise<Connection[]> => ipcRenderer.invoke(IPC.connectionsList),
  connectionClose: (id: string): Promise<Result> => ipcRenderer.invoke(IPC.connectionClose, id),
  connectionsCloseAll: (): Promise<Result> => ipcRenderer.invoke(IPC.connectionsCloseAll),

  // risk
  riskAssess: (id: string): Promise<Result<RiskResult>> => ipcRenderer.invoke(IPC.riskAssess, id),
  riskAssessAll: (): Promise<Result> => ipcRenderer.invoke(IPC.riskAssessAll),
  riskDetail: (id: string): Promise<Result<RiskResult>> => ipcRenderer.invoke(IPC.riskDetail, id),

  // system
  systemProxySet: (on: boolean): Promise<Result> => ipcRenderer.invoke(IPC.systemProxySet, on),
  openLogsDir: (): Promise<Result> => ipcRenderer.invoke(IPC.openLogsDir),
  captureScreen: (): Promise<Result<string[]>> => ipcRenderer.invoke(IPC.captureScreen),
  pickFile: (): Promise<string | null> => ipcRenderer.invoke('dialog:openFile'),

  // app version + auto-update (P3-2)
  appVersion: (): Promise<string> => ipcRenderer.invoke('app:version'),
  updateCheck: (): Promise<UpdateState> => ipcRenderer.invoke(IPC.updateCheck),
  updateDownload: (): Promise<Result> => ipcRenderer.invoke(IPC.updateDownload),
  updateInstall: (): Promise<Result> => ipcRenderer.invoke(IPC.updateInstall),

  // diagnostics bundle export (P3-4)
  diagnosticsExport: (): Promise<Result<{ path: string }>> => ipcRenderer.invoke(IPC.diagnosticsExport),

  // host platform, so the renderer can gate Windows-only UI (e.g. elevation)
  platform: process.platform,

  // window controls
  winMinimize: (): Promise<void> => ipcRenderer.invoke('win:minimize'),
  winMaximize: (): Promise<void> => ipcRenderer.invoke('win:maximize'),
  winClose: (): Promise<void> => ipcRenderer.invoke('win:close'),

  // events (main -> renderer). Each returns an unsubscribe fn.
  onStatus: (cb: (s: CoreStatus) => void) => sub(IPC.evtStatus, cb),
  onTraffic: (cb: (t: TrafficSample) => void) => sub(IPC.evtTraffic, cb),
  onLog: (cb: (l: LogLine) => void) => sub(IPC.evtLog, cb),
  onNodeTested: (cb: (p: { id: string; latency: number }) => void) => sub(IPC.nodeTest, cb),
  onRisk: (cb: (p: { id: string; risk: RiskResult }) => void) => sub(IPC.riskAssess, cb),
  onProfilesChanged: (cb: () => void) => sub(IPC.evtProfiles, cb),
  onClipboardLink: (cb: (link: string) => void) => sub(IPC.evtClipboard, cb),
  onUpdate: (cb: (state: UpdateState) => void) => sub(IPC.evtUpdate, cb)
}

function sub<T>(channel: string, cb: (payload: T) => void): () => void {
  const listener = (_e: unknown, payload: T) => cb(payload)
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

contextBridge.exposeInMainWorld('maxmini', api)

export type MaxMiniApi = typeof api
