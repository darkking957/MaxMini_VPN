import { app } from 'electron'
import { join } from 'path'
import { readFileSync, writeFileSync, chmodSync, existsSync, mkdirSync } from 'fs'
import type { AppRule, AppSettings, CustomRule, Profile, ProxyNode } from '@shared/types'
import { DEFAULT_SETTINGS, MANUAL_PROFILE_ID } from '@shared/constants'

interface StoreShape {
  settings: AppSettings
  profiles: Profile[]
  nodes: ProxyNode[]
  activeProfileId: string | null
  selectedNodeTag: string | null
  /** User-defined routing rules (P1-1). */
  customRules: CustomRule[]
  /** Per-application routing rules (P2-2). */
  appRules: AppRule[]
  /** Favorited node ids, kept separate so they survive subscription updates. */
  favorites: string[]
}

const DEFAULT_STORE: StoreShape = {
  settings: DEFAULT_SETTINGS,
  profiles: [],
  nodes: [],
  activeProfileId: null,
  selectedNodeTag: null,
  customRules: [],
  appRules: [],
  favorites: []
}

/**
 * Tiny JSON-file backed store persisted to userData. Intentionally dependency
 * free (avoids electron-store) and synchronous — the payload is small.
 */
class Store {
  private file: string
  private data: StoreShape

  constructor() {
    const dir = app.getPath('userData')
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
    this.file = join(dir, 'maxmini-config.json')
    this.data = this.load()
  }

  private load(): StoreShape {
    try {
      if (existsSync(this.file)) {
        const parsed = JSON.parse(readFileSync(this.file, 'utf-8'))
        const settings: AppSettings = { ...DEFAULT_SETTINGS, ...(parsed.settings ?? {}) }
        // Migration: existing installs predate the onboarding wizard. If the
        // saved config already has profiles, treat the user as onboarded so we
        // don't show the first-launch wizard to returning users.
        if (parsed.settings?.onboarded === undefined && (parsed.profiles?.length ?? 0) > 0) {
          settings.onboarded = true
        }
        return { ...DEFAULT_STORE, ...parsed, settings }
      }
    } catch (e) {
      console.error('[store] failed to load, using defaults:', e)
    }
    return structuredClone(DEFAULT_STORE)
  }

  private persist(): void {
    try {
      // Holds node credentials, subscription URLs and risk-provider API keys, so
      // keep the file owner-only. `mode` only bites on create; chmod tightens an
      // already-existing file (e.g. one written before this hardening landed).
      writeFileSync(this.file, JSON.stringify(this.data, null, 2), { encoding: 'utf-8', mode: 0o600 })
      if (process.platform !== 'win32') chmodSync(this.file, 0o600)
    } catch (e) {
      console.error('[store] failed to persist:', e)
    }
  }

  get settings(): AppSettings {
    return this.data.settings
  }

  setSettings(patch: Partial<AppSettings>): AppSettings {
    this.data.settings = { ...this.data.settings, ...patch }
    this.persist()
    return this.data.settings
  }

  get profiles(): Profile[] {
    return this.data.profiles
  }

  get nodes(): ProxyNode[] {
    return this.data.nodes
  }

  get activeProfileId(): string | null {
    return this.data.activeProfileId
  }

  setActiveProfile(id: string | null): void {
    this.data.activeProfileId = id
    this.persist()
  }

  get selectedNodeTag(): string | null {
    return this.data.selectedNodeTag
  }

  setSelectedNode(tag: string | null): void {
    this.data.selectedNodeTag = tag
    this.persist()
  }

  // ---- custom rules (P1-1) ----------------------------------------------
  get customRules(): CustomRule[] {
    return this.data.customRules
  }

  setCustomRules(rules: CustomRule[]): CustomRule[] {
    this.data.customRules = rules
    this.persist()
    return this.data.customRules
  }

  // ---- app rules (P2-2) -------------------------------------------------
  get appRules(): AppRule[] {
    return this.data.appRules
  }

  setAppRules(rules: AppRule[]): AppRule[] {
    this.data.appRules = rules
    this.persist()
    return this.data.appRules
  }

  // ---- favorites (P1-2) -------------------------------------------------
  toggleFavorite(id: string, favorite: boolean): void {
    const set = new Set(this.data.favorites)
    if (favorite) set.add(id)
    else set.delete(id)
    this.data.favorites = [...set]
    this.persist()
  }

