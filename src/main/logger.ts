import { EventEmitter } from 'events'
import { createWriteStream, existsSync, mkdirSync, renameSync, rmSync, statSync, type WriteStream } from 'fs'
import type { LogLine } from '@shared/types'
import { coreLogPath, runtimeDir } from './core/paths'

/** Rotate the log file once it grows past this size, keeping MAX_FILES copies. */
const MAX_SIZE = 2 * 1024 * 1024 // 2 MB
const MAX_FILES = 3 // core.log + core.log.1 + core.log.2

/**
 * Central log bus. App-level logs and parsed core logs both flow through here;
 * the IPC layer subscribes and forwards to the renderer, and every line is also
 * appended to a size-rotated `core.log` on disk (P3-4) so problems are still
 * diagnosable after the app closes and can be bundled into the diagnostics
 * export. File I/O is best-effort — a failure to write never breaks the app.
 */
class Logger extends EventEmitter {
  private buffer: LogLine[] = []
  private readonly max = 2000

  private stream: WriteStream | null = null
  private bytes = 0
  private fileReady = false

  push(level: string, message: string): void {
    const line: LogLine = { ts: Date.now(), level, message }
    this.buffer.push(line)
    if (this.buffer.length > this.max) this.buffer.shift()
    this.emit('log', line)
    this.writeToFile(line)
  }

  info(msg: string): void {
    this.push('info', msg)
    console.log('[info]', msg)
  }

  warn(msg: string): void {
    this.push('warn', msg)
    console.warn('[warn]', msg)
  }

  error(msg: string): void {
    this.push('error', msg)
    console.error('[error]', msg)
  }

  recent(): LogLine[] {
    return this.buffer.slice(-500)
  }

  // ---- file sink with size rotation (P3-4) --------------------------------
  /** Lazily open the log stream (needs `app` ready for the userData path). */
  private ensureStream(): boolean {
    if (this.stream) return true
    try {
      const dir = runtimeDir()
      if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
      const path = coreLogPath()
      this.bytes = existsSync(path) ? statSync(path).size : 0
      this.stream = createWriteStream(path, { flags: 'a' })
      this.stream.on('error', () => {
        this.stream = null
        this.fileReady = false
      })
      this.fileReady = true
      return true
    } catch {
      this.fileReady = false
      return false
    }
  }

  private writeToFile(line: LogLine): void {
    try {
      if (!this.ensureStream() || !this.stream) return
      const text = `${new Date(line.ts).toISOString()} [${line.level}] ${line.message}\n`
      const size = Buffer.byteLength(text)
      if (this.bytes + size > MAX_SIZE) this.rotate()
      if (!this.stream) return
      this.stream.write(text)
      this.bytes += size
    } catch {
      /* logging must never throw */
    }
  }

  /** Shift core.log → core.log.1 → … and start a fresh core.log. */
  private rotate(): void {
    try {
      this.stream?.end()
      this.stream = null
      const base = coreLogPath()
      // drop the oldest, then shuffle each file up by one index
      rmSync(`${base}.${MAX_FILES - 1}`, { force: true })
      for (let i = MAX_FILES - 2; i >= 1; i--) {
        if (existsSync(`${base}.${i}`)) renameSync(`${base}.${i}`, `${base}.${i + 1}`)
      }
      if (existsSync(base)) renameSync(base, `${base}.1`)
    } catch {
      /* if rotation fails we simply reopen and keep appending */
    } finally {
      this.bytes = 0
      this.ensureStream()
    }
  }
}

export const logger = new Logger()
