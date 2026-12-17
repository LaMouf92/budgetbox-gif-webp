const PRESETS = [['Sans perte', 0], ['Léger', 20], ['Équilibré', 50], ['Fort', 80]]
const TILE_COLORS = 4
const PREVIEW_MARGIN = 12
const $ = (id) => document.getElementById(id)
const { api } = window

let state = { phase: 'empty', items: [], compression: 0, directory: null, theme: 'system', notice: '', loading: false }

const number = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 })
const formatSize = (bytes) => (bytes < 1e6 ? `${number.format(Math.ceil(bytes / 1e3))} Ko` : `${number.format(bytes / 1e6)} Mo`)
const plural = (count, one, many) => `${count} ${count > 1 ? many : one}`
const percentChange = (before, after) => {
  const change = Math.round((after / before - 1) * 100)
  return `${change > 0 ? '+' : change < 0 ? '−' : ''}${Math.abs(change)} %`
}
const sum = (items, key) => items.reduce((total, item) => total + item[key], 0)
const withStatus = (status) => state.items.filter((item) => item.status === status)
const convertible = () => state.items.filter((item) => !item.error)

function element(tag, className, text) {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text) node.textContent = text
  return node
}

const keyOf = (name) => name.normalize('NFC').toLowerCase()

/** Chemins dont le nom est déjà pris plus haut dans la liste. */
function duplicates() {
  const seen = new Set()
  return new Set(
    convertible().filter(({ name }) => {
      const taken = seen.has(keyOf(name))
      seen.add(keyOf(name))
      return taken
    }).map((item) => item.path)
  )
}

function detail(item, sameName) {
  if (item.error) return ['problem', item.error]
  if (item.status === 'done') return ['muted', `${formatSize(item.size)} → ${formatSize(item.newSize)}`]
  if (item.message) return ['problem', item.message]
  if (sameName.has(item.path)) return ['problem', 'Même nom qu’un autre GIF du lot : il sera ignoré.']
  return ['muted', `${formatSize(item.size)} · ${plural(item.frames, 'image', 'images')}`]
}

function outcome(item) {
  const labels = { waiting: 'En attente', running: 'En cours', skipped: 'Ignoré', cancelled: 'Annulé', error: 'Échec' }
  if (item.status === 'done') {
    return element('span', item.newSize <= item.size ? 'outcome gain' : 'outcome problem', percentChange(item.size, item.newSize))
  }
  return element('span', item.status === 'error' ? 'outcome problem' : 'muted', item.error ? 'Ignoré' : labels[item.status])
}

function removeButton(item) {
  const button = element('button', 'remove', '×')
  button.type = 'button'
  button.setAttribute('aria-label', `Retirer ${item.name}`)
  button.addEventListener('click', () => {
    const items = state.items.filter(({ path }) => path !== item.path)
    update({ items, phase: items.length ? 'ready' : 'empty', notice: '' })
  })
  return button
}

// Images gardées d'un affichage à l'autre, sinon chaque mise à jour relancerait les animations.
const images = new Map()
const brokenImages = new Set()

function imageOf(item) {
  if (images.has(item.path)) return images.get(item.path)
  const image = element('img')
  image.alt = ''
  image.loading = 'lazy'
  image.draggable = false
  image.addEventListener('error', () => {
    if (images.get(item.path) !== image) return
    brokenImages.add(item.path)
    render()
  })
  // Le suffixe évite de revoir l'ancienne image d'un GIF modifié puis rechargé.
  image.src = `${item.url}?v=${Date.now()}`
  images.set(item.path, image)
  return image
}

function thumbnail(item, index) {
  const done = item.status === 'done'
  const hasImage = !item.error && !brokenImages.has(item.path)
  const tile = element('span', hasImage ? 'tile thumb' : `tile tile-${index % TILE_COLORS}`, hasImage ? '' : done ? '✓' : 'GIF')
  tile.setAttribute('aria-hidden', 'true')
  if (hasImage) {
    tile.dataset.path = item.path
    tile.append(imageOf(item))
    if (done) tile.append(element('span', 'check', '✓'))
  }
  return tile
}

let previewed = null

function hidePreview() {
  previewed = null
  $('preview').hidden = true
  $('preview').removeAttribute('src')
}

/** Affiche le GIF en grand à côté de sa vignette, sans sortir de la fenêtre. */
function showPreview(tile) {
  const { path } = tile.dataset
  if (path === previewed) return
  const preview = $('preview')
  previewed = path
  preview.src = images.get(path).src
  preview.hidden = false
  const around = tile.getBoundingClientRect()
  const left = Math.min(around.right + PREVIEW_MARGIN, window.innerWidth - preview.offsetWidth - PREVIEW_MARGIN)
  const centered = around.top + (around.height - preview.offsetHeight) / 2
  const top = Math.max(PREVIEW_MARGIN, Math.min(centered, window.innerHeight - preview.offsetHeight - PREVIEW_MARGIN))
  preview.style.left = `${left}px`
  preview.style.top = `${top}px`
}

