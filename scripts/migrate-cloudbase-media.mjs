import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { resolve, dirname, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import cloudbase from '@cloudbase/js-sdk'

const root = fileURLToPath(new URL('../.tmp/cloudbase-migration/', import.meta.url))
const config = JSON.parse(await readFile(resolve(root, 'client-config.json'), 'utf8'))
const files = JSON.parse(await readFile(resolve(root, 'source-media.json'), 'utf8'))
const app = cloudbase.init({ env: config.envId, region: config.region, accessKey: config.publishableKey, timeout: 120000 })
const bucket = app.storage.from('media')
const results = []
const digest = bytes => createHash('sha256').update(bytes).digest('hex')
const fetchFile = async url => {
  const response = await fetch(url, { signal: AbortSignal.timeout(120000) })
  if (!response.ok) throw new Error(`Media HTTP ${response.status}`)
  return Buffer.from(await response.arrayBuffer())
}
for (const file of files) {
  if (file.name.split('/').some(part => part === '..' || !part) || file.name.includes('\\')) throw new Error('Unsafe object path')
  const local = resolve(root, 'media', ...file.name.split('/'))
  const mediaRoot = resolve(root, 'media')
  if (!local.startsWith(mediaRoot + sep)) throw new Error('Object path escaped backup directory')
  const encoded = file.name.split('/').map(encodeURIComponent).join('/')
  const sourceUrl = `https://eyhtewzfkvzcdssrikdr.supabase.co/storage/v1/object/public/media/${encoded}`
  const bytes = await fetchFile(sourceUrl)
  if (bytes.length !== file.size) throw new Error('Source size differs from inventory')
  await mkdir(dirname(local), { recursive: true })
  await writeFile(local, bytes)
  const uploaded = await bucket.upload(file.name, bytes, { contentType: file.mime_type || 'application/octet-stream', upsert: true })
  if (uploaded.error) throw new Error(`CloudBase upload failed: ${uploaded.error.message}`)
  const { data: { publicUrl: targetUrl } } = bucket.getPublicUrl(file.name)
  const targetBytes = await fetchFile(targetUrl)
  const sha256 = digest(bytes)
  if (digest(targetBytes) !== sha256) throw new Error('Target media checksum differs from source')
  results.push({ name: file.name, size: bytes.length, sha256, sourceUrl, targetUrl })
  await writeFile(resolve(root, 'media-transfer.json'), JSON.stringify(results, null, 2))
  console.log(JSON.stringify({ transferred: results.length, total: files.length, bytes: bytes.length, verified: true }))
}
console.log(JSON.stringify({ mediaMigrationComplete: true, files: results.length, totalBytes: results.reduce((n, f) => n + f.size, 0) }))
process.exit(0)
