import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { loadEnv } from 'vite'

const root = '.tmp/domestic-assets-release'
const report = JSON.parse(await readFile(`${root}/manifest.json`, 'utf8'))
const env = loadEnv('production', process.cwd(), 'VITE_')
const base = `https://${env.VITE_CLOUDBASE_ENV_ID}.api.tcloudbasegateway.com/v1/storages/object/`
const sha = bytes => createHash('sha256').update(bytes).digest('hex')
let index = 0, verified = 0
const results = []
async function transfer(file) {
  const bytes = await readFile(`${root}/mirror/assets/${file.name}`)
  assert.equal(sha(bytes), file.sha256)
  const key = `media/${report.prefix}/assets/${file.name}`
  const url = new URL(`assets/${file.name}`, report.baseUrl).href
  const started = Date.now()
  const existing = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(20000) })
  if (!existing.ok || Number(existing.headers.get('content-length')) !== bytes.length) {
    const upload = await fetch(base + key, {
      method: 'POST', headers: { Authorization: `Bearer ${env.VITE_CLOUDBASE_PUBLISHABLE_KEY}`, 'Content-Type': file.contentType, 'Cache-Control': 'max-age=31536000', 'x-upsert': 'true' },
      body: bytes, signal: AbortSignal.timeout(30000)
    })
    if (!upload.ok) throw new Error(`Upload ${file.name}: ${upload.status} ${await upload.text()}`)
    await upload.arrayBuffer()
  }
  const response = await fetch(url, { headers: { Origin: 'https://ycx.lununl.cn' }, signal: AbortSignal.timeout(30000) })
  const actual = Buffer.from(await response.arrayBuffer())
  assert(response.ok, `Download ${file.name}: ${response.status}`)
  assert.equal(sha(actual), file.sha256, file.name)
  assert(response.headers.get('content-type')?.startsWith(file.contentType), `MIME ${file.name}`)
  assert(['*', 'https://ycx.lununl.cn'].includes(response.headers.get('access-control-allow-origin')), `CORS ${file.name}`)
  results.push({ name: file.name, sha256: file.sha256, bytes: actual.length, ms: Date.now() - started })
  if (++verified % 10 === 0 || verified === report.files.length) console.log(JSON.stringify({ verified, total: report.files.length }))
}
await Promise.all(Array.from({ length: 4 }, async () => { while (index < report.files.length) await transfer(report.files[index++]) }))
await writeFile(`${root}/verified.json`, JSON.stringify({ version: report.version, baseUrl: report.baseUrl, verifiedAt: new Date().toISOString(), files: results }, null, 2))
console.log(JSON.stringify({ result: 'PASS', verified, totalBytes: results.reduce((n, r) => n + r.bytes, 0) }))
