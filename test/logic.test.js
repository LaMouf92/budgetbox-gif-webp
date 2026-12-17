import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { engineArgs } from '../src/main/converter.js'
import { countFrames, scan } from '../src/main/gif.js'
import { findDuplicates, outputName } from '../src/main/naming.js'
import { DEFAULTS, loadSettings, sanitize, saveSettings } from '../src/main/settings.js'
import { makeGif, tempDir, writeGif } from './helpers.js'

test('garde le nom d’origine et change seulement l’extension', () => {
  assert.equal(outputName('promo.gif'), 'promo.webp')
  assert.equal(outputName('Été v1.2 final.GIF'), 'Été v1.2 final.webp')
})

test('repère les noms identiques malgré la casse et la forme des accents', () => {
  const files = ['a/promo.gif', 'b/PROMO.GIF', 'a/été.gif', 'b/été.gif'.normalize('NFD'), 'a/autre.gif']
  assert.deepEqual([...findDuplicates(files)], [files[1], files[3]])
})

test('traduit la compression en réglage du moteur', () => {
  assert.ok(!engineArgs('a', 'b', 0).includes('-lossy'))
  assert.deepEqual(engineArgs('a', 'b', 20).slice(0, 3), ['-lossy', '-q', '80'])
  assert.deepEqual(engineArgs('a', 'b', 100).slice(0, 3), ['-lossy', '-q', '0'])
  for (const invalid of [-1, 101, 1.5, NaN, '20']) assert.throws(() => engineArgs('a', 'b', invalid), RangeError)
})

test('compte les images et refuse un faux GIF', () => {
  assert.equal(countFrames(makeGif({ frames: 5 })), 5)
  assert.equal(countFrames(Buffer.from('pas un gif, vraiment pas')), 0)
})

test('explore un dossier et ses sous-dossiers, sans doublon', async (t) => {
  const dir = await tempDir(t)
  await mkdir(path.join(dir, 'sous'))
  const first = await writeGif(dir, 'a.gif')
  const second = await writeGif(path.join(dir, 'sous'), 'b.GIF')
  await writeFile(path.join(dir, 'note.txt'), 'x')
  const { items, unreadable } = await scan([dir, first, path.join(dir, 'absent.gif')])
  assert.deepEqual(items.map((item) => item.path).sort(), [first, second].sort())
  assert.deepEqual(unreadable, ['absent.gif'])
})

test('donne une adresse d’image valable malgré les caractères spéciaux', async (t) => {
  const file = await writeGif(await tempDir(t), 'été 50% #1.gif')
  const { items: [item] } = await scan([file])
  assert.match(item.url, /50%25%20%231\.gif$/)
  assert.equal(fileURLToPath(item.url), file)
})

test('mémorise les réglages et ignore les valeurs invalides', async (t) => {
  const file = path.join(await tempDir(t), 'settings.json')
  assert.deepEqual(await loadSettings(file), { ...DEFAULTS })
  await saveSettings(file, { compression: 50, directory: '/x', theme: 'dark' })
  assert.deepEqual(await loadSettings(file), { compression: 50, directory: '/x', theme: 'dark' })
  assert.deepEqual(sanitize({ compression: 300, directory: 4, theme: 'rose' }), { ...DEFAULTS })
  assert.deepEqual(DEFAULTS, { compression: 0, directory: null, theme: 'system' })
  // Réglages d'une version précédente, sans thème.
  assert.deepEqual(sanitize({ compression: 20, directory: '/x' }), { compression: 20, directory: '/x', theme: 'system' })
})
