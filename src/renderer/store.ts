import { create } from 'zustand'
import type {
  AppSettings,
  Connection,
  CoreStatus,
  LogLine,
  Profile,
  ProxyNode,
  TrafficSample,
  UpdateState
} from '@shared/types'

export type Page = 'dashboard' | 'proxies' | 'rules' | 'profiles' | 'connections' | 'logs' | 'settings'

export interface Toast {
  id: number
  kind: 'ok' | 'err'
  message: string
}

interface AppState {
  page: Page
  status: CoreStatus
  settings: AppSettings | null
  profiles: Profile[]
  activeProfileId: string | null
  nodes: ProxyNode[]
  traffic: TrafficSample | null
  history: { up: number; down: number }[]
  logs: LogLine[]
  connections: Connection[]
  toasts: Toast[]
  busy: boolean
  update: UpdateState | null
  appVersion: string

  setPage: (p: Page) => void
  init: () => Promise<void>
  refreshProfiles: () => Promise<void>
  refreshNodes: () => Promise<void>
  refreshSettings: () => Promise<void>
  toast: (kind: 'ok' | 'err', message: string) => void
  dismissToast: (id: number) => void
  setBusy: (b: boolean) => void
  clearLogs: () => void
}

const HISTORY_LEN = 60
let toastSeq = 1
let initialized = false

export const useApp = create<AppState>((set, get) => ({
  page: 'dashboard',
  status: { running: false, binaryPresent: false },
  settings: null,
  profiles: [],
  activeProfileId: null,
  nodes: [],
  traffic: null,
  history: Array.from({ length: HISTORY_LEN }, () => ({ up: 0, down: 0 })),
  logs: [],
  connections: [],
  toasts: [],
  busy: false,
  update: null,
  appVersion: '',

  setPage: (p) => set({ page: p }),

  init: async () => {
    if (initialized) return // guard against StrictMode double-invoke
    initialized = true
    const [status, settings, appVersion] = await Promise.all([
      window.maxmini.coreStatus(),
      window.maxmini.settingsGet(),
      window.maxmini.appVersion()
    ])
    set({ status, settings, appVersion })
    await get().refreshProfiles()
    await get().refreshNodes()

    // live event subscriptions
    window.maxmini.onStatus((s) => set({ status: s }))
    window.maxmini.onTraffic((t) =>
      set((st) => ({
        traffic: t,
        history: [...st.history.slice(1), { up: t.up, down: t.down }]
      }))
    )
    window.maxmini.onLog((l) => set((st) => ({ logs: [...st.logs.slice(-800), l] })))
    window.maxmini.onNodeTested(({ id, latency }) =>
      set((st) => ({ nodes: st.nodes.map((n) => (n.id === id ? { ...n, latency } : n)) }))
    )
    window.maxmini.onRisk(({ id, risk }) =>
      set((st) => ({ nodes: st.nodes.map((n) => (n.id === id ? { ...n, risk } : n)) }))
    )
    // A background subscription auto-update (P1-3) refreshed profiles/nodes.
    window.maxmini.onProfilesChanged(() => {
      get().refreshProfiles()
      get().refreshNodes()
    })
    // App auto-update state stream (P3-2); the UI reacts in App/Settings.
    window.maxmini.onUpdate((u) => set({ update: u }))
  },

  refreshProfiles: async () => {
    const { profiles, activeProfileId } = await window.maxmini.profilesList()
    set({ profiles, activeProfileId })
  },

  refreshNodes: async () => {
    const nodes = await window.maxmini.nodesList()
    set({ nodes })
  },

  refreshSettings: async () => {
    const settings = await window.maxmini.settingsGet()
    set({ settings })
  },

  toast: (kind, message) => {
    const id = toastSeq++
    set((st) => ({ toasts: [...st.toasts, { id, kind, message }] }))
    setTimeout(() => get().dismissToast(id), 3600)
  },

  dismissToast: (id) => set((st) => ({ toasts: st.toasts.filter((t) => t.id !== id) })),

  setBusy: (b) => set({ busy: b }),

  clearLogs: () => set({ logs: [] })
}))
