import assert from 'node:assert/strict'
import { copyFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import { _electron } from 'playwright-core'
import { readWebp, tempDir, writeGif } from '../helpers.js'

const root = path.resolve(import.meta.dirname, '..', '..')
// APP_PATH permet de tester l'app construite plutôt que les sources.
const packaged = process.env.APP_PATH
const executablePath = packaged ?? createRequire(import.meta.url)('electron')
const shots = process.env.SHOTS

async function launch(t) {
  let app = null
  let closed = false
  // Enregistré avant tempDir : Windows refuse d'effacer le profil d'une app ouverte.
  t.after(() => closed || app?.close())
  const dir = await tempDir(t)
  const output = path.join(dir, 'Exports')
  await mkdir(output)
  const profile = `--user-data-dir=${path.join(dir, 'profil')}`
  // Sans colorScheme: null, Playwright impose le thème clair et masque celui de l'app.
  app = await _electron.launch({ executablePath, colorScheme: null, args: packaged ? [profile] : [root, profile] })
  app.on('close', () => { closed = true })
  const page = await app.firstWindow()
  await page.waitForFunction(() => document.getElementById('percent').textContent)
  const choose = (...filePaths) => app.evaluate(({ dialog }, value) => {
    dialog.showOpenDialog = async () => ({ canceled: !value.length, filePaths: value })
  }, filePaths)
  const add = async (...files) => { await choose(...files); await page.click('#add-files'); await page.waitForSelector('body[data-state=ready]') }
  const setOutput = async () => { await choose(output); await page.click('#pick-directory') }
  const phase = (name) => page.waitForSelector(`body[data-state=${name}]`, { timeout: 30000 })
  const shot = (name) => shots && page.screenshot({ path: path.join(shots, `${name}.png`) })
  return { dir, output, app, page, choose, add, setOutput, phase, shot }
}

test('convertit un lot et garde les noms', async (t) => {
  const { dir, output, page, add, setOutput, phase, shot } = await launch(t)
  assert.equal(await page.textContent('#percent'), '0 %')
  assert.equal(await page.textContent('#quality'), 'sans perte')
  await shot('1-vide')
  const files = await Promise.all(['Bannière été.gif', 'promo 300x250.gif', 'coupon.gif'].map((name) => writeGif(dir, name, { size: 150, frames: 8 })))
  await add(...files)
  await setOutput()
  await shot('2-pret')
  await page.click('#presets button:nth-child(3)')
  assert.equal(await page.textContent('#percent'), '50 %')
  await page.click('#go')
  await phase('done')
  await shot('4-termine')
  assert.deepEqual((await readdir(output)).map((name) => name.normalize('NFC')).sort(), ['Bannière été.webp', 'coupon.webp', 'promo 300x250.webp'])
  assert.equal(readWebp(await readFile(path.join(output, 'coupon.webp'))).durations.length, 8)
  assert.match(await page.textContent('#summary-detail'), /3 GIF convertis/)
})

test('suit le thème de l’ordinateur ou celui choisi', async (t) => {
  const { dir, output, app, page, add, setOutput, phase, shot } = await launch(t)
  const source = () => app.evaluate(({ nativeTheme }) => nativeTheme.themeSource)
  const color = (selector) => page.evaluate((target) => getComputedStyle(document.querySelector(target)).backgroundColor, selector)
  const chooseTheme = async (theme) => {
    await page.click(`#theme button[data-theme=${theme}]`)
    await page.waitForSelector(`#theme button[data-theme=${theme}][aria-pressed=true]`)
  }
  const waitForDark = (dark) => page.waitForFunction((value) => matchMedia('(prefers-color-scheme: dark)').matches === value, dark)
  assert.equal(await source(), 'system')
  assert.equal(await page.getAttribute('#theme button[data-theme=system]', 'aria-pressed'), 'true')

  await writeFile(path.join(output, 'a.webp'), 'original')
  const bad = path.join(dir, 'faux.gif')
  await writeFile(bad, 'rien')
  await add(await writeGif(dir, 'a.gif'), await writeGif(dir, 'b.gif'), bad)
  await setOutput()
  for (const [theme, background] of [['light', 'rgb(250, 248, 244)'], ['dark', 'rgb(0, 47, 66)']]) {
    await chooseTheme(theme)
    await waitForDark(theme === 'dark')
    assert.equal(await color('body'), background)
    assert.equal(JSON.parse(await readFile(path.join(dir, 'profil', 'settings.json'), 'utf8')).theme, theme)
    await shot(`8-${theme}-pret`)
    await page.click('#go')
    await page.waitForSelector('#conflict[open]')
    await shot(`8-${theme}-conflit`)
    await page.click('#conflict button[value=skip]')
    await phase('done')
    assert.equal(await color('#go'), 'rgb(0, 178, 121)')
    await shot(`8-${theme}-termine`)
    await page.click('#again')
  }
  await page.click('#clear')
  await shot('8-dark-vide')
  await chooseTheme('system')
  assert.equal(await source(), 'system')
})

test('demande avant de remplacer', async (t) => {
  const { dir, output, page, add, setOutput, phase, shot } = await launch(t)
  const target = path.join(output, 'a.webp')
  await writeFile(target, 'original')
  await add(await writeGif(dir, 'a.gif'))
  await setOutput()
  await page.click('#go')
  await page.waitForSelector('#conflict[open]')
  await shot('5-conflit')
  await page.click('#conflict button[value=cancel]')
  await phase('ready')
  await page.click('#go')
  await page.click('#conflict button[value=skip]')
  await phase('done')
  assert.equal(await readFile(target, 'utf8'), 'original')
  await page.click('#again')
  await page.click('#go')
  await page.click('#conflict button[value=replace]')
  await page.waitForFunction(() => /1 GIF converti/.test(document.getElementById('summary-detail').textContent))
  assert.equal(readWebp(await readFile(target)).durations.length, 4)
})

test('signale les fichiers abîmés et les noms en double', async (t) => {
  const { dir, output, page, add, setOutput, phase } = await launch(t)
  await mkdir(path.join(dir, 'b'))
  const bad = path.join(dir, 'faux.gif')
  await writeFile(bad, 'rien')
  await add(bad, await writeGif(dir, 'a.gif'), await writeGif(path.join(dir, 'b'), 'A.gif'))
  await setOutput()
  const text = await page.textContent('#rows')
  assert.match(text, /n’est pas un GIF lisible/)
  assert.match(text, /il sera ignoré/)
  await page.click('#go')
  await phase('done')
  assert.deepEqual(await readdir(output), ['a.webp'])
})

test('montre les GIF et les agrandit au survol', async (t) => {
  const { dir, app, page, add, setOutput, phase, shot } = await launch(t)
  const bad = path.join(dir, 'faux.gif')
  await writeFile(bad, 'rien')
  const coupon = { width: 480, height: 340, frames: 2 }
  const files = await Promise.all([
    writeGif(dir, 'été 50% #1.gif', coupon),
    writeGif(dir, 'grand.gif', { width: 960, height: 680, frames: 2 }),
    ...Array.from({ length: 10 }, (_, n) => writeGif(dir, `coupon-${n}.gif`, coupon))
  ])
  await add(bad, ...files)
  await setOutput()
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(720, 600))
  await page.waitForFunction(() => window.innerWidth <= 720)
  assert.equal(await page.textContent('.row:first-child .tile'), 'GIF')
  assert.equal(await page.locator('.thumb').count(), files.length)
  await page.hover('.row:first-child .tile')
  assert.equal(await page.isVisible('#preview'), false)

  for (const [position, naturalWidth] of [[2, 480], [3, 960], [13, 480]]) {
    const thumb = `.row:nth-child(${position}) .thumb`
    await page.locator(thumb).scrollIntoViewIfNeeded()
    await page.waitForFunction((selector) => document.querySelector(`${selector} img`).naturalWidth > 0, thumb)
    await page.hover(thumb)
    await page.waitForFunction((width) => document.getElementById('preview').naturalWidth === width, naturalWidth)
    const box = await page.evaluate(() => {
      const { left, top, right, bottom, width, height } = document.getElementById('preview').getBoundingClientRect()
      return { width, height, inside: left >= 0 && top >= 0 && right <= window.innerWidth && bottom <= window.innerHeight }
    })
    assert.deepEqual(box, { width: 480, height: 340, inside: true })
    await shot(`6-survol-${position}`)
    await page.hover('#percent')
    assert.equal(await page.isVisible('#preview'), false)
  }

  // Une mise à jour de la liste garde les mêmes images : les animations ne repartent pas de zéro.
  await page.evaluate(() => { window.firstImage = document.querySelector('.thumb img') })
  await page.click('#presets button:nth-child(3)')
  assert.ok(await page.evaluate(() => window.firstImage === document.querySelector('.thumb img')))

  await page.click('#go')
  await phase('done')
  assert.equal(await page.locator('.thumb .check').count(), files.length)
  await shot('7-vignettes-termine')
})

