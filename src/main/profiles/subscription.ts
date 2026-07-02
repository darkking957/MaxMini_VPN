import { createHash } from 'crypto'
import { readFileSync } from 'fs'
import type { Profile, ProxyNode, Result } from '@shared/types'
import { parseContent } from './parsers'
import { logger } from '../logger'

/** Parse the `subscription-userinfo` response header (bytes + expiry). */
function parseUserInfo(header: string | null): Profile['traffic'] | undefined {
  if (!header) return undefined
  const info: Record<string, number> = {}
  for (const part of header.split(';')) {
    const [k, v] = part.split('=').map((s) => s.trim())
    if (k && v) info[k] = Number(v)
  }
  return {
    upload: info.upload ?? 0,
    download: info.download ?? 0,
    total: info.total ?? 0,
    expire: info.expire ?? 0
  }
}

function profileIdFor(seed: string): string {
  return createHash('sha1').update(seed).digest('hex').slice(0, 12)
}

/** Fetch and parse a subscription URL into a profile + nodes. */
export async function importSubscription(url: string, name?: string): Promise<Result<{ profile: Profile; nodes: ProxyNode[] }>> {
  try {
    const id = profileIdFor(url)
    const res = await fetch(url, {
      headers: { 'User-Agent': 'MaxMini-VPN/0.1 (sing-box; clash-meta)' },
      redirect: 'follow',
      signal: AbortSignal.timeout(20000)
    })
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` }
    const text = await res.text()
    const nodes = parseContent(text, id)
    if (!nodes.length) return { ok: false, error: '订阅内容中未解析到任何可用节点' }
    const now = Date.now()
    const profile: Profile = {
      id,
      name: name?.trim() || new URL(url).hostname,
      kind: 'subscription',
      url,
      nodeCount: nodes.length,
      updateInterval: 1440,
      createdAt: now,
      updatedAt: now,
      traffic: parseUserInfo(res.headers.get('subscription-userinfo'))
    }
    logger.info(`导入订阅 ${profile.name}：${nodes.length} 个节点`)
    return { ok: true, data: { profile, nodes } }
  } catch (e: any) {
    logger.error(`订阅导入失败：${e?.message ?? e}`)
    return { ok: false, error: e?.message ?? String(e) }
  }
}

/** Import from raw pasted text (clipboard) — links / base64 / yaml. */
export function importText(text: string, name?: string): Result<{ profile: Profile; nodes: ProxyNode[] }> {
  const id = profileIdFor(text.slice(0, 64) + text.length)
  const nodes = parseContent(text, id)
  if (!nodes.length) return { ok: false, error: '未从文本中解析到任何节点' }
  const now = Date.now()
  const profile: Profile = {
    id,
    name: name?.trim() || `剪贴板导入 ${nodes.length} 节点`,
    kind: 'links',
    nodeCount: nodes.length,
    updateInterval: 0,
    createdAt: now,
    updatedAt: now
  }
  return { ok: true, data: { profile, nodes } }
}

/** Import from a local file path (clash yaml / links / base64). */
export function importFile(path: string, name?: string): Result<{ profile: Profile; nodes: ProxyNode[] }> {
  try {
    const text = readFileSync(path, 'utf-8')
    const id = profileIdFor(path)
    const nodes = parseContent(text, id)
    if (!nodes.length) return { ok: false, error: '文件中未解析到任何节点' }
    const now = Date.now()
    const profile: Profile = {
      id,
      name: name?.trim() || path.split(/[/\\]/).pop() || '本地配置',
      kind: 'local',
      nodeCount: nodes.length,
      updateInterval: 0,
      createdAt: now,
      updatedAt: now
    }
    return { ok: true, data: { profile, nodes } }
  } catch (e: any) {
    return { ok: false, error: e?.message ?? String(e) }
  }
}
