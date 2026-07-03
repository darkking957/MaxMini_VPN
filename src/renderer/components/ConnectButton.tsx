import { useCallback, useEffect, useRef, useState } from 'react'
import { IconLink, IconPower } from './icons'
import { useT } from '../i18n'

/**
 * ConnectButton — the connect focal point (P4-3 · "像素入侵 pixel invasion").
 *
 * A chamfered-rectangle (对角切角) glass button whose connect arc is a coral wave
 * invading left→right in blocky pixel columns (藏蓝 navy structure → 珊瑚橙 coral
 * live). While the core is coming up the wave advances gradually — slow at first,
 * accelerating — under a repeating scan wave (扫描波); the rim pulses navy→coral as
 * energy builds. The instant the tunnel actually lands, the fill *rushes* the last
 * stretch to full (最后的迅速) as a white-hot glint races across. Once live, a soft
 * shimmer keeps flowing L→R across the fill and the label. Disconnecting drains.
 *
 * The animation is driven off REAL state, not optimism, so the phases map 1:1 to
 * the connect lifecycle. It's all CSS — the component only toggles classes:
 *   .connecting  busy && !on — the pixel-invasion scan (indeterminate advance)
 *   .on          energized — full fill + sustained shimmer + breathing glow
 *   .disconnecting busy && on — draining back to ready
 *   .igniting    transient, ~720ms — the completion rush glint, fired on off→on
 *
 * Honours prefers-reduced-motion (handled in CSS: no scan/steps, plain swap).
 */

const IGNITE_MS = 720

export function ConnectButton(props: {
  on: boolean
  busy: boolean
  onClick: () => void
}): JSX.Element {
  const { on, busy, onClick } = props
  const t = useT()

  const [igniting, setIgniting] = useState(false)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const prevOn = useRef(on)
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

  // Fire the completion rush the moment the tunnel genuinely lands (off→on), so
  // the glint marks a real connect — a failed attempt just drains back to ready.
  useEffect(() => {
    if (!prevOn.current && on && !reduced) {
      setIgniting(true)
      if (timerRef.current) clearTimeout(timerRef.current)
      timerRef.current = setTimeout(() => setIgniting(false), IGNITE_MS)
    }
    prevOn.current = on
  }, [on, reduced])

  const handleClick = useCallback((): void => {
    onClick()
  }, [onClick])

  const connecting = busy && !on // pixel-invasion scan advancing
  const disconnecting = busy && on // draining back to ready
  const energized = on || igniting
  const label = energized
    ? t('dash.btnConnected')
    : busy
      ? t('dash.btnConnecting')
      : t('dash.btnConnect')

  const cls = [
    'connect-btn',
    energized ? 'on' : '',
    connecting ? 'connecting' : '',
    disconnecting ? 'disconnecting' : '',
    igniting ? 'igniting' : ''
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <button
      type="button"
      className={cls}
      disabled={busy}
      onClick={handleClick}
      aria-pressed={on}
      aria-busy={connecting}
      aria-label={label}
    >
      <span className="cbtn-plate" aria-hidden />
      <span className="cbtn-face">
        <span className="cbtn-fill" aria-hidden />
        <span className="cbtn-scan" aria-hidden />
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
