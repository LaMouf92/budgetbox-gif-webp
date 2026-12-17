import { readFile, writeFile } from 'node:fs/promises'

export const DEFAULTS = Object.freeze({ compression: 20, directory: null })

export function sanitize(raw) {
  const { compression, directory } = raw ?? {}
  return {
    compression: Number.isInteger(compression) && compression >= 0 && compression <= 100 ? compression : DEFAULTS.compression,
    directory: typeof directory === 'string' && directory ? directory : DEFAULTS.directory
  }
}

export async function loadSettings(file) {
  try {
    return sanitize(JSON.parse(await readFile(file, 'utf8')))
  } catch (error) {
    if (error.code !== 'ENOENT') console.error('Réglages illisibles, valeurs par défaut utilisées', error)
    return { ...DEFAULTS }
  }
}

export const saveSettings = (file, settings) => writeFile(file, JSON.stringify(sanitize(settings), null, 2))
