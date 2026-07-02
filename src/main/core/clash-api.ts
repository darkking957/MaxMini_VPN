import { logger } from '../logger'
import type { Connection } from '@shared/types'

/**
 * Thin client for sing-box's built-in clash_api (Clash-compatible RESTful
 * controller). Handles proxy switching, delay tests, mode changes, and the
 * streaming traffic / log endpoints.
 */
export class ClashApi {
  private base: string
  /** Bearer token guarding the controller; empty = unauthenticated (legacy). */
  private secret = ''

  constructor(port: number) {
    this.base = `http://127.0.0.1:${port}`
  }

  setPort(port: number): void {
    this.base = `http://127.0.0.1:${port}`
  }

  /** Set the clash_api secret baked into the running config. */
  setSecret(secret: string): void {
    this.secret = secret
  }

  /** Authorization header for the controller, when a secret is configured. */
  private auth(): Record<string, string> {
    return this.secret ? { Authorization: `Bearer ${this.secret}` } : {}
  }

  private async req<T>(path: string, init?: RequestInit): Promise<T | null> {
    try {
      const res = await fetch(this.base + path, {
        ...init,
        headers: { 'Content-Type': 'application/json', ...this.auth(), ...(init?.headers ?? {}) },
        signal: AbortSignal.timeout(15000)
      })
      if (!res.ok) return null
      const text = await res.text()
      return text ? (JSON.parse(text) as T) : ({} as T)
    } catch {
      return null
    }
  }

  async version(): Promise<string | null> {
    const v = await this.req<{ version: string }>('/version')
    return v?.version ?? null
  }

  async getProxies(): Promise<Record<string, any> | null> {
    const r = await this.req<{ proxies: Record<string, any> }>('/proxies')
    return r?.proxies ?? null
  }

  /** Set the active outbound of a selector. */
  async selectProxy(selector: string, name: string): Promise<boolean> {
    const r = await this.req(`/proxies/${encodeURIComponent(selector)}`, {
      method: 'PUT',
      body: JSON.stringify({ name })
    })
    return r !== null
  }

  /** Test the delay of one outbound. Returns ms, or -1 on failure. */
  async delay(name: string, url: string, timeout = 5000): Promise<number> {
    const qs = `?url=${encodeURIComponent(url)}&timeout=${timeout}`
    const r = await this.req<{ delay: number }>(`/proxies/${encodeURIComponent(name)}/delay${qs}`)
    return r && typeof r.delay === 'number' ? r.delay : -1
  }

  /** Switch routing mode (Rule / Global / Direct). */
  async setMode(mode: 'Rule' | 'Global' | 'Direct'): Promise<boolean> {
    const r = await this.req('/configs', { method: 'PATCH', body: JSON.stringify({ mode }) })
    return r !== null
  }

  /** Close a single active connection by id (clash-api DELETE). */
  async closeConnection(id: string): Promise<boolean> {
    const r = await this.req(`/connections/${encodeURIComponent(id)}`, { method: 'DELETE' })
    return r !== null
  }

  /** Close every active connection at once. */
  async closeAllConnections(): Promise<boolean> {
    const r = await this.req('/connections', { method: 'DELETE' })
    return r !== null
  }

  async getConnections(): Promise<Connection[]> {
    const r = await this.req<{ connections: any[] }>('/connections')
    if (!r?.connections) return []
    return r.connections.map((c) => ({
      id: c.id,
      host: `${c.metadata?.host || c.metadata?.destinationIP || '?'}:${c.metadata?.destinationPort || ''}`,
      network: c.metadata?.network ?? '',
      type: c.metadata?.type ?? '',
      chain: c.chains ?? [],
      rule: c.rule ?? '',
      upload: c.upload ?? 0,
      download: c.download ?? 0,
      start: new Date(c.start).getTime() || Date.now()
    }))
  }

  /**
   * Subscribe to the newline-delimited-JSON traffic stream. Returns a stop fn.
   * Reconnects are the caller's responsibility (call again after core restart).
   */
  streamTraffic(onSample: (up: number, down: number) => void): () => void {
    return this.stream('/traffic', (obj) => {
      if (typeof obj.up === 'number' && typeof obj.down === 'number') onSample(obj.up, obj.down)
    })
  }

  streamLogs(onLog: (level: string, message: string) => void): () => void {
    return this.stream('/logs?level=info', (obj) => {
      if (obj.payload) onLog(obj.type ?? 'info', obj.payload)
    })
  }

  private stream(path: string, onObj: (obj: any) => void): () => void {
    const controller = new AbortController()
    ;(async () => {
      try {
        const res = await fetch(this.base + path, { signal: controller.signal, headers: this.auth() })
        if (!res.ok || !res.body) return
        const reader = res.body.getReader()
        const decoder = new TextDecoder()
        let buf = ''
        // eslint-disable-next-line no-constant-condition
        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          buf += decoder.decode(value, { stream: true })
          let idx: number
          while ((idx = buf.indexOf('\n')) >= 0) {
            const line = buf.slice(0, idx).trim()
            buf = buf.slice(idx + 1)
            if (!line) continue
            try {
              onObj(JSON.parse(line))
            } catch {
              /* ignore malformed line */
            }
          }
        }
      } catch (e: any) {
        if (e?.name !== 'AbortError') logger.warn(`clash-api stream ${path} 断开：${e?.message ?? e}`)
      }
    })()
    return () => controller.abort()
  }
}