  /** Decorate nodes with their subscription group name + favorite flag. */
  private enrich(nodes: ProxyNode[]): ProxyNode[] {
    const fav = new Set(this.data.favorites)
    const nameOf = new Map(this.data.profiles.map((p) => [p.id, p.name]))
    return nodes.map((n) => ({
      ...n,
      group: n.group ?? nameOf.get(n.profileId) ?? '未分组',
      favorite: fav.has(n.id)
    }))
  }

  /** Every node across all profiles, enriched for the UI (P1-2 grouping). */
  allNodes(): ProxyNode[] {
    return this.enrich(this.data.nodes)
  }

  /** Insert or replace a profile and its nodes. */
  upsertProfile(profile: Profile, nodes: ProxyNode[]): void {
    const idx = this.data.profiles.findIndex((p) => p.id === profile.id)
    if (idx >= 0) this.data.profiles[idx] = profile
    else this.data.profiles.push(profile)
    // drop old nodes of this profile, add fresh ones
    this.data.nodes = this.data.nodes.filter((n) => n.profileId !== profile.id).concat(nodes)
    if (!this.data.activeProfileId) this.data.activeProfileId = profile.id
    this.persist()
  }

  deleteProfile(id: string): void {
    this.data.profiles = this.data.profiles.filter((p) => p.id !== id)
    this.data.nodes = this.data.nodes.filter((n) => n.profileId !== id)
    if (this.data.activeProfileId === id) {
      this.data.activeProfileId = this.data.profiles[0]?.id ?? null
    }
    this.persist()
  }

  /** Update a single node in place (e.g. latency / risk cache). */
  patchNode(id: string, patch: Partial<ProxyNode>): void {
    const node = this.data.nodes.find((n) => n.id === id)
    if (node) {
      Object.assign(node, patch)
      this.persist()
    }
  }

  /** Find any node by id (enriched), across every profile. */
  findNode(id: string): ProxyNode | undefined {
    const n = this.data.nodes.find((x) => x.id === id)
    return n ? this.enrich([n])[0] : undefined
  }

  // ---- manual nodes (P2-4) ----------------------------------------------
  /** Lazily create the container profile that holds hand-edited nodes. */
  private ensureManualProfile(): void {
    if (this.data.profiles.some((p) => p.id === MANUAL_PROFILE_ID)) return
    const now = Date.now()
    this.data.profiles.push({
      id: MANUAL_PROFILE_ID,
      name: '手动节点',
      kind: 'links',
      nodeCount: 0,
      updateInterval: 0,
      createdAt: now,
      updatedAt: now
    })
  }

  /** Sync the manual profile's node count + timestamp. */
  private touchManualProfile(): void {
    const p = this.data.profiles.find((x) => x.id === MANUAL_PROFILE_ID)
    if (p) {
      p.nodeCount = this.data.nodes.filter((n) => n.profileId === MANUAL_PROFILE_ID).length
      p.updatedAt = Date.now()
    }
  }

  /** Insert or replace a single hand-edited node (P2-4). Returns the node. */
  upsertNode(node: ProxyNode): ProxyNode {
    this.ensureManualProfile()
    const stored: ProxyNode = { ...node, profileId: MANUAL_PROFILE_ID }
    const idx = this.data.nodes.findIndex((n) => n.id === stored.id)
    if (idx >= 0) this.data.nodes[idx] = { ...this.data.nodes[idx], ...stored }
    else this.data.nodes.push(stored)
    this.touchManualProfile()
    if (!this.data.activeProfileId) this.data.activeProfileId = MANUAL_PROFILE_ID
    this.persist()
    return stored
  }

  /** Delete a single node by id (used for manual nodes). */
  deleteNode(id: string): void {
    const before = this.data.nodes.length
    this.data.nodes = this.data.nodes.filter((n) => n.id !== id)
    if (this.data.nodes.length !== before) {
      this.touchManualProfile()
      this.persist()
    }
  }

  /** Nodes belonging to the active profile (enriched with group + favorite). */
  activeNodes(): ProxyNode[] {
    if (!this.data.activeProfileId) return []
    return this.enrich(this.data.nodes.filter((n) => n.profileId === this.data.activeProfileId))
  }
}

export const store = new Store()
