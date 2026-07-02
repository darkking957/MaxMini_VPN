import { useCallback, useEffect, useRef, useState } from 'react'
import { IconLink, IconPower } from './icons'
import { useT } from '../i18n'

/**
 * ConnectButton — the connect focal point (P4-2 · "High-Energy Particle Reassembly").
 *
 * A chamfered-rectangle (对角切角) glass button that, on connect, "shatters" its
 * surface into a swarm of geometric light particles, swirls them back through a
 * vortex, and snaps them into a solid, glowing connected state. The choreography
 * is a four-phase timeline drawn on an overflowing <canvas> so the burst can bloom
 * past the button edges:
 *
 *   burst    (0 – 140ms)   particles erupt radially outward + a pulse ring fires
 *   vortex   (140 – 680ms) they spiral back under central gravity; a glyph in the
 *                          core high-frequency-scrambles (░▒▓█ ◈⬡) — "recomputing"
 *   lock     (680 – 1000ms) particles snap to their home cells (ease-out-back) and
 *                          dissolve into the solid fill as the label springs in
 *
 * The button's resting look is 100% prop-driven (on / busy); the canvas is a
 * purely additive overlay, so a failed connect just falls back to the ready state.
 * Colours are read live from the CSS accent vars, so re-picking the accent in
 * Settings re-tints the particles too. Honours prefers-reduced-motion (no canvas).
 */

const CHAMFER = 20 // keep in sync with --cbtn-chamfer in theme.css
const PAD = 96 // canvas bleed around the button so the burst can overflow

const T_BURST = 140
const T_VORTEX = 540
const T_LOCK = 320
const T_CONNECT = T_BURST + T_VORTEX + T_LOCK
const T_DISSOLVE = 460

const TWO_PI = Math.PI * 2
const GLYPHS = ['░', '▒', '▓', '█', '◈', '◆', '⬡', '⬢', '▚', '▦', '◧', '◫', '⬣', '▧']

type Phase = 'idle' | 'burst' | 'vortex' | 'solidify' | 'dissolve'

type Particle = {
  tx: number // home (canvas coords) — where it locks
  ty: number
  ang: number // radial angle from centre
  baseR: number // radius of home from centre
  exR: number // explode radius
  spin: number // vortex turns (signed)
  size: number
  shape: 0 | 1 // 0 = hexagon, 1 = square
  rot: number
  rotSp: number
  seed: number
  tint: number // 0..1 — per-particle blend between the two accent colours
}

const easeOutExpo = (x: number): number => (x >= 1 ? 1 : 1 - Math.pow(2, -10 * x))
const easeOutCubic = (x: number): number => 1 - Math.pow(1 - x, 3)
const easeInCubic = (x: number): number => x * x * x
const easeInOutCubic = (x: number): number =>
  x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2
const easeOutBack = (x: number): number => {
  const c1 = 1.70158
  const c3 = c1 + 1
  const t = x - 1
  return 1 + c3 * t * t * t + c1 * t * t
}

/** Parse `#rrggbb` (or an `rgb()/rgba()` string) from a CSS var into [r,g,b]. */
function parseColor(v: string): [number, number, number] {
  const s = v.trim()
  const hex = /^#?([0-9a-f]{6})$/i.exec(s)
  if (hex) {
    const n = parseInt(hex[1], 16)
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
  }
  const m = /(\d+)[,\s]+(\d+)[,\s]+(\d+)/.exec(s)
  if (m) return [+m[1], +m[2], +m[3]]
  return [255, 111, 94]
}

