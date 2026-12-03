// Only HEAD requests: confirm retired attachment links cannot be read anonymously.
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
const config = JSON.parse(await readFile('.tmp/cloudbase-migration/client-config.json', 'utf8'))
const files = JSON.parse(await readFile('.tmp/security-hardening/private-files.json', 'utf8'))
const base = `https://${config.envId}.api.tcloudbasegateway.com/v1/storages/object/public/`
const counts = {}, errors = []
for (const file of files) {
  try {
    const key = file.name.split('/').map(encodeURIComponent).join('/')
    for (const bucket of ['media', 'study-private']) {
      const response = await fetch(base + bucket + '/' + key, { method: 'HEAD', signal: AbortSignal.timeout(15000) })
      const result = `${bucket}:${response.status}`
      counts[result] = (counts[result] || 0) + 1
      assert(response.status === 400 || response.status === 401 || response.status === 403 || response.status === 404, 'Attachment must not have an anonymous public URL')
    }
  } catch (error) { errors.push(error.message) }
}
const report = { checkedAt: new Date().toISOString(), attachments: files.length, counts, errors, result: errors.length ? 'FAIL' : 'PASS' }
await writeFile('.tmp/security-audit-20261025/private-links.json', JSON.stringify(report, null, 2))
console.log(JSON.stringify(report))
assert.equal(errors.length, 0)
