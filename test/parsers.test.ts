import { describe, it, expect } from 'vitest'
import {
  b64decode,
  looksBase64,
  parseLink,
  parseLinks,
  parseClashYaml,
  parseContent
} from '../src/main/profiles/parsers'

const PID = 'test-profile'

/** Standard-base64 encode a UTF-8 string (helper for building test fixtures). */
const b64 = (s: string): string => Buffer.from(s, 'utf-8').toString('base64')

describe('b64decode / looksBase64', () => {
  it('decodes standard and url-safe base64', () => {
    expect(b64decode(b64('hello://world'))).toBe('hello://world')
    // url-safe (- _) without padding
    const urlSafe = Buffer.from('a+b/c==xx', 'utf-8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
    expect(b64decode(urlSafe)).toBe('a+b/c==xx')
  })

  it('detects a base64 blob of links vs a plain link', () => {
    expect(looksBase64(b64('trojan://pw@1.1.1.1:443#A\nvmess://payloadgoeshere'))).toBe(true)
    expect(looksBase64('vmess://plain-link')).toBe(false)
    expect(looksBase64('not really base64!!!')).toBe(false)
  })
})

describe('parseLink — vmess', () => {
  const vmess =
    'vmess://' +
    b64(
      JSON.stringify({
        v: '2',
        ps: 'HK-VMESS',
        add: '1.2.3.4',
        port: '443',
        id: '11111111-2222-3333-4444-555555555555',
        aid: '0',
        net: 'ws',
        path: '/wspath',
        host: 'cdn.example.com',
        tls: 'tls',
        scy: 'auto',
        sni: 'sni.example.com'
      })
    )

  it('parses a ws+tls vmess share link', () => {
    const n = parseLink(vmess, PID)!
    expect(n).toBeTruthy()
    expect(n.type).toBe('vmess')
    expect(n.name).toBe('HK-VMESS')
    expect(n.server).toBe('1.2.3.4')
    expect(n.port).toBe(443)
    expect(n.profileId).toBe(PID)
    expect(n.raw.type).toBe('vmess')
    expect(n.raw.uuid).toBe('11111111-2222-3333-4444-555555555555')
    expect(n.raw.tag).toBe('HK-VMESS')
    expect((n.raw.transport as any).type).toBe('ws')
    expect((n.raw.transport as any).path).toBe('/wspath')
    expect((n.raw.transport as any).headers.Host).toBe('cdn.example.com')
    expect((n.raw.tls as any).enabled).toBe(true)
    expect((n.raw.tls as any).server_name).toBe('sni.example.com')
  })

  it('returns null for malformed vmess payloads', () => {
    expect(parseLink('vmess://' + b64('not json'), PID)).toBeNull()
    expect(parseLink('vmess://', PID)).toBeNull()
  })
})

describe('parseLink — vless', () => {
  it('parses reality + ws + flow', () => {
    const link =
      'vless://11111111-2222-3333-4444-555555555555@5.6.7.8:8443' +
      '?security=reality&pbk=PUBKEY123&sid=abcd&fp=chrome&type=ws&path=%2Fvl&host=h.example.com&flow=xtls-rprx-vision#VLESS-R'
    const n = parseLink(link, PID)!
    expect(n.type).toBe('vless')
    expect(n.name).toBe('VLESS-R')
    expect(n.server).toBe('5.6.7.8')
    expect(n.port).toBe(8443)
    expect(n.raw.uuid).toBe('11111111-2222-3333-4444-555555555555')
    expect(n.raw.flow).toBe('xtls-rprx-vision')
    const tls = n.raw.tls as any
    expect(tls.enabled).toBe(true)
    expect(tls.reality.enabled).toBe(true)
    expect(tls.reality.public_key).toBe('PUBKEY123')
    expect(tls.reality.short_id).toBe('abcd')
    expect(tls.utls.fingerprint).toBe('chrome')
    const tr = n.raw.transport as any
    expect(tr.type).toBe('ws')
    expect(tr.path).toBe('/vl')
    expect(tr.headers.Host).toBe('h.example.com')
  })
})

describe('parseLink — trojan', () => {
  it('parses trojan with ws transport, defaulting TLS on', () => {
    const n = parseLink('trojan://secretpass@9.9.9.9:443?type=ws&path=%2Ftj&host=tj.example.com#Trojan', PID)!
    expect(n.type).toBe('trojan')
    expect(n.name).toBe('Trojan')
    expect(n.raw.password).toBe('secretpass')
    expect((n.raw.tls as any).enabled).toBe(true)
    expect((n.raw.transport as any).type).toBe('ws')
  })
})

describe('parseLink — shadowsocks', () => {
  it('parses SIP002 (base64 userinfo)', () => {
    const link = 'ss://' + b64('aes-256-gcm:password123') + '@3.3.3.3:8388#SS-SIP002'
    const n = parseLink(link, PID)!
    expect(n.type).toBe('shadowsocks')
    expect(n.name).toBe('SS-SIP002')
    expect(n.server).toBe('3.3.3.3')
    expect(n.port).toBe(8388)
    expect(n.raw.method).toBe('aes-256-gcm')
    expect(n.raw.password).toBe('password123')
  })

  it('parses the legacy fully-base64 form', () => {
    const link = 'ss://' + b64('aes-128-gcm:pw@4.4.4.4:8389') + '#SS-Legacy'
    const n = parseLink(link, PID)!
    expect(n.type).toBe('shadowsocks')
    expect(n.name).toBe('SS-Legacy')
    expect(n.server).toBe('4.4.4.4')
    expect(n.port).toBe(8389)
    expect(n.raw.method).toBe('aes-128-gcm')
    expect(n.raw.password).toBe('pw')
  })
})

describe('parseLink — hysteria2', () => {
  it('parses hysteria2:// with obfs', () => {
    const n = parseLink('hysteria2://pw@6.6.6.6:443?sni=hy.example.com&obfs=salamander&obfs-password=oo#HY2', PID)!
    expect(n.type).toBe('hysteria2')
    expect(n.raw.password).toBe('pw')
    expect((n.raw.tls as any).server_name).toBe('hy.example.com')
    expect((n.raw.obfs as any).type).toBe('salamander')
    expect((n.raw.obfs as any).password).toBe('oo')
  })

  it('accepts the hy2:// alias', () => {
    const n = parseLink('hy2://pw@6.6.6.6:443#HY2Alias', PID)!
    expect(n.type).toBe('hysteria2')
    expect(n.port).toBe(443)
  })
})

describe('parseLink — tuic', () => {
  it('parses uuid:password credential + alpn', () => {
    const n = parseLink('tuic://uuid-x:passw@7.7.7.7:443?congestion_control=bbr&alpn=h3&sni=tuic.example.com#TUIC', PID)!
    expect(n.type).toBe('tuic')
    expect(n.raw.uuid).toBe('uuid-x')
    expect(n.raw.password).toBe('passw')
    expect(n.raw.congestion_control).toBe('bbr')
    expect((n.raw.tls as any).alpn).toEqual(['h3'])
    expect((n.raw.tls as any).server_name).toBe('tuic.example.com')
  })
})

describe('parseLink — unsupported', () => {
  it('returns null for unknown schemes', () => {
    expect(parseLink('http://example.com', PID)).toBeNull()
    expect(parseLink('garbage', PID)).toBeNull()
  })
})

describe('parseLinks', () => {
  it('parses many lines and de-duplicates identical nodes', () => {
    const one = 'trojan://p@1.1.1.1:443#A'
    const nodes = parseLinks([one, one, 'ss://' + b64('aes-256-gcm:x') + '@2.2.2.2:8388#B', 'bogus'].join('\n'), PID)
    expect(nodes.length).toBe(2)
    expect(nodes.map((n) => n.type).sort()).toEqual(['shadowsocks', 'trojan'])
  })
})

describe('parseClashYaml', () => {
  const yaml = `proxies:
  - name: CY-VMESS
    type: vmess
    server: 9.9.9.9
    port: 443
    uuid: uuid-cy
    alterId: 0
    cipher: auto
    network: ws
    ws-opts:
      path: /cypath
      headers:
        Host: cy.host
    tls: true
    servername: cy.sni
  - name: CY-SS
    type: ss
    server: 8.8.8.8
    port: 8388
    cipher: aes-128-gcm
    password: cypw
  - name: CY-TROJAN
    type: trojan
    server: 7.7.7.7
    port: 443
    password: cytj
    sni: cy.trojan
`

  it('converts clash proxies into sing-box nodes', () => {
    const nodes = parseClashYaml(yaml, PID)
    expect(nodes.length).toBe(3)
    const vmess = nodes.find((n) => n.name === 'CY-VMESS')!
    expect(vmess.type).toBe('vmess')
    expect(vmess.raw.uuid).toBe('uuid-cy')
    expect((vmess.raw.transport as any).type).toBe('ws')
    expect((vmess.raw.transport as any).path).toBe('/cypath')
    expect((vmess.raw.tls as any).server_name).toBe('cy.sni')

    const ss = nodes.find((n) => n.name === 'CY-SS')!
    expect(ss.type).toBe('shadowsocks')
    expect(ss.raw.method).toBe('aes-128-gcm')
    expect(ss.raw.password).toBe('cypw')

    const tj = nodes.find((n) => n.name === 'CY-TROJAN')!
    expect(tj.type).toBe('trojan')
    expect((tj.raw.tls as any).server_name).toBe('cy.trojan')
  })

  it('returns [] for non-clash / invalid yaml', () => {
    expect(parseClashYaml('not: a proxy list', PID)).toEqual([])
    expect(parseClashYaml(':::broken', PID)).toEqual([])
  })
})

describe('parseContent — format auto-detection', () => {
  it('detects clash yaml', () => {
    const yaml = 'proxies:\n  - {name: X, type: trojan, server: 1.1.1.1, port: 443, password: p}\n'
    const nodes = parseContent(yaml, PID)
    expect(nodes.length).toBe(1)
    expect(nodes[0].type).toBe('trojan')
  })

  it('detects a base64 subscription blob', () => {
    const blob = b64('trojan://p@1.1.1.1:443#A\nss://' + b64('aes-256-gcm:x') + '@2.2.2.2:8388#B')
    const nodes = parseContent(blob, PID)
    expect(nodes.length).toBe(2)
  })

  it('detects a plain list of share links', () => {
    const nodes = parseContent('trojan://p@1.1.1.1:443#A\nhy2://q@2.2.2.2:443#B', PID)
    expect(nodes.length).toBe(2)
  })

  it('returns [] for empty input', () => {
    expect(parseContent('   ', PID)).toEqual([])
  })
})

describe('stable ids', () => {
  it('produces identical ids for identical links (survives re-import)', () => {
    const a = parseLink('trojan://p@1.1.1.1:443#Name-One', PID)!
    const b = parseLink('trojan://p@1.1.1.1:443#Name-Two', PID)!
    // id derives from host+port+credential, not the display name
    expect(a.id).toBe(b.id)
  })
})
