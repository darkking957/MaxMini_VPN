// Minimal Electron stub for unit tests. Only the surface the tested modules
// touch is implemented — currently just `app` path lookups used by core/paths.ts.
export const app = {
  getPath: (name: string): string => `/tmp/maxmini-test/${name}`,
  getAppPath: (): string => '/tmp/maxmini-test/app',
  getVersion: (): string => '0.0.0-test',
  isPackaged: false
}
