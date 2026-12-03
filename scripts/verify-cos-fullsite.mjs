import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
const root = '.tmp/cos-fullsite'
const manifest = JSON.parse(await readFile(`${root}/manifest.json`, 'utf8'))
let next = 0, verified = 0
const checks = []
await Promise.all(Array.from({ length: 4 }, async () => {
  while (next < manifest.files.length) {
    const file = manifest.files[next++]
    const started = Date.now()
    const response = await fetch(new URL(file.key, manifest.baseUrl), { headers: { Origin: 'https://ycx.lununl.cn' }, signal: AbortSignal.timeout(60000) })
    const bytes = Buffer.from(await response.arrayBuffer())
    assert(response.ok, `${file.key}: ${response.status}`)
    assert.equal(createHash('sha256').update(bytes).digest('hex'), file.sha256, file.key)
    if (/\.(js|css)$/.test(file.key)) {
      assert(response.headers.get('content-type')?.startsWith(file.contentType), `MIME ${file.key}`)
      assert(['*', 'https://ycx.lununl.cn'].includes(response.headers.get('access-control-allow-origin')), `CORS ${file.key}`)
    }
    checks.push({ key: file.key, bytes: bytes.length, ms: Date.now() - started, contentType: response.headers.get('content-type'), sha256: file.sha256 })
    if (++verified % 10 === 0 || verified === manifest.files.length) console.log(JSON.stringify({ verified, total: manifest.files.length }))
  }
}))
await writeFile(`${root}/verified.json`, JSON.stringify({ version: manifest.version, verifiedAt: new Date().toISOString(), files: checks }, null, 2))
console.log(JSON.stringify({ result: 'PASS', verified, totalBytes: checks.reduce((n, f) => n + f.bytes, 0) }))
