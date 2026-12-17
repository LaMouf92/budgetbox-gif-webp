import path from 'node:path'

export const isGif = (file) => path.extname(file).toLowerCase() === '.gif'

/** promo.gif → promo.webp */
export const outputName = (file) => `${path.basename(file, path.extname(file))}.webp`

// Mac et Windows ignorent la casse, et macOS peut décomposer les accents.
const nameKey = (file) => outputName(file).normalize('NFC').toLowerCase()

/** Fichiers dont le nom de sortie est déjà pris par un fichier précédent du lot. */
export function findDuplicates(files) {
  const owners = new Map()
  return new Set(
    files.filter((file) => {
      const key = nameKey(file)
      if (owners.has(key)) return true
      owners.set(key, file)
      return false
    })
  )
}
