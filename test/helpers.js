import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'

const { GifWriter } = createRequire(import.meta.url)('omggif')
const folder = process.platform === 'win32' ? 'win-x64' : `mac-${process.arch}`
export const ENGINE = path.resolve(import.meta.dirname, '..', 'engine', folder, process.platform === 'win32' ? 'gif2webp.exe' : 'gif2webp')

export async function tempDir(t) {
  const dir = await mkdtemp(path.join(tmpdir(), 'gif webp é-'))
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }))
  return dir
}

/** GIF de test : un carré se déplace sur un dégradé de bruit, ou un carré troué sur fond transparent. */
export function makeGif({ size = 64, width = size, height = size, frames = 4, delay = 12, loop = 0, transparent = false } = {}) {
  const buffer = Buffer.alloc(width * height * frames * 2 + 5000)
  const palette = Array.from({ length: 256 }, (_, i) => (i << 16) | ((255 - i) << 8) | ((i * 7) % 256))
  const gif = new GifWriter(buffer, width, height, { palette, loop })
  for (let frame = 0; frame < frames; frame += 1) {
    const pixels = Array.from({ length: width * height }, (_, i) => {
      const x = i % width
      const y = Math.floor(i / width)
      const inSquare = x >= frame * 6 && x < frame * 6 + 16 && y >= 10 && y < 26
      const isHole = transparent && (x - frame * 6 - 8) ** 2 + (y - 18) ** 2 < 16
      if (inSquare && !isHole) return 200
      return transparent ? 0 : 1 + ((x * 3 + y * 5 + ((x * y * 31) % 17)) % 190)
    })
    gif.addFrame(0, 0, width, height, pixels, { delay, disposal: transparent ? 2 : 0, ...(transparent ? { transparent: 0 } : {}) })
  }
  return buffer.subarray(0, gif.end())
}

export async function writeGif(dir, name, options) {
  const file = path.join(dir, name)
  await writeFile(file, makeGif(options))
  return file
}

/** Lit la structure d'un WebP animé : durées, boucle, transparence. */
export function readWebp(data) {
  if (data.toString('latin1', 0, 4) !== 'RIFF' || data.toString('latin1', 8, 12) !== 'WEBP') throw new Error('Pas un WebP')
  const info = { durations: [], loop: null, alpha: false, lossless: false, width: 0 }
  for (let offset = 12; offset + 8 <= data.length; ) {
    const id = data.toString('latin1', offset, offset + 4)
    const size = data.readUInt32LE(offset + 4)
    const body = offset + 8
    if (id === 'VP8X') {
      info.alpha = Boolean(data[body] & 0x10)
      info.width = data.readUIntLE(body + 4, 3) + 1
    }
    if (id === 'ANIM') info.loop = data.readUInt16LE(body + 4)
    if (id === 'ANMF') {
      info.durations.push(data.readUIntLE(body + 12, 3))
      if (data.toString('latin1', body + 16, body + 20) === 'VP8L') info.lossless = true
    }
    offset = body + size + (size % 2)
  }
  return info
}
