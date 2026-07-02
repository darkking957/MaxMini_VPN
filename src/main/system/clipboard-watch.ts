import { clipboard } from 'electron'
import { store } from '../store'

/** Share-link schemes we recognise in the clipboard (P2-5). */
const LINK_RE = /(?:vmess|vless|trojan|ss|hysteria2|hy2|tuic):\/\/\S+/i

/**
 * Watches the clipboard for proxy share links and notifies the renderer so it
 * can offer a one-click import (P2-5). Gated by the `clipboardWatch` setting;
 * only fires once per distinct clipboard value.
 */
export class ClipboardWatcher {
  private timer: ReturnType<typeof setInterval> | null = null
  private last = ''

  constructor(private onDetect: (link: string) => void) {}

  /** (Re)arm from the current setting. Safe to call repeatedly. */
  start(): void {
    this.stop()
    if (!store.settings.clipboardWatch) return
    // Seed with the current contents so we don't fire on whatever is already there.
    this.last = safeRead()
    this.timer = setInterval(() => this.tick(), 1200)
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
  }

  /** Re-read the setting and re-arm — call after the user toggles it. */
  reschedule(): void {
    this.start()
  }

  private tick(): void {
    const text = safeRead()
    if (!text || text === this.last) return
    this.last = text
    if (LINK_RE.test(text.trim())) this.onDetect(text.trim())
  }
}

function safeRead(): string {
  try {
    return clipboard.readText()
  } catch {
    return ''
  }
}
