import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { resolve, relative } from 'node:path'
import { loadEnv } from 'vite'
import cloudbase from '@cloudbase/js-sdk'
import { resolveAssetUrl } from '../reader/src/assetUrl.js'

const root = fileURLToPath(new URL('../', import.meta.url))
const localRoot = resolve(root, 'public/raz-reader')
const reportRoot = resolve(root, '.tmp/cos-reader')
const env = { ...loadEnv('production', root, 'VITE_'), ...process.env }
const hash = (bytes, algorithm = 'sha256') => createHash(algorithm).update(bytes).digest('hex')
const types = { '.json': 'application/json', '.webp': 'image/webp', '.mp3': 'audio/mpeg' }
const files = []
async function walk(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = resolve(directory, entry.name)
    if (entry.isDirectory()) await walk(path)
    else if (entry.isFile()) {
      const key = relative(localRoot, path).replaceAll('\\', '/')
      resolveAssetUrl(key, 'https://example.invalid/')
      const contentType = types[key.slice(key.lastIndexOf('.'))]
      if (!contentType) throw new Error(`Unsupported library file: ${key}`)
      const bytes = await readFile(path)
      files.push({ key, size: bytes.length, sha256: hash(bytes), md5: hash(bytes, 'md5'), contentType })
    } else throw new Error(`Library contains a non-regular file: ${path}`)
  }
}
await walk(resolve(localRoot, 'library'))
files.sort((a, b) => a.key.localeCompare(b.key, 'en'))
const inventory = new Map(files.map(file => [file.key, file]))
const index = JSON.parse(await readFile(resolve(localRoot, 'library/index.json'), 'utf8'))
for (const book of index.books) {
  resolveAssetUrl(book.detail, 'https://example.invalid/')
  if (!inventory.has(book.detail)) throw new Error(`Missing book data: ${book.detail}`)
  const data = JSON.parse(await readFile(resolve(localRoot, book.detail), 'utf8'))
  const refs = [book.detail, book.cover, data.cover, data.fullAudio,
    ...data.pages.flatMap(page => [page.image, ...page.hotspots.map(hotspot => hotspot.audio)])].filter(Boolean)
  for (const ref of refs) {
    resolveAssetUrl(ref, 'https://example.invalid/')
    if (!inventory.has(ref)) throw new Error(`Missing referenced asset: ${ref}`)
  }
}
const version = hash(JSON.stringify(files)).slice(0, 20)
const prefix = `raz-reader/${version}`
const bucketName = 'media'
if (!env.VITE_CLOUDBASE_ENV_ID) throw new Error('CloudBase environment ID is missing')
const baseUrl = `https://${env.VITE_CLOUDBASE_ENV_ID}.api.tcloudbasegateway.com/v1/storages/object/public/${bucketName}/${prefix}/`
const manifest = { version, prefix, bucket: bucketName, baseUrl, books: index.books.length,
  fileCount: files.length, totalBytes: files.reduce((n, file) => n + file.size, 0), files }
await mkdir(reportRoot, { recursive: true })
await writeFile(resolve(reportRoot, 'manifest.json'), JSON.stringify(manifest, null, 2))
console.log(JSON.stringify({ ...manifest, files: undefined, mode: process.argv.includes('--upload') ? 'upload' : 'inventory' }))
if (!process.argv.includes('--upload')) process.exit(0)
if (!env.VITE_CLOUDBASE_ENV_ID || !env.VITE_CLOUDBASE_PUBLISHABLE_KEY) throw new Error('CloudBase configuration is missing')
const app = cloudbase.init({ env: env.VITE_CLOUDBASE_ENV_ID, region: env.VITE_CLOUDBASE_REGION || 'ap-shanghai', accessKey: env.VITE_CLOUDBASE_PUBLISHABLE_KEY, timeout: 120000 })
const bucket = app.storage.from(bucketName)
let verified = 0
async function transfer(file) {
  const url = resolveAssetUrl(file.key, baseUrl)
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const existing = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(30000) })
      if (!(existing.ok && Number(existing.headers.get('content-length')) === file.size && existing.headers.get('etag')?.replaceAll('"', '') === file.md5)) {
        if (existing.status !== 404 && !existing.ok) throw new Error(`Unexpected object status: ${existing.status}`)
        const uploaded = await bucket.upload(`${prefix}/${file.key}`, await readFile(resolve(localRoot, file.key)), {
          contentType: file.contentType, cacheControl: '31536000', upsert: true,
        })
        if (uploaded.error) throw new Error(`Upload failed: ${uploaded.error.message}`)
      }
      // Verify the public read path, every byte, and the media type before release.
      const response = await fetch(url, { headers: { Origin: 'https://ycx.lununl.cn' }, signal: AbortSignal.timeout(120000) })
      if (!response.ok) throw new Error(`Public download failed: ${response.status}`)
      const bytes = Buffer.from(await response.arrayBuffer())
      if (bytes.length !== file.size || hash(bytes) !== file.sha256) throw new Error(`Checksum mismatch: ${file.key}`)
      if (!response.headers.get('content-type')?.startsWith(file.contentType)) throw new Error(`Incorrect content type: ${file.key}`)
      verified++
      if (verified % 50 === 0 || verified === files.length) console.log(JSON.stringify({ verified, total: files.length }))
      return
    } catch (error) {
      if (attempt === 2) throw new Error(`${file.key}: ${error.message}`)
      await new Promise(done => setTimeout(done, 1000 * (attempt + 1)))
    }
  }
}
try {
  const queue = files.filter(file => file.key !== 'library/index.json')
  let next = 0
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (next < queue.length) await transfer(queue[next++])
  }))
  await transfer(inventory.get('library/index.json'))
  await writeFile(resolve(reportRoot, 'verified.json'), JSON.stringify({ ...manifest, files: undefined, verified, verifiedAt: new Date().toISOString() }, null, 2))
  console.log(`Verified COS library. Set VITE_READER_ASSET_BASE_URL=${baseUrl}`)
  process.exit(0)
} catch (error) {
  console.error(error.message)
  process.exit(1)
}