async function heavyBatch(dir) {
  const model = await writeGif(dir, 'lourd-0.gif', { size: 700, frames: 30 })
  const copies = Array.from({ length: 19 }, (_, n) => path.join(dir, `lourd-${n + 1}.gif`))
  await Promise.all(copies.map((copy) => copyFile(model, copy)))
  return [model, ...copies]
}

test('un double clic ne lance qu’une conversion', async (t) => {
  const { dir, page, add, setOutput, phase } = await launch(t)
  await add(...(await heavyBatch(dir)))
  await setOutput()
  await page.evaluate(() => { const go = document.getElementById('go'); go.click(); go.click() })
  await page.waitForSelector('.bar')
  await page.waitForTimeout(300)
  const overflow = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)
  assert.ok(overflow <= 0, 'seule la liste défile')
  assert.equal(await page.getAttribute('body', 'data-state'), 'running')
  await page.click('#go')
  await phase('done')
  assert.equal(await page.isVisible('#notice'), false)
})

test('quitter pendant une conversion ne laisse aucun fichier temporaire', async (t) => {
  const { dir, output, app, page, add, setOutput } = await launch(t)
  await add(...(await heavyBatch(dir)))
  await setOutput()
  await page.click('#go')
  await page.waitForSelector('.bar')
  await app.close()
  assert.deepEqual((await readdir(output)).filter((name) => !name.endsWith('.webp')), [])
})

test('annule une conversion en cours', async (t) => {
  const { dir, output, page, add, setOutput, phase, shot } = await launch(t)
  const files = await heavyBatch(dir)
  await add(...files)
  await setOutput()
  await page.click('#presets button:nth-child(1)')
  await page.click('#go')
  await page.waitForSelector('.bar')
  await shot('3-en-cours')
  await page.click('#go')
  await phase('done')
  assert.match(await page.textContent('#summary-detail'), /annulé/)
  assert.ok((await readdir(output)).every((name) => name.endsWith('.webp')))
})

test('accepte le glisser-déposer', async (t) => {
  const { dir, page, phase } = await launch(t)
  const file = await writeGif(dir, 'depose.gif')
  await page.evaluate(() => document.body.append(Object.assign(document.createElement('input'), { type: 'file', id: 'test-input' })))
  await page.setInputFiles('#test-input', file)
  await page.evaluate(() => {
    const dataTransfer = new DataTransfer()
    dataTransfer.items.add(document.getElementById('test-input').files[0])
    window.dispatchEvent(new DragEvent('drop', { dataTransfer, cancelable: true }))
  })
  await phase('ready')
  assert.match(await page.textContent('#rows'), /depose\.gif/)
})
