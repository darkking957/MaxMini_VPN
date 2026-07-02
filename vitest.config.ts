import { resolve } from 'path'
import { defineConfig } from 'vitest/config'

// Unit tests run in plain Node (no Electron). `@shared/*` mirrors the app alias,
// and `electron` is stubbed so modules that transitively touch `app.getPath`
// (e.g. core/paths.ts, pulled in by config-gen.ts) load without a real runtime.
export default defineConfig({
  resolve: {
    alias: {
      '@shared': resolve('src/shared'),
      electron: resolve('test/stubs/electron.ts')
    }
  },
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node'
  }
})
