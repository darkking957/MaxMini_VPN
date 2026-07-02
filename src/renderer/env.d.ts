/// <reference types="vite/client" />
import type { MaxMiniApi } from '../preload'

declare global {
  interface Window {
    maxmini: MaxMiniApi
  }
}

export {}