/** Oublie les images des GIF retirés de la liste. */
function forgetRemoved(items) {
  const paths = new Set(items.map((item) => item.path))
  for (const path of images.keys()) if (!paths.has(path)) images.delete(path)
  for (const path of brokenImages) if (!paths.has(path)) brokenImages.delete(path)
  if (previewed && (!paths.has(previewed) || brokenImages.has(previewed))) hidePreview()
}

function row(item, index, sameName) {
  const line = element('li', 'row')
  const done = item.status === 'done'
  const text = element('div')
  const name = element('div', 'name', done ? item.name.replace(/\.gif$/i, '.webp') : item.name)
  name.title = item.path
  const [className, content] = detail(item, sameName)
  text.append(name, element('div', className, content))
  if (item.status === 'running') text.append(element('div', 'bar'))
  line.append(thumbnail(item, index), text, state.phase === 'ready' ? removeButton(item) : outcome(item))
  return line
}

function renderSummary() {
  const total = convertible().length
  const done = withStatus('done')
  if (state.phase === 'running') {
    const finished = convertible().filter(({ status }) => !['waiting', 'running'].includes(status)).length
    $('summary-title').textContent = `Conversion : ${finished} sur ${total}`
    $('summary-detail').textContent = ''
    return
  }
  const before = sum(done, 'size')
  const after = sum(done, 'newSize')
  const title = after <= before ? `${formatSize(before - after)} gagnés` : `${formatSize(after - before)} en plus`
  $('summary-title').textContent = done.length ? title : 'Aucun GIF converti'
  const problems = [['error', 'en échec'], ['skipped', 'ignoré(s)'], ['cancelled', 'annulé(s)']]
    .map(([status, label]) => [withStatus(status).length, label])
    .filter(([count]) => count)
    .map(([count, label]) => `${count} ${label}`)
  const converted = done.length ? [`${plural(done.length, 'GIF converti', 'GIF convertis')}, ${formatSize(before)} → ${formatSize(after)}`] : []
  $('summary-detail').textContent = [...converted, ...problems].join(' · ')
}

function render() {
  const { phase, items, compression, directory, theme, notice, loading } = state
  const running = phase === 'running'
  const count = convertible().length
  const sameName = duplicates()
  document.body.dataset.state = phase
  forgetRemoved(items)
  $('rows').replaceChildren(...items.map((item, index) => row(item, index, sameName)))
  $('count').textContent = `${plural(items.length, 'GIF', 'GIF')} · ${formatSize(sum(items, 'size'))}`
  $('notice').textContent = loading ? 'Lecture des GIF…' : notice
  $('notice').hidden = !loading && !notice
  for (const id of ['go', 'add-files', 'add-folder', 'clear']) $(id).disabled = loading
  $('compression').value = compression
  $('compression').disabled = running
  $('percent').textContent = `${compression} %`
  $('quality').textContent = compression ? `qualité ${100 - compression}` : 'sans perte'
  for (const button of $('presets').children) {
    button.setAttribute('aria-pressed', String(Number(button.dataset.value) === compression))
    button.disabled = running
  }
  for (const button of $('theme').children) button.setAttribute('aria-pressed', String(button.dataset.theme === theme))
  $('directory').textContent = directory ?? 'Aucun dossier choisi'
  $('directory').title = directory ?? ''
  $('pick-directory').disabled = running
  $('go').textContent = { empty: 'Convertir', ready: `Convertir ${count} GIF`, running: 'Annuler', done: 'Ouvrir le dossier' }[phase]
  renderSummary()
}

function update(change) {
  state = { ...state, ...change }
  render()
}

/** Exécute une action et affiche une erreur imprévue au lieu de la taire. */
const guard = (action) => async (...args) => {
  try {
    await action(...args)
  } catch (error) {
    console.error(error)
    update({ notice: 'Une erreur imprévue est survenue. Réessaie.' })
  }
}

function addItems({ items, unreadable }) {
  const known = new Set(state.items.map((item) => item.path))
  const added = items.filter((item) => !known.has(item.path)).map((item) => ({ ...item, status: 'waiting' }))
  const all = [...state.items, ...added]
  const notice = unreadable.length ? `Illisible : ${unreadable.join(', ')}` : ''
  update({ items: all, phase: all.length ? 'ready' : 'empty', notice })
}

