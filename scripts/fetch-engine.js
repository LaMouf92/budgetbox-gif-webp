// Télécharge gif2webp (Google, libwebp) et vérifie son empreinte avant de l'utiliser.
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { chmod, copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

const VERSION = '1.6.0'
const BASE_URL = 'https://storage.googleapis.com/downloads.webmproject.org/releases/webp'
const ENGINES = {
  darwin: [
    { target: 'mac-arm64', archive: `libwebp-${VERSION}-mac-arm64.tar.gz`, sha256: 'bc6bf84cc70f3f8574fba797d1e4a7dea4feebe9fa4be919f202413ea2b3b8f2' },
    { target: 'mac-x64', archive: `libwebp-${VERSION}-mac-x86-64.tar.gz`, sha256: 'f112dd83b420ab2a4b27d46610d9827ddf4200216023281de378647ecca31c2a' }
  ],
  win32: [
    { target: 'win-x64', archive: `libwebp-${VERSION}-windows-x64.zip`, sha256: '48886f506b21f62e4661f0f4cbfca19800897c385128e8902542d29a950c93f1' }
  ]
}

const root = path.resolve(import.meta.dirname, '..')
const engines = ENGINES[process.platform]
if (!engines) throw new Error(`Système non pris en charge : ${process.platform}`)

// Sous Windows, le tar du système lit les .zip ; celui de Git, non.
const isWindows = process.platform === 'win32'
const tar = isWindows ? path.join(process.env.SystemRoot, 'System32', 'tar.exe') : 'tar'
const binary = isWindows ? 'gif2webp.exe' : 'gif2webp'

for (const { target, archive, sha256 } of engines) {
  const response = await fetch(`${BASE_URL}/${archive}`)
  if (!response.ok) throw new Error(`Téléchargement impossible (${response.status}) : ${archive}`)
  const data = Buffer.from(await response.arrayBuffer())
  const actual = createHash('sha256').update(data).digest('hex')
  if (actual !== sha256) throw new Error(`Empreinte inattendue pour ${archive} : ${actual}`)

  const temp = await mkdtemp(path.join(tmpdir(), 'engine-'))
  try {
    await writeFile(path.join(temp, archive), data)
    execFileSync(tar, ['-xf', archive], { cwd: temp })
    const folder = archive.replace(/\.(tar\.gz|zip)$/, '')
    const destination = path.join(root, 'engine', target)
    await mkdir(destination, { recursive: true })
    await copyFile(path.join(temp, folder, 'bin', binary), path.join(destination, binary))
    await chmod(path.join(destination, binary), 0o755)
    console.log(`${target} : prêt`)
  } finally {
    await rm(temp, { recursive: true, force: true })
  }
}
