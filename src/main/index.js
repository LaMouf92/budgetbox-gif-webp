import { BrowserWindow, Menu, app, dialog, ipcMain, nativeTheme, shell } from 'electron'
import { access, constants } from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { convertBatch, findExisting } from './converter.js'
import { scan } from './gif.js'
import { isGif } from './naming.js'
import { loadSettings, sanitize, saveSettings } from './settings.js'

const INTERFACE = path.join(import.meta.dirname, '..', 'renderer', 'index.html')
const INTERFACE_URL = pathToFileURL(INTERFACE).href
const BACKGROUNDS = { light: '#faf8f4', dark: '#002f42' }
const isMac = process.platform === 'darwin'

const engineRoot = app.isPackaged ? process.resourcesPath : app.getAppPath()
const engine = isMac
  ? path.join(engineRoot, 'engine', `mac-${process.arch}`, 'gif2webp')
  : path.join(engineRoot, 'engine', 'win-x64', 'gif2webp.exe')

const settingsFile = () => path.join(app.getPath('userData'), 'settings.json')
let window = null
let settings = null
let currentBatch = null

// Les appels ne sont acceptés que depuis la page de l'app.
function handle(channel, listener) {
  ipcMain.handle(channel, (event, ...args) => {
    if (event.senderFrame?.url !== INTERFACE_URL) throw new Error('Appel refusé')
    return listener(...args)
  })
}

async function updateSettings(change) {
  settings = sanitize({ ...settings, ...change })
  try {
    await saveSettings(settingsFile(), settings)
  } catch (error) {
    console.error('Réglages non enregistrés', error)
  }
  return settings
}

const requireFiles = (files) => {
  if (!Array.isArray(files) || !files.every((file) => typeof file === 'string' && path.isAbsolute(file) && isGif(file))) {
    throw new TypeError('Liste de GIF invalide')
  }
  return files
}

async function pick(options) {
  const { canceled, filePaths } = await dialog.showOpenDialog(window, options)
  return canceled ? [] : filePaths
}

handle('settings:get', () => settings)
handle('settings:compression', (compression) => updateSettings({ compression }))

handle('settings:theme', async (theme) => {
  const updated = await updateSettings({ theme })
  nativeTheme.themeSource = updated.theme
  return updated
})

handle('gifs:scan', (entries) => {
  if (!Array.isArray(entries) || !entries.every((entry) => typeof entry === 'string' && path.isAbsolute(entry))) {
    throw new TypeError('Liste de fichiers invalide')
  }
  return scan(entries)
})

handle('gifs:pick', async (kind) =>
  scan(
    await pick(
      kind === 'folder'
        ? { title: 'Choisir un dossier de GIF', buttonLabel: 'Ajouter', properties: ['openDirectory', 'multiSelections'] }
        : { title: 'Choisir des GIF', buttonLabel: 'Ajouter', properties: ['openFile', 'multiSelections'], filters: [{ name: 'GIF', extensions: ['gif'] }] }
    )
  )
)

handle('destination:pick', async () => {
  const [directory] = await pick({
    title: 'Choisir le dossier de destination',
    buttonLabel: 'Choisir',
    defaultPath: settings.directory ?? app.getPath('desktop'),
    properties: ['openDirectory', 'createDirectory', 'promptToCreate']
  })
  return directory ? updateSettings({ directory }) : settings
})

handle('destination:open', async () => {
  const message = await shell.openPath(settings.directory)
  return message ? 'Le dossier de destination est introuvable.' : null
})

/** Vérifie la destination et liste les WebP déjà présents. */
handle('batch:check', async (files) => {
  requireFiles(files)
  try {
    await access(settings.directory, constants.W_OK)
    return { existing: await findExisting(files, settings.directory) }
  } catch (error) {
    console.error('Destination inaccessible', error)
    return { error: 'Le dossier de destination est introuvable ou protégé. Choisis-en un autre.' }
  }
})

handle('batch:start', async (files, replace) => {
  requireFiles(files)
  requireFiles(replace)
  if (currentBatch) throw new Error('Une conversion est déjà en cours')
  const controller = new AbortController()
  const finished = convertBatch({
    engine,
    files,
    replace,
    directory: settings.directory,
    compression: settings.compression,
    signal: controller.signal,
    onUpdate: (update) => {
      if (window && !window.isDestroyed()) window.webContents.send('batch:update', update)
    }
  })
  currentBatch = { controller, finished }
  try {
    await finished
  } finally {
    currentBatch = null
  }
})

handle('batch:cancel', () => currentBatch?.controller.abort())

const background = () => (nativeTheme.shouldUseDarkColors ? BACKGROUNDS.dark : BACKGROUNDS.light)

function createWindow() {
  window = new BrowserWindow({
    width: 900,
    height: 700,
    minWidth: 720,
    minHeight: 600,
    title: 'GIF vers WebP',
    backgroundColor: background(),
    show: false,
    webPreferences: {
      preload: path.join(import.meta.dirname, '..', 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false
    }
  })
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (event) => event.preventDefault())
  window.once('ready-to-show', () => window.show())
  window.on('closed', () => {
    window = null
  })
  window.loadFile(INTERFACE)
}

if (app.requestSingleInstanceLock()) {
  app.on('second-instance', () => {
    if (window?.isMinimized()) window.restore()
    window?.focus()
  })
  app.on('window-all-closed', () => app.quit())
  // Laisse la conversion annulée effacer ses fichiers temporaires avant de quitter.
  app.on('before-quit', async (event) => {
    if (!currentBatch) return
    event.preventDefault()
    const { controller, finished } = currentBatch
    controller.abort()
    await finished.catch((error) => console.error('Arrêt de la conversion', error))
    currentBatch = null
    app.quit()
  })
  app.whenReady().then(async () => {
    settings = await loadSettings(settingsFile())
    Menu.setApplicationMenu(isMac ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]) : null)
    nativeTheme.themeSource = settings.theme
    nativeTheme.on('updated', () => window?.setBackgroundColor(background()))
    createWindow()
  })
} else {
  app.quit()
}
