import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile, readdir, mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { startupEntryOf } from './inline-startup.mjs'

const origin = 'https://ycx-d0gvm56pa0e15ba9d-1406516883.tcloudbaseapp.com'
const root = resolve('dist-cloudbase')
const localHtml = await readFile(resolve(root, 'index.html'), 'utf8')
const entry = startupEntryOf(localHtml)
assert(entry?.startsWith('/assets/'), 'CloudBase startup must use a same-origin module')
const hash = bytes => createHash('sha256').update(bytes).digest('hex')
const checks = []
async function check(path, file = path === '/' ? '/index.html' : path) {
  const response = await fetch(new URL(path, origin), { cache: 'no-store', signal: AbortSignal.timeout(45000) })
  assert.equal(response.status, 200, `${path}: HTTP ${response.status}`)
  const type = response.headers.get('content-type') || ''
  const disposition = response.headers.get('content-disposition') || ''
  const remote = Buffer.from(await response.arrayBuffer())
  const local = await readFile(resolve(root, '.' + file))
  assert.equal(hash(remote), hash(local), `${path}: content differs from local build`)
  if (/\.js$/.test(file)) {
    assert(/^(?:text|application)\/(?:javascript|ecmascript)(?:;|$)/i.test(type), `${path}: invalid JavaScript MIME ${type}`)
    assert(!/^\s*(?:<!doctype|<html)/i.test(remote.toString('utf8')), `${path}: HTML returned as JavaScript`)
  } else if (/\.css$/.test(file)) assert(/^text\/css(?:;|$)/i.test(type), `${path}: invalid CSS MIME ${type}`)
  else if (/\.html$/.test(file)) assert(/^text\/html(?:;|$)/i.test(type), `${path}: invalid HTML MIME ${type}`)
  checks.push({ path, status: response.status, contentType: type, contentDisposition: disposition, bytes: remote.length, sha256: hash(remote) })
  return remote.toString('utf8')
}
const html = await check('/')
assert.equal(startupEntryOf(html), entry)
await check('/index.html')
const readerHtml = await check('/raz-reader/index.html')
const paths = new Set((await readdir(resolve(root, 'assets')))
  .filter(name => /\.(js|css)$/.test(name)).map(name => '/assets/' + name))
for (const match of readerHtml.matchAll(/(?:src|href)="([^"\s]+\.(?:js|css))"/g)) {
  const url = new URL(match[1], origin + '/raz-reader/index.html')
  assert.equal(url.origin, origin)
  paths.add(url.pathname)
}
assert(paths.has(entry), 'Startup entry missing from release')
assert([...paths].some(path => /\/App-.*\.js$/.test(path)), 'Main app module missing')
const pending = [...paths]
await Promise.all(Array.from({ length: 6 }, async () => {
  while (pending.length) await check(pending.shift())
}))
await mkdir('.tmp/cloudbase-publish', { recursive: true })
const report = { verifiedAt: new Date().toISOString(), origin, envId: 'ycx-d0gvm56pa0e15ba9d', region: 'ap-shanghai', entry, total: checks.length, defaultDomainPolicy: 'CloudBase may show a test-site notice on navigation and add Content-Disposition: attachment to resource responses. This check verifies raw artifacts; browser validation is separate.', checks: checks.sort((a, b) => a.path.localeCompare(b.path)) }
await writeFile('.tmp/cloudbase-publish/verification.json', JSON.stringify(report, null, 2) + '\n')
console.log(`PASS: ${origin}/ — ${checks.length} HTML/JS/CSS responses are HTTP 200, correct MIME, and SHA-256 identical to dist-cloudbase.`)
console.log('Default-domain limitation: first browser navigation may show the CloudBase test-site notice; select 确定访问 to continue. Raw artifact verification does not remove that platform policy.')
