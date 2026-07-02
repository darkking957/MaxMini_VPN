import { execFile } from 'child_process'
import { promisify } from 'util'
import { platform } from 'os'
import { logger } from '../logger'

const run = promisify(execFile)

const WIN_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings'
const BYPASS = 'localhost;127.*;10.*;172.16.*;172.17.*;172.18.*;172.19.*;192.168.*;<local>'

/**
 * Set or clear the OS-level system proxy so all apps route through the local
 * mixed inbound. Windows uses the WinINET registry keys; Linux uses gsettings
 * (GNOME); macOS uses networksetup on the primary service.
 */
export async function setSystemProxy(enable: boolean, port: number): Promise<void> {
  const os = platform()
  try {
    if (os === 'win32') await setWindows(enable, port)
    else if (os === 'darwin') await setMac(enable, port)
    else await setLinux(enable, port)
    logger.info(enable ? `已开启系统代理 127.0.0.1:${port}` : '已关闭系统代理')
  } catch (e: any) {
    logger.error(`系统代理设置失败：${e?.message ?? e}`)
    throw e
  }
}

async function setWindows(enable: boolean, port: number): Promise<void> {
  if (enable) {
    await run('reg', ['add', WIN_KEY, '/v', 'ProxyServer', '/t', 'REG_SZ', '/d', `127.0.0.1:${port}`, '/f'])
    await run('reg', ['add', WIN_KEY, '/v', 'ProxyOverride', '/t', 'REG_SZ', '/d', BYPASS, '/f'])
    await run('reg', ['add', WIN_KEY, '/v', 'ProxyEnable', '/t', 'REG_DWORD', '/d', '1', '/f'])
  } else {
    await run('reg', ['add', WIN_KEY, '/v', 'ProxyEnable', '/t', 'REG_DWORD', '/d', '0', '/f'])
  }
  // best-effort: nudge WinINET to reload settings for running apps
  await refreshWinInet().catch(() => {})
}

/**
 * Broadcast an InternetSetOption refresh so already-running apps pick up the
 * new proxy immediately. Uses a tiny inline C# helper via PowerShell so we
 * don't need a native addon.
 */
async function refreshWinInet(): Promise<void> {
  const ps = [
    '$sig = @"',
    '[System.Runtime.InteropServices.DllImport("wininet.dll", SetLastError=true)]',
    'public static extern bool InternetSetOption(IntPtr hInternet, int dwOption, IntPtr lpBuffer, int dwBufferLength);',
    '"@',
    'try {',
    '  $w = Add-Type -MemberDefinition $sig -Name WinInet -Namespace Pinvoke -PassThru',
    '  [void]$w::InternetSetOption([IntPtr]::Zero, 39, [IntPtr]::Zero, 0)',
    '  [void]$w::InternetSetOption([IntPtr]::Zero, 37, [IntPtr]::Zero, 0)',
    '} catch {}'
  ].join('\n')
  await run('powershell', ['-NoProfile', '-NonInteractive', '-Command', ps])
}

async function setMac(enable: boolean, port: number): Promise<void> {
  // discover the primary active network service
  const { stdout } = await run('networksetup', ['-listallnetworkservices'])
  const services = stdout.split('\n').slice(1).map((s) => s.trim()).filter(Boolean).filter((s) => !s.startsWith('*'))
  const service = services[0] ?? 'Wi-Fi'
  if (enable) {
    await run('networksetup', ['-setwebproxy', service, '127.0.0.1', String(port)])
    await run('networksetup', ['-setsecurewebproxy', service, '127.0.0.1', String(port)])
    await run('networksetup', ['-setsocksfirewallproxy', service, '127.0.0.1', String(port)])
  } else {
    await run('networksetup', ['-setwebproxystate', service, 'off'])
    await run('networksetup', ['-setsecurewebproxystate', service, 'off'])
    await run('networksetup', ['-setsocksfirewallproxystate', service, 'off'])
  }
}

async function setLinux(enable: boolean, port: number): Promise<void> {
  // GNOME / gsettings — the most common desktop case
  const set = (schema: string, key: string, value: string) =>
    run('gsettings', ['set', schema, key, value])
  if (enable) {
    await set('org.gnome.system.proxy', 'mode', 'manual')
    for (const p of ['http', 'https']) {
      await set(`org.gnome.system.proxy.${p}`, 'host', '127.0.0.1')
      await set(`org.gnome.system.proxy.${p}`, 'port', String(port))
    }
    await set('org.gnome.system.proxy.socks', 'host', '127.0.0.1')
    await set('org.gnome.system.proxy.socks', 'port', String(port))
  } else {
    await set('org.gnome.system.proxy', 'mode', 'none')
  }
}
