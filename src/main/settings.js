import { readFile, writeFile } from 'node:fs/promises'

export const DEFAULTS = Object.freeze({ compression: 0, directory: null, theme: 'system' })
// Valeurs de nativeTheme.themeSource ; 'system' suit l'ordinateur.
const THEMES = ['system', 'light', 'dark']

export function sanitize(raw) {
  const { compression, directory, theme } = raw ?? {}
  return {
    compression: Number.isInteger(compression) && compression >= 0 && compression <= 100 ? compression : DEFAULTS.compression,
    directory: typeof directory === 'string' && directory ? directory : DEFAULTS.directory,
    theme: THEMES.includes(theme) ? theme : DEFAULTS.theme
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
