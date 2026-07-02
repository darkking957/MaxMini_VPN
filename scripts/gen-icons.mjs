// ---------------------------------------------------------------------------
// gen-icons.mjs — generate the 星芒 (star-burst) brand assets from a single SVG.
//
// Produces, matching src/renderer/components/Logo.tsx (navy radial bg + coral
// star), everything electron-builder and the tray need:
//   build/icon.ico        Windows (multi-size: 16/24/32/48/64/128/256)
//   build/icon.icns        macOS   (16…1024, PNG-backed OSTypes)
//   build/icon.png         Linux   (512×512)
//   build/icons/<n>.png    Linux   AppImage size set (kept alongside)
//   resources/tray/tray.png (+@2x)         light glyph — for dark taskbars
//   resources/tray/tray-dark.png (+@2x)    dark glyph  — for light taskbars
//
// SVG→PNG rasterisation uses the `cairosvg` CLI; the .ico/.icns containers are
// assembled here in pure Node (both formats accept embedded PNG entries), so no
// extra npm image dependency is needed.
//
// Usage:  node scripts/gen-icons.mjs
// ---------------------------------------------------------------------------
import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync, readFileSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = join(__dirname, '..')
const BUILD = join(ROOT, 'build')
const ICONS_DIR = join(BUILD, 'icons')
const TRAY_DIR = join(ROOT, 'resources', 'tray')
const TMP = join(tmpdir(), 'maxmini-icons')

const log = (m) => console.log(`[gen-icons] ${m}`)

// ---- brand palette (mirrors @shared/constants COLORS) ----------------------
const C = { navy: '#12224a', navyDeep: '#0b1730', navySoft: '#1c3163', coral: '#ff6f5e', coralSoft: '#ff8a7a', coralDeep: '#e8533f' }

// The four-point star + accent sparkle, lifted verbatim from Logo.tsx so the
// packaged icon and the in-app logo stay pixel-identical in silhouette.
const STAR = `<path d="M24 8 C25.4 16.2 28.2 19 36.4 20.4 C28.2 21.8 25.4 24.6 24 32.8 C22.6 24.6 19.8 21.8 11.6 20.4 C19.8 19 22.6 16.2 24 8 Z" transform="translate(0 3)" fill="{FILL}"/>`
const SPARK = `<path d="M34 30 C34.6 33.2 35.6 34.2 38.8 34.8 C35.6 35.4 34.6 36.4 34 39.6 C33.4 36.4 32.4 35.4 29.2 34.8 C32.4 34.2 33.4 33.2 34 30 Z" fill="{FILL}" opacity="0.9"/>`

/** Full-bleed app icon: navy radial rounded square + coral star. */
function appSvg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 48 48">
  <defs>
    <linearGradient id="s" x1="8" y1="6" x2="40" y2="42" gradientUnits="userSpaceOnUse">
      <stop stop-color="${C.coralSoft}"/><stop offset="1" stop-color="${C.coralDeep}"/>
    </linearGradient>
    <radialGradient id="b" cx="0.5" cy="0.38" r="0.8">
      <stop stop-color="${C.navySoft}"/><stop offset="1" stop-color="${C.navyDeep}"/>
    </radialGradient>
  </defs>
  <rect x="0" y="0" width="48" height="48" rx="11" fill="url(#b)"/>
  ${STAR.replace('{FILL}', 'url(#s)')}
  ${SPARK.replace('{FILL}', C.coralSoft)}
</svg>`
}

/** Transparent tray glyph — just the star, tinted for the target background. */
function traySvg(dark) {
  const main = dark ? C.navyDeep : C.coral
  const accent = dark ? C.navySoft : C.coralSoft
  return `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 48 48">
  ${STAR.replace('{FILL}', main)}
  ${SPARK.replace('{FILL}', accent)}