export function ConnectButton(props: {
  on: boolean
  busy: boolean
  onClick: () => void
}): JSX.Element {
  const { on, busy, onClick } = props
  const t = useT()

  const btnRef = useRef<HTMLButtonElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const rafRef = useRef(0)
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([])
  const scrIntRef = useRef<ReturnType<typeof setInterval> | null>(null)

  const [phase, setPhase] = useState<Phase>('idle')
  const [scramble, setScramble] = useState('')
  const reduced = useRef(
    typeof window !== 'undefined' &&
      !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  ).current

  const stopFx = useCallback(() => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current)
    rafRef.current = 0
    if (scrIntRef.current) clearInterval(scrIntRef.current)
    scrIntRef.current = null
    timersRef.current.forEach(clearTimeout)
    timersRef.current = []
    const cv = canvasRef.current
    if (cv) {
      const ctx = cv.getContext('2d')
      ctx?.clearRect(0, 0, cv.width, cv.height)
      cv.style.opacity = '0'
    }
  }, [])

  useEffect(() => stopFx, [stopFx])

  // ---- the particle field -------------------------------------------------
  const runFx = useCallback(
    (mode: 'connect' | 'disconnect') => {
      const cv = canvasRef.current
      const btn = btnRef.current
      if (!cv || !btn) return
      const ctx = cv.getContext('2d')
      if (!ctx) return

      const w = btn.offsetWidth
      const h = btn.offsetHeight
      const cssW = w + PAD * 2
      const cssH = h + PAD * 2
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      cv.width = Math.round(cssW * dpr)
      cv.height = Math.round(cssH * dpr)
      cv.style.width = `${cssW}px`
      cv.style.height = `${cssH}px`
      cv.style.left = `${-PAD}px`
      cv.style.top = `${-PAD}px`
      cv.style.opacity = '1'
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

      const cx = cssW / 2
      const cy = cssH / 2

      // theme/accent-aware palette, read live from the CSS vars
      const cs = getComputedStyle(btn)
      const neon = parseColor(cs.getPropertyValue('--cbtn-neon') || '#5ab0ff')
      const warm = parseColor(cs.getPropertyValue('--coral') || '#ff6f5e')
      const deep = parseColor(cs.getPropertyValue('--coral-deep') || '#e8533f')

      const count = mode === 'connect' ? 340 : 200
      const parts: Particle[] = []
      for (let i = 0; i < count; i++) {
        // rejection-sample a home cell inside the chamfered rectangle
        let lx = 0
        let ly = 0
        for (let tries = 0; tries < 8; tries++) {
          lx = Math.random() * w
          ly = Math.random() * h
          if (lx + ly >= CHAMFER && lx + ly <= w + h - CHAMFER) break
        }
        const tx = PAD + lx
        const ty = PAD + ly
        const dx = tx - cx
        const dy = ty - cy
        const ang = Math.atan2(dy, dx)
        const baseR = Math.hypot(dx, dy)
        parts.push({
          tx,
          ty,
          ang,
          baseR,
          exR: 54 + Math.random() * (PAD - 6),
          spin: (Math.random() < 0.5 ? -1 : 1) * (0.45 + Math.random() * 0.95),
          size: 1.5 + Math.random() * 2.7,
          shape: Math.random() < 0.5 ? 0 : 1,
          rot: Math.random() * TWO_PI,
          rotSp: (Math.random() - 0.5) * 0.35,
          seed: Math.random() * TWO_PI,
          tint: Math.random()
        })
      }

      const total = mode === 'connect' ? T_CONNECT : T_DISSOLVE
      const start = performance.now()

      const drawShape = (x: number, y: number, r: number, rot: number, shape: 0 | 1): void => {
        ctx.beginPath()
        if (shape === 1) {
          // square
          ctx.save()
          ctx.translate(x, y)
          ctx.rotate(rot)
          ctx.rect(-r, -r, r * 2, r * 2)
          ctx.restore()
        } else {
          // hexagon
          for (let k = 0; k < 6; k++) {
            const a = rot + (k / 6) * TWO_PI
            const px = x + Math.cos(a) * r
            const py = y + Math.sin(a) * r
            if (k === 0) ctx.moveTo(px, py)
            else ctx.lineTo(px, py)
          }
          ctx.closePath()
        }
        ctx.fill()
      }

      const frame = (now: number): void => {
        const el = now - start
        ctx.clearRect(0, 0, cssW, cssH)
        ctx.globalCompositeOperation = 'lighter'

        if (mode === 'connect') {
          // ---- pulse rings (the burst) --------------------------------
          if (el < 420) {
            const rp = easeOutExpo(Math.min(el / 420, 1))
            for (let ring = 0; ring < 2; ring++) {
              const rr = rp * (Math.max(w, h) * (0.9 + ring * 0.5)) - ring * 18
              if (rr <= 0) continue
              const a = (1 - rp) * (0.5 - ring * 0.18)
              ctx.globalAlpha = Math.max(a, 0)
              ctx.lineWidth = 2.5 - ring
              ctx.strokeStyle = `rgb(${neon[0]}, ${neon[1]}, ${neon[2]})`
              ctx.beginPath()
              ctx.arc(cx, cy, rr, 0, TWO_PI)
              ctx.stroke()
            }
          }

          for (const p of parts) {
            let x: number
            let y: number
            let alpha: number
            let sizeMul = 1

            if (el <= T_BURST) {
              const a = easeOutExpo(el / T_BURST)
              const r = p.baseR + (p.exR - p.baseR) * a
              x = cx + Math.cos(p.ang) * r
              y = cy + Math.sin(p.ang) * r
              alpha = 0.35 + 0.65 * a
            } else if (el <= T_BURST + T_VORTEX) {
              const b = (el - T_BURST) / T_VORTEX
              const r = p.exR + (p.baseR * 0.26 + 4 - p.exR) * easeOutCubic(b)
              const th = p.ang + p.spin * TWO_PI * easeInOutCubic(b)
              x = cx + Math.cos(th) * r
              y = cy + Math.sin(th) * r
              alpha = 1
            } else {
              const lk = Math.min((el - T_BURST - T_VORTEX) / T_LOCK, 1)
              const e = easeOutBack(lk)
              const vr = p.baseR * 0.26 + 4
              const vth = p.ang + p.spin * TWO_PI
              const vx = cx + Math.cos(vth) * vr
              const vy = cy + Math.sin(vth) * vr
              x = vx + (p.tx - vx) * e
              y = vy + (p.ty - vy) * e
              alpha = 1 - easeInCubic(lk)
              sizeMul = 1 + 0.7 * lk
            }

            if (alpha <= 0.01) continue
            // colour: neon → coral as it reassembles, with a high-freq flicker
            const prog = Math.min(el / (T_BURST + T_VORTEX), 1)
            const mix = Math.min(prog + p.tint * 0.25, 1)
            const warmMix = p.tint < 0.5 ? warm : deep
            const r = neon[0] + (warmMix[0] - neon[0]) * mix
            const g = neon[1] + (warmMix[1] - neon[1]) * mix
            const bl = neon[2] + (warmMix[2] - neon[2]) * mix
            const flick = el > T_BURST && el < T_BURST + T_VORTEX ? 0.7 + 0.3 * Math.sin(el * 0.05 + p.seed * 6) : 1
            ctx.globalAlpha = Math.min(alpha * flick, 1)
            ctx.fillStyle = `rgb(${r | 0}, ${g | 0}, ${bl | 0})`
            drawShape(x, y, p.size * sizeMul, p.rot + p.rotSp * (el / 16), p.shape)
          }
        } else {
          // ---- disconnect: a quick outward dissolve -------------------
          const gp = Math.min(el / T_DISSOLVE, 1)
          for (const p of parts) {
            const a = easeOutCubic(gp)
            const r = p.baseR + (p.exR - p.baseR) * a
            const th = p.ang + p.spin * 0.4 * TWO_PI * a
            const x = cx + Math.cos(th) * r
            const y = cy + Math.sin(th) * r
            const alpha = (1 - gp) * 0.9
            if (alpha <= 0.01) continue
            const warmMix = p.tint < 0.5 ? warm : deep
            ctx.globalAlpha = alpha
            ctx.fillStyle = `rgb(${warmMix[0]}, ${warmMix[1]}, ${warmMix[2]})`
            drawShape(x, y, p.size * (1 + gp * 0.5), p.rot + p.rotSp * (el / 16), p.shape)
          }
        }

        ctx.globalCompositeOperation = 'source-over'
        ctx.globalAlpha = 1

        if (el < total) {
          rafRef.current = requestAnimationFrame(frame)
        } else {
          ctx.clearRect(0, 0, cssW, cssH)
          cv.style.opacity = '0'
          rafRef.current = 0
        }
      }
      rafRef.current = requestAnimationFrame(frame)
    },
    []
  )

  // ---- click orchestration ------------------------------------------------
  const handleClick = useCallback((): void => {
    if (phase !== 'idle') return
    onClick()

    if (reduced) return // resting state (prop-driven) handles the visual

    if (!on) {
      // CONNECT choreography
      stopFx()
      runFx('connect')
      setPhase('burst')

      let gi = 0
      timersRef.current.push(
        setTimeout(() => {
          setPhase('vortex')
          setScramble(GLYPHS[0])
          scrIntRef.current = setInterval(() => {
            gi = (gi + 3 + Math.floor(Math.random() * 5)) % GLYPHS.length
            setScramble(GLYPHS[gi])
          }, 45)
        }, T_BURST)
      )
      timersRef.current.push(
        setTimeout(() => {
          if (scrIntRef.current) clearInterval(scrIntRef.current)
          scrIntRef.current = null
          setScramble('')
          setPhase('solidify')
        }, T_BURST + T_VORTEX)
      )
      timersRef.current.push(
        setTimeout(() => {
          setPhase('idle')
        }, T_CONNECT)
      )
    } else {
      // DISCONNECT dissolve
      stopFx()
      runFx('disconnect')
      setPhase('dissolve')
      timersRef.current.push(setTimeout(() => setPhase('idle'), T_DISSOLVE))
    }
  }, [phase, on, reduced, onClick, runFx, stopFx])

  // ---- derived rendering --------------------------------------------------
  const igniting = phase === 'burst' || phase === 'vortex'
  const solid = on || phase === 'solidify'
  const showContent = phase === 'idle' || phase === 'solidify'
  const contentOn = on || phase === 'solidify'

  const label = contentOn
    ? t('dash.btnConnected')
    : busy
      ? t('dash.btnConnecting')
      : t('dash.btnConnect')

  const cls = [
    'connect-btn',
    solid ? 'on' : '',
    igniting ? 'igniting' : '',
    phase === 'solidify' ? 'settling' : '',
    phase === 'dissolve' ? 'dissolving' : ''
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <button
      ref={btnRef}
      type="button"
      className={cls}
      disabled={busy && phase === 'idle'}
      onClick={handleClick}
      aria-pressed={on}
      aria-label={label}
    >
      <canvas ref={canvasRef} className="cbtn-fx" aria-hidden />
      <span className="cbtn-plate" aria-hidden />
      <span className="cbtn-face">
        <span className="cbtn-content" style={{ opacity: showContent ? 1 : 0 }}>
          <span className="cbtn-ico">{contentOn ? <IconLink size={26} /> : <IconPower size={26} />}</span>
          <span className="cbtn-label">{label}</span>
        </span>
        {scramble && (
          <span className="cbtn-scramble" aria-hidden>
            {scramble}
          </span>
        )}
      </span>
    </button>
  )
}
