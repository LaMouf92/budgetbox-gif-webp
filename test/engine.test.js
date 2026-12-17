import assert from 'node:assert/strict'
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { test } from 'node:test'
import { convertBatch, convertOne } from '../src/main/converter.js'
import { ENGINE, readWebp, tempDir, writeGif } from './helpers.js'

async function setup(t) {
  const source = await tempDir(t)
  const directory = path.join(source, 'Exports créés')
  await mkdir(directory)
  return { source, directory }
}

async function runBatch(options) {
  const last = new Map()
  await convertBatch({ engine: ENGINE, compression: 20, onUpdate: (update) => last.set(update.path, update), ...options })
  return (file) => last.get(file)
}

for (const compression of [0, 20, 50, 80]) {
  test(`convertit à ${compression} % en gardant images, durées et boucle`, async (t) => {
    const { source, directory } = await setup(t)
    const input = await writeGif(source, 'Bannière été 2026.gif', { frames: 4, delay: 12 })
    const { output, size } = await convertOne({ engine: ENGINE, input, directory, compression })
    const data = await readFile(output)
    const webp = readWebp(data)
    assert.equal(path.basename(output), 'Bannière été 2026.webp')
    assert.equal(size, data.length)
    assert.deepEqual(webp.durations, [120, 120, 120, 120])
    assert.equal(webp.loop, 0)
    assert.equal(webp.width, 64)
    assert.equal(webp.lossless, compression === 0)
    assert.deepEqual(await readdir(directory), ['Bannière été 2026.webp'])
  })
}

test('plus de compression donne un fichier plus léger', async (t) => {
  const { source, directory } = await setup(t)
  const input = await writeGif(source, 'a.gif', { size: 128, frames: 6 })
  const sizes = []
  for (const compression of [20, 50, 80]) {
    sizes.push((await convertOne({ engine: ENGINE, input, directory, compression, overwrite: true })).size)
  }
  assert.ok(sizes[0] > sizes[1] && sizes[1] > sizes[2], sizes.join(' > '))
})

test('conserve la transparence et un nombre de boucles fini', async (t) => {
  const { source, directory } = await setup(t)
  const input = await writeGif(source, 'a.gif', { transparent: true, loop: 3 })
  const { output } = await convertOne({ engine: ENGINE, input, directory, compression: 20 })
  const webp = readWebp(await readFile(output))
  assert.equal(webp.alpha, true)
  // Un GIF « 3 répétitions » est joué 4 fois ; WebP compte les lectures.
  assert.equal(webp.loop, 4)
})

test('une erreur n’arrête pas le lot et ne laisse aucun fichier temporaire', async (t) => {
  const { source, directory } = await setup(t)
  const good = await writeGif(source, 'bon.gif')
  const bad = path.join(source, 'abime.gif')
  await writeFile(bad, 'GIF89a cassé')
  const result = await runBatch({ files: [bad, good], directory })
  assert.equal(result(bad).status, 'error')
  assert.equal(result(good).status, 'done')
  assert.deepEqual(await readdir(directory), ['bon.webp'])
})

test('n’écrase un WebP existant que sur demande', async (t) => {
  const { source, directory } = await setup(t)
  const input = await writeGif(source, 'a.gif')
  const output = path.join(directory, 'a.webp')
  await writeFile(output, 'original')
  assert.equal((await runBatch({ files: [input], directory }))(input).status, 'skipped')
  assert.equal(await readFile(output, 'utf8'), 'original')
  await assert.rejects(convertOne({ engine: ENGINE, input, directory, compression: 20 }), { code: 'EEXIST' })
  assert.equal((await runBatch({ files: [input], directory, replace: [input] }))(input).status, 'done')
  assert.equal(readWebp(await readFile(output)).durations.length, 4)
})

test('ignore le second GIF quand deux portent le même nom', async (t) => {
  const { source, directory } = await setup(t)
  const other = path.join(source, 'autre')
  await mkdir(other)
  const files = [await writeGif(source, 'a.gif'), await writeGif(other, 'A.gif')]
  const result = await runBatch({ files, directory, replace: files })
  assert.deepEqual(files.map((file) => result(file).status), ['done', 'skipped'])
})

test('annuler arrête le lot sans laisser de fichier', async (t) => {
  const { source, directory } = await setup(t)
  const files = await Promise.all([1, 2, 3].map((n) => writeGif(source, `${n}.gif`, { size: 400, frames: 20 })))
  const controller = new AbortController()
  const last = new Map()
  await convertBatch({
    engine: ENGINE, files, directory, compression: 0, signal: controller.signal,
    onUpdate: (update) => {
      last.set(update.path, update.status)
      if (update.status === 'running') setTimeout(() => controller.abort(), 20)
    }
  })
  assert.deepEqual([...last.values()], ['cancelled', 'cancelled', 'cancelled'])
  assert.deepEqual(await readdir(directory), [])
})
