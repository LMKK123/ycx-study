import assert from 'node:assert/strict'
import { cp, readFile, writeFile, mkdir, readdir, rm } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { join, extname, resolve, sep } from 'node:path'
import { createRequire } from 'node:module'
import { build } from 'esbuild'
import { gzipSync } from 'node:zlib'
import { nativeStartupHtml } from './native-startup.mjs'
import { startupEntryOf } from './inline-startup.mjs'
import { guardModuleImports } from './guard-module-imports.mjs'

const require = createRequire(import.meta.url)
const { parse } = require('@babel/parser')
const { hash } = require('blake3-wasm')
const baseline = '.tmp/startup-idle-release/dist'
const root = '.tmp/resilient-startup-release'
const directory = `${root}/dist`
const previous = JSON.parse(await readFile('.tmp/startup-idle-release/manifest.json', 'utf8'))
const oldHtml = await readFile(`${baseline}/index.html`, 'utf8')
const oldEntry = startupEntryOf(oldHtml)
const oldClient = (await readdir(`${baseline}/assets`)).find(name => /^cloudbase-.*perff1a03a133b\.js$/.test(name))
assert(oldEntry && oldClient)
// Read only public frontend configuration from the verified published bundle.
const oldCode = await readFile(`${baseline}/assets/${oldClient}`, 'utf8')
const ast = parse(oldCode, { sourceType: 'module' })
let config
function visit(node) {
  if (!node || typeof node !== 'object') return
  if (node.type === 'ObjectExpression' && node.properties.some(p => p.key?.name === 'VITE_CLOUDBASE_ENV_ID')) {
    config = Object.fromEntries(node.properties.filter(p => p.type === 'ObjectProperty').map(p => [p.key.name || p.key.value, p.value.value]))
  }
  for (const value of Object.values(node)) if (Array.isArray(value)) value.forEach(visit); else if (value && typeof value === 'object') visit(value)
}
visit(ast)
assert(config?.VITE_CLOUDBASE_ENV_ID && config.VITE_CLOUDBASE_PUBLISHABLE_KEY)
const inputs = ['src/nativeStartup.js', 'src/lib/cloudbaseClient.js', 'src/lib/cloudbaseStorage.js', 'src/lib/moduleLoader.js', 'src/lib/auth.js', 'scripts/native-startup.mjs', 'scripts/guard-module-imports.mjs']
const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const suffix = 'resilient' + sha((await Promise.all(inputs.map(path => readFile(path)))).map(b => b.toString()).join('\n')).slice(0, 10)
await mkdir(root, { recursive: true })
assert.equal(resolve(directory), resolve('.tmp/resilient-startup-release/dist'))
assert(resolve(directory).startsWith(resolve(root) + sep))
await rm(resolve(directory), { recursive: true, force: true })
await cp(baseline, directory, { recursive: true })
const clientName = `cloudbase-${suffix}.js`
const built = await build({
  stdin: { contents: `import{createCloudbaseClient}from'./src/lib/cloudbaseClient.js';export const supabase=createCloudbaseClient(${JSON.stringify({ env: config.VITE_CLOUDBASE_ENV_ID, publishableKey: config.VITE_CLOUDBASE_PUBLISHABLE_KEY, region: config.VITE_CLOUDBASE_REGION })});export const MEDIA_BUCKET='media';export const DATABASE_PROVIDER='cloudbase';export const cloudbaseApp={rdb:()=>supabase,storage:supabase.storage};`, resolveDir: process.cwd() },
  bundle: true, platform: 'browser', format: 'esm', splitting: true, minify: true,
  outdir: `${directory}/assets`, entryNames: clientName.slice(0, -3), chunkNames: `cloudbase-[name]-[hash]-${suffix}`
})
const current = (await readdir(`${baseline}/assets`)).filter(n => n.endsWith('-perff1a03a133b.js'))
const mapping = Object.fromEntries(current.map(n => [n, n === oldClient ? clientName : n.replace(/\.js$/, `-${suffix}.js`)]))
const rewrite = text => Object.entries(mapping).reduce((s, [old, next]) => s.replaceAll(old, next), text)
for (const old of current) {
  if (old === oldClient) continue
  const bytes = await readFile(`${baseline}/assets/${old}`)
  assert.equal(sha(bytes), previous.checksums[`assets/${old}`], 'Baseline asset changed')
  await writeFile(`${directory}/assets/${mapping[old]}`, guardModuleImports(rewrite(bytes.toString())))
}
for (const name of await readdir(`${directory}/assets`)) {
  if (name.startsWith('cloudbase-') && name.includes(suffix) && name.endsWith('.js')) {
    const path = `${directory}/assets/${name}`
    await writeFile(path, guardModuleImports(await readFile(path, 'utf8')))
  }
}
const entry = rewrite(oldEntry)
const html = await nativeStartupHtml(rewrite(oldHtml), { entry, env: config.VITE_CLOUDBASE_ENV_ID, publishableKey: config.VITE_CLOUDBASE_PUBLISHABLE_KEY })
await writeFile(`${directory}/index.html`, html)
await cp('public/_headers', `${directory}/_headers`)
const manifest = {}, lookup = {}, checksums = {}
async function scan(dir, prefix = '') {
  for (const item of await readdir(dir, { withFileTypes: true })) {
    const rel = prefix + item.name
    if (item.isDirectory()) { await scan(join(dir, item.name), rel + '/'); continue }
    if (['_headers', '_redirects'].includes(item.name)) continue
    const bytes = await readFile(join(dir, item.name))
    const key = hash(bytes.toString('base64') + extname(item.name).slice(1)).toString('hex').slice(0, 32)
    manifest['/' + rel] = { hash: key, size: bytes.length }; lookup[key] = rel; checksums[rel] = sha(bytes)
  }
}
await scan(directory)
const headers = await readFile(`${directory}/_headers`, 'utf8')
const report = { directory, entry, suffix, clientName, headers, manifest, lookup, checksums, htmlBytes: Buffer.byteLength(html), htmlGzipBytes: gzipSync(html).length }
await writeFile(`${root}/manifest.json`, JSON.stringify(report))
console.log(JSON.stringify({ directory, suffix, entry, htmlBytes: report.htmlBytes, htmlGzipBytes: report.htmlGzipBytes, clientBytes: (await readFile(`${directory}/assets/${clientName}`)).length, preservedBaselineFiles: Object.keys(previous.manifest).length }))
