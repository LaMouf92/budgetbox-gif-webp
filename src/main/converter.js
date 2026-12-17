import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { copyFile, rename, rm, stat } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import { findDuplicates, outputName } from './naming.js'

const run = promisify(execFile)
const PARALLEL_JOBS = 2

const ERROR_MESSAGES = {
  ENOSPC: 'Plus assez de place dans le dossier de destination.',
  EACCES: 'Écriture refusée dans le dossier de destination.',
  EPERM: 'Écriture refusée dans le dossier de destination.',
  EROFS: 'Le dossier de destination est en lecture seule.',
  EEXIST: 'Un fichier du même nom vient d’être créé dans le dossier.'
}

/** 0 % = sans perte ; sinon qualité WebP = 100 − compression. */
export function engineArgs(input, output, compression) {
  if (!Number.isInteger(compression) || compression < 0 || compression > 100) {
    throw new RangeError(`Compression invalide : ${compression}`)
  }
  const mode = compression === 0 ? [] : ['-lossy', '-q', String(100 - compression)]
  return [...mode, '-m', '4', '-mt', '-quiet', input, '-o', output]
}

const exists = (file) => stat(file).then(() => true, (error) => {
  if (error.code === 'ENOENT') return false
  throw error
})

/** Parmi ces GIF, ceux dont le .webp existe déjà dans le dossier. */
export async function findExisting(files, directory) {
  const found = await Promise.all(files.map((file) => exists(path.join(directory, outputName(file)))))
  return files.filter((_, index) => found[index])
}

export async function convertOne({ engine, input, directory, compression, overwrite, signal }) {
  const output = path.join(directory, outputName(input))
  const temp = path.join(directory, `.${randomUUID()}.part`)
  try {
    await run(engine, engineArgs(path.resolve(input), temp, compression), { signal, windowsHide: true })
    const { size } = await stat(temp)
    signal?.throwIfAborted()
    if (overwrite) await rename(temp, output)
    else await copyFile(temp, output, constants.COPYFILE_EXCL)
    return { output, size }
  } finally {
    await rm(temp, { force: true, maxRetries: 5, retryDelay: 100 })
  }
}

function explain(error) {
  if (error.syscall?.startsWith('spawn')) return 'Le moteur de conversion ne démarre pas. Réinstalle l’application.'
  if (ERROR_MESSAGES[error.code]) return ERROR_MESSAGES[error.code]
  if (error.code === 'ENOENT') return 'Fichier ou dossier introuvable.'
  return 'La conversion a échoué : GIF abîmé ou dossier inaccessible.'
}

/**
 * Convertit un lot. `onUpdate({ path, status, size?, message? })` suit chaque fichier :
 * running, done, skipped, error ou cancelled.
 * `replace` liste les GIF dont le remplacement du WebP existant a été accepté.
 */
export async function convertBatch({ engine, files, directory, compression, replace = [], signal, onUpdate }) {
  const duplicates = findDuplicates(files)
  const alreadyThere = new Set(await findExisting(files, directory))
  const approved = new Set(replace)
  const queue = files.values()

  const convertFile = async (file) => {
    if (signal?.aborted) return { status: 'cancelled' }
    if (duplicates.has(file)) return { status: 'skipped', message: 'Même nom qu’un autre GIF du lot.' }
    if (alreadyThere.has(file) && !approved.has(file)) return { status: 'skipped', message: 'Le WebP existe déjà.' }
    onUpdate({ path: file, status: 'running' })
    try {
      const overwrite = approved.has(file)
      const { size } = await convertOne({ engine, input: file, directory, compression, overwrite, signal })
      return { status: 'done', size }
    } catch (error) {
      if (signal?.aborted) return { status: 'cancelled' }
      console.error(`Échec pour ${file}`, error)
      return { status: 'error', message: explain(error) }
    }
  }

  const worker = async () => {
    for (const file of queue) onUpdate({ path: file, ...(await convertFile(file)) })
  }
  await Promise.all(Array.from({ length: PARALLEL_JOBS }, worker))
}
