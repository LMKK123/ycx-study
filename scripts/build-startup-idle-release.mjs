import assert from 'node:assert/strict'
import { cp, readFile, readdir, writeFile, mkdir, rm } from 'node:fs/promises'
import { join, resolve, sep } from 'node:path'
import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import { transform } from 'esbuild'
import { inlineStartup } from './inline-startup.mjs'

// Patch the last verified live build, retaining unrelated published behavior.
const baseline = '.tmp/hide-practice-modules-release/dist'
const output = '.tmp/startup-idle-release/dist'
const helper = await readFile('src/lib/idlePolling.js', 'utf8')
const suffix = 'perf' + createHash('sha256').update(helper + await readFile('scripts/inline-startup.mjs')).digest('hex').slice(0, 10)
const names = (await readdir(join(baseline, 'assets'))).filter(n => n.endsWith('.js') && n.includes('nomodules'))
const renamed = names.map(n => [n, n.replace(/\.js$/, `-${suffix}.js`)])
const rewrite = text => renamed.reduce((s, [before, after]) => s.replaceAll(before, after), text)
const once = (text, before, after) => { assert.equal(text.split(before).length - 1, 1, before); return text.replace(before, after) }
await mkdir('.tmp/startup-idle-release', { recursive: true })
assert(resolve(output).startsWith(resolve('.tmp/startup-idle-release') + sep))
await rm(resolve(output), { recursive: true, force: true })
await cp(baseline, output, { recursive: true })
const helperFile = `idle-polling-${suffix}.js`
await writeFile(join(output, 'assets', helperFile), (await transform(helper, { format: 'esm', minify: true })).code)
const changed = []
for (const [before, after] of renamed) {
  let text = await readFile(join(baseline, 'assets', before), 'utf8')
  if (before.startsWith('App-')) {
    text = once(text,
      'd(),window.addEventListener("online",d),window.addEventListener("focus",d),document.addEventListener("visibilitychange",d);const v=setInterval(d,6e4);return()=>{clearInterval(v),window.removeEventListener("online",d),window.removeEventListener("focus",d),document.removeEventListener("visibilitychange",d)}',
      'return __studyIdlePolling(d)')
    text = `import{startIdlePolling as __studyIdlePolling}from"./${helperFile}";` + text
    changed.push(after)
  }
  if (before.startsWith('DailyHome-')) {
    text = once(text,
      'c(null),l(""),r(!0),x();const u=setInterval(x,3e4);return window.addEventListener("study-avatar-changed",x),()=>{t.current++,clearInterval(u),window.removeEventListener("study-avatar-changed",x)}',
      'c(null),l(""),r(!0);const u=__studyIdlePolling(x);return window.addEventListener("study-avatar-changed",x),()=>{t.current++,u(),window.removeEventListener("study-avatar-changed",x)}')
    text = `import{startIdlePolling as __studyIdlePolling}from"./${helperFile}";` + text
    changed.push(after)
  }
  const rewritten = rewrite(text)
  await transform(rewritten, { format: 'esm' })
  await writeFile(join(output, 'assets', after), rewritten)
}
let html = rewrite(await readFile(join(baseline, 'index.html'), 'utf8'))
const entry = html.match(/<script\b[^>]*\bsrc="([^"]+\.js)"/)[1]
const entryCode = await readFile(join(output, entry), 'utf8')
html = inlineStartup(html, entryCode, entry)
const headers = await readFile('public/_headers', 'utf8')
await writeFile(join(output, 'index.html'), html)
await writeFile(join(output, '_headers'), headers)
const { hash } = (await import('node:module')).createRequire(import.meta.url)('blake3-wasm')
const manifest = {}, lookup = {}, checksums = {}
async function scan(dir, prefix = '') {
  for (const item of await readdir(dir, { withFileTypes: true })) {
    const rel = prefix + item.name
    if (item.isDirectory()) { await scan(join(dir, item.name), rel + '/'); continue }
    if (item.name === '_headers' || item.name === '_redirects') continue
    const bytes = await readFile(join(dir, item.name))
    const ext = item.name.split('.').at(-1)
    const key = hash(bytes.toString('base64') + ext).toString('hex').slice(0, 32)
    manifest['/' + rel] = { hash: key, size: bytes.length }
    lookup[key] = rel
    checksums[rel] = createHash('sha256').update(bytes).digest('hex')
  }
}
await scan(output)
const report = { directory: output, manifest, lookup, checksums, entry, suffix, changed, helperFile, headers, htmlBytes: Buffer.byteLength(html), htmlGzipBytes: gzipSync(html).length }
await writeFile('.tmp/startup-idle-release/manifest.json', JSON.stringify(report))
console.log(JSON.stringify({ output, suffix, changed, files: Object.keys(manifest).length, htmlBytes: report.htmlBytes, htmlGzipBytes: report.htmlGzipBytes }))
