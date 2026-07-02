import { useApp } from '../store'
import { zh } from './zh'
import { en } from './en'

export type Lang = 'zh' | 'en'
export type TKey = keyof typeof zh
export type TVars = Record<string, string | number>

const DICTS: Record<Lang, typeof zh> = { zh, en }

/** Resolve a key for a given language, filling `{placeholder}` variables. */
export function translate(lang: Lang, key: TKey, vars?: TVars): string {
  const dict = DICTS[lang] ?? zh
  let s: string = dict[key] ?? zh[key] ?? key
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      s = s.split(`{${k}}`).join(String(v))
    }
  }
  return s
}

/**
 * `const t = useT()` then `t('nav.dashboard')`. Reactive to settings.language,
 * so switching the language in Settings re-renders every string live (P1-4).
 */
export function useT(): (key: TKey, vars?: TVars) => string {
  const lang = useApp((s) => s.settings?.language ?? 'zh')
  return (key: TKey, vars?: TVars) => translate(lang, key, vars)
}
