import { useCallback, useEffect, useRef, useState } from 'react'
import { IconLink, IconPower } from './icons'
import { useT } from '../i18n'

/**
 * ConnectButton — the connect focal point (P4-2 · "ULTRA sweep").
 *
 * A chamfered-rectangle (对角切角) glass button. Connecting plays a left→right
 * light sweep modelled on Claude Code's "ultra mode" toggle: a white-hot glint
 * races across the button while the energized coral fill wipes in left→right
 * behind it (a clip-path transition); once live, a slower shimmer keeps flowing
 * L→R across both the fill and the label text. Disconnecting drains the fill.
 *
 * It's all CSS — the component only toggles two classes:
 *   .on        energized state (drives the fill wipe + sustained shimmer + glow)
 *   .igniting  transient, ~760ms — fires the one-shot activation glint + settle
 *
 * The resting look is prop-driven (on / busy), so a failed connect just wipes
 * back to the ready state. Honours prefers-reduced-motion (no sweep, plain swap).
 */

const IGNITE_MS = 760

export function ConnectButton(props: {
  on: boolean
  busy: boolean
  onClick: () => void
}): JSX.Element {
  const { on, busy, onClick } = props
  const t = useT()

  const [igniting, setIgniting] = useState(false)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const reduced = useRef(
    typeof window !== 'undefined' &&
      !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  ).current

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current)
    },
    []
  )

  const handleClick = useCallback((): void => {
    if (igniting) return
    onClick()
    // The activation glint only reads on the off→on sweep; disconnect just drains.
    if (!reduced && !on) {
      setIgniting(true)
      if (timerRef.current) clearTimeout(timerRef.current)
      timerRef.current = setTimeout(() => setIgniting(false), IGNITE_MS)
    }
  }, [igniting, on, reduced, onClick])

  // Optimistically energize the moment the sweep fires, so the fill wipes in
  // under the glint; if the connect fails, `on` stays false and it wipes back.
  const energized = on || igniting
  const label = energized
    ? t('dash.btnConnected')
    : busy
      ? t('dash.btnConnecting')
      : t('dash.btnConnect')

  const cls = ['connect-btn', energized ? 'on' : '', igniting ? 'igniting' : '']
    .filter(Boolean)
    .join(' ')

  return (
    <button
      type="button"
      className={cls}
      disabled={busy && !igniting}
      onClick={handleClick}
      aria-pressed={on}
      aria-label={label}
    >
      <span className="cbtn-plate" aria-hidden />
      <span className="cbtn-face">
        <span className="cbtn-fill" aria-hidden />
        <span className="cbtn-shimmer" aria-hidden />
        <span className="cbtn-glint" aria-hidden />
        <span className="cbtn-content">
          <span className="cbtn-ico">{energized ? <IconLink size={26} /> : <IconPower size={26} />}</span>
          <span className="cbtn-label">{label}</span>
        </span>
      </span>
    </button>
  )
}