</svg>`
}

/** Rasterise an SVG string to a PNG Buffer at size×size via cairosvg. */
function render(svg, size) {
  mkdirSync(TMP, { recursive: true })
  const svgPath = join(TMP, `in-${size}.svg`)
  const pngPath = join(TMP, `out-${size}.png`)
  writeFileSync(svgPath, svg)
  execFileSync('cairosvg', [svgPath, '-o', pngPath, '--output-width', String(size), '--output-height', String(size)])
  return readFileSync(pngPath)
}

// ---- .ico container (PNG-compressed entries, Vista+) ------------------------
function buildIco(entries) {
  const head = Buffer.alloc(6)
  head.writeUInt16LE(0, 0)
  head.writeUInt16LE(1, 2) // type: icon
  head.writeUInt16LE(entries.length, 4)
  const dir = []
  let offset = 6 + entries.length * 16
  for (const { size, buf } of entries) {
    const e = Buffer.alloc(16)
    e.writeUInt8(size >= 256 ? 0 : size, 0) // 0 encodes 256
    e.writeUInt8(size >= 256 ? 0 : size, 1)
    e.writeUInt8(0, 2) // palette
    e.writeUInt8(0, 3) // reserved
    e.writeUInt16LE(1, 4) // planes
    e.writeUInt16LE(32, 6) // bpp
    e.writeUInt32LE(buf.length, 8)
    e.writeUInt32LE(offset, 12)
    offset += buf.length
    dir.push(e)
  }
  return Buffer.concat([head, ...dir, ...entries.map((x) => x.buf)])
}

// ---- .icns container (PNG-backed OSTypes) ----------------------------------
const ICNS_TYPE = { 16: 'icp4', 32: 'icp5', 64: 'icp6', 128: 'ic07', 256: 'ic08', 512: 'ic09', 1024: 'ic10' }
function buildIcns(entries) {
  const chunks = []
  for (const { size, buf } of entries) {
    const type = ICNS_TYPE[size]
    if (!type) continue
    const head = Buffer.alloc(8)
    head.write(type, 0, 'ascii')
    head.writeUInt32BE(8 + buf.length, 4)
    chunks.push(head, buf)
  }
  const body = Buffer.concat(chunks)
  const head = Buffer.alloc(8)
  head.write('icns', 0, 'ascii')
  head.writeUInt32BE(8 + body.length, 4)
  return Buffer.concat([head, body])
}

function main() {
  mkdirSync(BUILD, { recursive: true })
  mkdirSync(ICONS_DIR, { recursive: true })
  mkdirSync(TRAY_DIR, { recursive: true })

  const app = appSvg()

  // Render the shared size set once, reuse for ico/icns/png.
  const icoSizes = [16, 24, 32, 48, 64, 128, 256]
  const icnsSizes = [16, 32, 64, 128, 256, 512, 1024]
  const linuxSizes = [16, 32, 48, 64, 128, 256, 512]
  const all = [...new Set([...icoSizes, ...icnsSizes, ...linuxSizes])].sort((a, b) => a - b)

  const png = new Map()
  for (const s of all) {
    png.set(s, render(app, s))
    log(`rendered ${s}×${s}`)
  }

  writeFileSync(join(BUILD, 'icon.ico'), buildIco(icoSizes.map((s) => ({ size: s, buf: png.get(s) }))))
  log('wrote build/icon.ico')

  writeFileSync(join(BUILD, 'icon.icns'), buildIcns(icnsSizes.map((s) => ({ size: s, buf: png.get(s) }))))
  log('wrote build/icon.icns')

  writeFileSync(join(BUILD, 'icon.png'), png.get(512))
  for (const s of linuxSizes) writeFileSync(join(ICONS_DIR, `${s}x${s}.png`), png.get(s))
  log('wrote build/icon.png + build/icons/*')

  // Tray: 16 (base) + 32 (@2x) for each of the light / dark variants.
  for (const dark of [false, true]) {
    const svg = traySvg(dark)
    const base = dark ? 'tray-dark' : 'tray'
    writeFileSync(join(TRAY_DIR, `${base}.png`), render(svg, 16))
    writeFileSync(join(TRAY_DIR, `${base}@2x.png`), render(svg, 32))
  }
  log('wrote resources/tray/tray{,-dark}{,@2x}.png')

  rmSync(TMP, { recursive: true, force: true })
  log('done ✓')
}

main()
