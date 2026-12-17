import { readFile, readdir, stat } from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { isGif } from './naming.js'

const HEADER_SIZE = 13
const IMAGE = 0x2c
const EXTENSION = 0x21
const TRAILER = 0x3b

const colorTableSize = (flags) => (flags & 0x80 ? 3 * 2 ** ((flags & 7) + 1) : 0)

function skipSubBlocks(data, start) {
  let offset = start
  while (offset < data.length && data[offset] !== 0) offset += data[offset] + 1
  return offset + 1
}

/** Nombre d'images du GIF ; 0 si le contenu n'est pas un GIF lisible. */
export function countFrames(data) {
  if (data.length < HEADER_SIZE || !/^GIF8[79]a$/.test(data.toString('latin1', 0, 6))) return 0
  let offset = HEADER_SIZE + colorTableSize(data[10])
  let frames = 0
  while (offset < data.length && data[offset] !== TRAILER) {
    if (data[offset] === IMAGE) {
      frames += 1
      offset = skipSubBlocks(data, offset + 11 + colorTableSize(data[offset + 9]))
    } else if (data[offset] === EXTENSION) {
      offset = skipSubBlocks(data, offset + 2)
    } else {
      break
    }
  }
  return frames
}

async function describe(file) {
  const base = { path: file, name: path.basename(file), url: pathToFileURL(file).href }
  try {
    const data = await readFile(file)
    const frames = countFrames(data)
    return { ...base, size: data.length, frames, error: frames ? null : 'Ce fichier n’est pas un GIF lisible.' }
  } catch (error) {
    return { ...base, size: 0, frames: 0, error: `Lecture impossible (${error.code ?? error.message}).` }
  }
}

async function listGifs(entry) {
  const info = await stat(entry)
  if (!info.isDirectory()) return isGif(entry) ? [entry] : []
  const children = await readdir(entry, { recursive: true, withFileTypes: true })
  return children
    .filter((child) => child.isFile() && isGif(child.name) && !child.name.startsWith('._'))
    .map((child) => path.join(child.parentPath, child.name))
    .sort((a, b) => a.localeCompare(b, 'fr', { numeric: true }))
}

/** Développe fichiers et dossiers en liste de GIF décrits, sans doublon de chemin. */
export async function scan(entries) {
  const results = await Promise.allSettled(entries.map(listGifs))
  const unreadable = entries.filter((_, index) => results[index].status === 'rejected').map((entry) => path.basename(entry))
  const files = [...new Set(results.flatMap((result) => result.value ?? []))]
  const items = []
  for (const file of files) items.push(await describe(file))
  return { items, unreadable }
}