/** Lit les GIF choisis ; rien d'autre ne peut démarrer pendant ce temps. */
const load = (read) => guard(async (...args) => {
  update({ loading: true })
  try {
    const result = await read(...args)
    if (result) addItems(result)
  } finally {
    update({ loading: false })
  }
})

const setCompression = guard(async (compression) => {
  update({ compression })
  await api.setCompression(compression)
})

const setTheme = guard(async (theme) => {
  const updated = await api.setTheme(theme)
  update({ theme: updated.theme })
})

const pickDirectory = guard(async () => {
  const { directory } = await api.pickDestination()
  update({ directory, notice: '' })
})

function askConflict(existing) {
  const dialog = $('conflict')
  $('conflict-title').textContent = `${plural(existing.length, 'WebP existe', 'WebP existent')} déjà dans ce dossier`
  $('conflict-files').replaceChildren(...existing.map((path) => {
    const { name } = state.items.find((item) => item.path === path)
    return element('li', '', name.replace(/\.gif$/i, '.webp'))
  }))
  dialog.returnValue = 'cancel'
  dialog.showModal()
  return new Promise((resolve) => dialog.addEventListener('close', () => resolve(dialog.returnValue), { once: true }))
}

let starting = false

async function convert() {
  const files = convertible().map((item) => item.path)
  if (!files.length) return update({ notice: 'Ajoute au moins un GIF.' })
  if (!state.directory) await pickDirectory()
  if (!state.directory) return
  const { existing, error } = await api.check(files)
  if (error) return update({ notice: error })
  const choice = existing.length ? await askConflict(existing) : 'skip'
  if (choice === 'cancel') return
  const items = state.items.map((item) => ({ ...item, status: 'waiting', message: null, newSize: 0 }))
  update({ phase: 'running', notice: '', items })
  try {
    await api.start(files, choice === 'replace' ? existing : [])
  } finally {
    update({ phase: 'done' })
  }
}

const go = guard(async () => {
  if (state.phase === 'running') return api.cancel()
  if (state.phase !== 'done') {
    // Un double clic ne doit pas lancer deux conversions.
    if (starting) return
    starting = true
    try {
      return await convert()
    } finally {
      starting = false
    }
  }
  update({ notice: (await api.openDestination()) ?? '' })
})

api.onUpdate(({ path, status, size, message }) => {
  update({ items: state.items.map((item) => (item.path === path ? { ...item, status, newSize: size ?? 0, message: message ?? null } : item)) })
})

$('presets').append(...PRESETS.map(([label, value]) => {
  const button = element('button', '', label)
  button.type = 'button'
  button.dataset.value = value
  button.title = `${value} %`
  button.addEventListener('click', () => setCompression(value))
  return button
}))
for (const button of $('theme').children) button.addEventListener('click', () => setTheme(button.dataset.theme))
$('compression').addEventListener('input', (event) => update({ compression: event.target.valueAsNumber }))
$('compression').addEventListener('change', (event) => setCompression(event.target.valueAsNumber))
$('add-files').addEventListener('click', load(() => api.pickGifs('files')))
$('add-folder').addEventListener('click', load(() => api.pickGifs('folder')))
$('pick-directory').addEventListener('click', pickDirectory)
$('go').addEventListener('click', go)
$('clear').addEventListener('click', () => update({ items: [], phase: 'empty', notice: '' }))
$('reset').addEventListener('click', () => update({ items: [], phase: 'empty', notice: '' }))
$('again').addEventListener('click', () => {
  const items = state.items.map((item) => ({ ...item, status: 'waiting', message: null, newSize: 0 }))
  update({ items, phase: 'ready', notice: '' })
})

$('rows').addEventListener('pointerover', (event) => {
  const tile = event.target.closest('.thumb')
  if (tile) showPreview(tile)
  else hidePreview()
})
$('rows').addEventListener('pointerleave', hidePreview)
$('rows').addEventListener('scroll', hidePreview)

const canDrop = () => !state.loading && ['empty', 'ready'].includes(state.phase) && !$('conflict').open
window.addEventListener('dragover', (event) => {
  event.preventDefault()
  event.dataTransfer.dropEffect = canDrop() ? 'copy' : 'none'
  document.body.classList.toggle('dragging', canDrop())
})
window.addEventListener('dragleave', (event) => {
  if (!event.relatedTarget) document.body.classList.remove('dragging')
})
const loadDropped = load(async (files) => {
  const result = await api.scanDropped(files)
  if (result.items.length || result.unreadable.length) return result
  update({ notice: 'Aucun GIF trouvé dans ce que tu as déposé.' })
})
window.addEventListener('drop', (event) => {
  event.preventDefault()
  document.body.classList.remove('dragging')
  if (canDrop()) loadDropped([...event.dataTransfer.files])
})

guard(async () => update(await api.getSettings()))()
