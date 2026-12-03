import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile, readdir, cp } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { extname } from 'node:path'
import { loadEnv } from 'vite'
import { build } from 'esbuild'
import { nativeStartupHtml } from './native-startup.mjs'

const root = '.tmp/cos-fullsite'
const previous = JSON.parse(await readFile('.tmp/domestic-assets-release/manifest.json', 'utf8'))
const env = loadEnv('production', process.cwd(), 'VITE_')
const host = 'https://ycx-d0gvm56pa0e15ba9d-1406516883.tcloudbaseapp.com'
const marker = '__STUDY_PUBLIC_ASSET_BASE__/'
const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const types = { '.js': 'application/javascript', '.css': 'text/css', '.html': 'text/html', '.png': 'image/png', '.glb': 'model/gltf-binary', '.json': 'application/json', '.txt': 'text/plain' }
const normalized = []
for (const file of previous.files) {
  const key = `assets/${file.name}`
  let bytes = await readFile(`.tmp/domestic-assets-release/mirror/${key}`)
  if (file.name.endsWith('.js')) {
    let text = bytes.toString()
    text = text.replace(/(["'])(\/(?:collectibles|exercise-templates)\/[^"']+)\1/g, (_, quote, path) => JSON.stringify(marker + path.slice(1)))
    text = text.replace(/(["'])raz-reader\/index\.html\1/g, `(${JSON.stringify(marker + 'raz-reader/index.html')}+"?parentOrigin="+encodeURIComponent(window.location.origin))`)
    bytes = Buffer.from(text)
  }
  normalized.push({ key, bytes })
}
for (const directory of ['collectibles', 'exercise-templates']) {
  for (const name of await readdir(`public/${directory}`)) normalized.push({ key: `${directory}/${name}`, bytes: await readFile(`public/${directory}/${name}`) })
}
const readerHtml = await readFile('public/raz-reader/index.html', 'utf8')
const readerPaths = [...readerHtml.matchAll(/(?:src|href)="\.\/([^"#?]+)"/g)].map(match => match[1])
normalized.push({ key: 'raz-reader/index.html', bytes: Buffer.from(readerHtml) })
for (const path of readerPaths) normalized.push({ key: `raz-reader/${path}`, bytes: await readFile(`public/raz-reader/${path}`) })
const bridgeSource = await readFile('src/lib/readerProgressBridge.js')
const version = sha(Buffer.concat([...normalized.flatMap(f => [Buffer.from(f.key), f.bytes]), bridgeSource, await readFile('src/nativeStartup.js')])).slice(0, 20)
const prefix = `study/releases/${version}`
const baseUrl = `${host}/${prefix}/`
const hosting = `${root}/hosting/study`
const release = `${root}/hosting/${prefix}`
await mkdir(release, { recursive: true })
const files = []
for (const file of normalized) {
  const bytes = /\.(js|html|css|json|txt)$/.test(file.key) ? Buffer.from(file.bytes.toString().replaceAll(marker, baseUrl)) : file.bytes
  const target = `${release}/${file.key}`
  await mkdir(target.slice(0, target.lastIndexOf('/')), { recursive: true })
  await writeFile(target, bytes)
  files.push({ key: file.key, size: bytes.length, sha256: sha(bytes), contentType: types[extname(file.key)] || 'application/octet-stream' })
}
const entry = new URL(previous.oldEntry.slice(1), baseUrl).href
let html = await nativeStartupHtml(await readFile('.tmp/startup-idle-release/dist/index.html', 'utf8'), { entry, env: env.VITE_CLOUDBASE_ENV_ID, publishableKey: env.VITE_CLOUDBASE_PUBLISHABLE_KEY })
const extra = await build({ stdin: { contents: `globalThis.__studyPublicBase=${JSON.stringify(baseUrl)};document.addEventListener('click',async event=>{const a=event.target.closest?.('a[download]');if(!a||new URL(a.href).origin===location.origin)return;event.preventDefault();try{const response=await fetch(a.href,{signal:AbortSignal.timeout(15000)});if(!response.ok)throw new Error('download');const url=URL.createObjectURL(await response.blob());const link=document.createElement('a');link.href=url;link.download=a.download||new URL(a.href).pathname.split('/').pop();link.click();setTimeout(()=>URL.revokeObjectURL(url),60000)}catch{window.open(a.href,'_blank','noopener')}});`, resolveDir: process.cwd() }, bundle: true, write: false, minify: true, format: 'iife' })
html = html.replace('<body>', `<body><script>${extra.outputFiles[0].text}</script>`)
const directUrl = `${host}/study/index.html?v=${version}`
html = html.replace('<p class="login-foot">', `<p class="login-foot"><a href="${directUrl}">国内直达入口</a> · `)
await writeFile(`${release}/index.html`, html)
await writeFile(`${hosting}/index.html`, html)
files.push({ key: 'index.html', size: Buffer.byteLength(html), sha256: sha(html), contentType: 'text/html' })

// Cloudflare retains all previous immutable files; only its mutable homepage
// changes, so existing sessions and older open tabs remain compatible.
const directory = `${root}/cloudflare-dist`
await cp(previous.directory, directory, { recursive: true })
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
const result = { version, host, prefix, baseUrl, entry, directUrl, hosting, release, directory, files, manifest, lookup, checksums, headers: previous.headers }
await writeFile(`${root}/manifest.json`, JSON.stringify(result))
assert.equal(files.filter(f => f.key.endsWith('.glb')).length, 2)
console.log(JSON.stringify({ version, files: files.length, bytes: files.reduce((n, f) => n + f.size, 0), directUrl }))
