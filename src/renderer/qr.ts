import QRCode from 'qrcode'
import jsQR from 'jsqr'

/** Encode text into a QR code PNG data URL, themed to the app palette (P2-5). */
export async function toQrDataUrl(text: string): Promise<string> {
  return QRCode.toDataURL(text, {
    margin: 1,
    width: 260,
    errorCorrectionLevel: 'M',
    color: { dark: '#0b1730ff', light: '#ffffffff' }
  })
}

/** Decode the first QR code found in an image data URL, or null (P2-5). */
export async function decodeQrFromDataUrl(dataUrl: string): Promise<string | null> {
  const img = await loadImage(dataUrl)
  const canvas = document.createElement('canvas')
  canvas.width = img.naturalWidth || img.width
  canvas.height = img.naturalHeight || img.height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx || !canvas.width || !canvas.height) return null
  ctx.drawImage(img, 0, 0)
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height)
  const res = jsQR(data.data, data.width, data.height, { inversionAttempts: 'attemptBoth' })
  return res?.data ?? null
}

/** Decode the first QR found across several image data URLs (e.g. screens). */
export async function decodeQrFromImages(dataUrls: string[]): Promise<string | null> {
  for (const url of dataUrls) {
    try {
      const found = await decodeQrFromDataUrl(url)
      if (found) return found
    } catch {
      /* skip unreadable image */
    }
  }
  return null
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = reject
    img.src = src
  })
}
