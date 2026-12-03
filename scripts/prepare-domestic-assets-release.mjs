import assert from 'node:assert/strict'
import { readdir, readFile, mkdir, cp, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { extname } from 'node:path'
import { loadEnv } from 'vite'
import { startupEntryOf } from './inline-startup.mjs'
import { relativeAssetPreloads } from './relative-asset-preloads.mjs'

const source = process.env.STUDY_BUILD_DIRECTORY || 'dist'
const root = '.tmp/domestic-assets-release'
const env = loadEnv('production', process.cwd(), 'VITE_')
assert.equal(env.VITE_CLOUDBASE_ENV_ID, 'ycx-d0gvm56pa0e15ba9d')
const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const files = []
for (const name of (await readdir(`${source}/assets`)).sort()) {
  const original = await readFile(`${source}/assets/${name}`)
  const bytes = name.endsWith('.js') ? Buffer.from(relativeAssetPreloads(original.toString())) : original
  files.push({ name, bytes, sha256: sha(bytes), originalSHA256: sha(original), size: bytes.length, contentType: name.endsWith('.js') ? 'application/javascript' : name.endsWith('.css') ? 'text/css' : 'application/octet-stream' })
}
const version = sha(files.map(f => f.name + ':' + f.sha256).join('\n')).slice(0, 20)
const prefix = `web-assets/v1/${version}`
const baseUrl = `https://${env.VITE_CLOUDBASE_ENV_ID}.api.tcloudbasegateway.com/v1/storages/object/public/media/${prefix}/`
const directory = `${root}/dist`
await mkdir(`${root}/mirror/assets`, { recursive: true })
// Retain immutable resources used by pages already open on older releases.
await cp('.tmp/resilient-startup-release/dist', directory, { recursive: true })
await cp(source, directory, { recursive: true })
for (const file of files) await writeFile(`${root}/mirror/assets/${file.name}`, file.bytes)
const originalHtml = await readFile(`${source}/index.html`, 'utf8')
const oldEntry = startupEntryOf(originalHtml)
assert(oldEntry?.startsWith('/assets/'))
const entry = new URL(oldEntry.slice(1), baseUrl).href
const html = originalHtml.replaceAll(oldEntry, entry)
await writeFile(`${directory}/index.html`, html)
const { hash } = createRequire(import.meta.url)('blake3-wasm')
const manifest = {}, lookup = {}, checksums = {}
async function scan(dir, prefix = '') {
  for (const item of await readdir(dir, { withFileTypes: true })) {
    const key = prefix + item.name
    if (item.isDirectory()) { await scan(`${dir}/${item.name}`, key + '/'); continue }
    if (['_headers', '_redirects'].includes(item.name)) continue
    const bytes = await readFile(`${dir}/${item.name}`)
    const digest = hash(bytes.toString('base64') + extname(item.name).slice(1)).toString('hex').slice(0, 32)
    manifest['/' + key] = { hash: digest, size: bytes.length }; lookup[digest] = key; checksums[key] = sha(bytes)
  }
}
await scan(directory)
const result = { directory, source, version, prefix, baseUrl, entry, oldEntry, manifest, lookup, checksums, headers: await readFile(`${directory}/_headers`, 'utf8'), files: files.map(({ bytes, ...file }) => file) }
await writeFile(`${root}/manifest.json`, JSON.stringify(result))
console.log(JSON.stringify({ version, entry: oldEntry, files: files.length, bytes: files.reduce((n, f) => n + f.size, 0), changedModules: files.filter(f => f.sha256 !== f.originalSHA256).map(f => f.name) }))
