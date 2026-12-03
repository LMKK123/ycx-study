// Read-only checks: never add fixture questions or student attempts to production.
import assert from 'node:assert/strict'
import { readFile, readdir, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { loadEnv } from 'vite'

const origin = 'https://ycx-d0gvm56pa0e15ba9d-1406516883.tcloudbaseapp.com'
const settings = loadEnv('production', process.cwd(), 'VITE_')
const checks = []
const hash = value => createHash('sha256').update(value).digest('hex')
for (const file of ['translation.example.json', 'questions.schema.json']) {
  const pathname = '/exercise-templates/' + file
  const response = await fetch(origin + pathname, { cache: 'no-store', signal: AbortSignal.timeout(30000) })
  assert.equal(response.status, 200)
  const bytes = Buffer.from(await response.arrayBuffer())
  assert.equal(hash(bytes), hash(await readFile('dist-cloudbase' + pathname)))
  const json = JSON.parse(bytes.toString('utf8'))
  if (file === 'questions.schema.json') assert(json.$defs.question.properties.type.enum.includes('translation'))
  else assert.equal(json.questions[0].type, 'translation')
  checks.push({ pathname, status: response.status, sha256: hash(bytes) })
}
const files = (await readdir('dist-cloudbase/assets')).filter(file => file.endsWith('.js'))
assert(files.some(file => file.startsWith('TranslationExercise-')))
for (const file of files) {
  const text = await readFile('dist-cloudbase/assets/' + file, 'utf8')
  assert(!text.includes('SILICONFLOW_API_KEY'), 'Server key configuration must not enter frontend JavaScript')
}
const response = await fetch(`https://${settings.VITE_CLOUDBASE_ENV_ID}.api.tcloudbasegateway.com/v1/functions/study-translation`, {
  method: 'POST', signal: AbortSignal.timeout(20000),
  headers: { Authorization: `Bearer ${settings.VITE_CLOUDBASE_PUBLISHABLE_KEY}`, 'Content-Type': 'application/json', Origin: origin },
  body: '{}'
})
const body = await response.json()
assert.equal(response.status, 200)
assert.equal(body.ok, false)
assert(!Object.hasOwn(body, 'result'))
assert.equal(response.headers.get('access-control-allow-origin'), origin)
checks.push({ name: 'Translation endpoint reachable; missing application session produces no result', status: response.status, ok: body.ok })
const report = { checkedAt: new Date().toISOString(), origin, frontendPublished: true, serverKeyConfigurationAbsentFromFrontend: true, checks, studentAttemptWritten: false }
await writeFile('docs/validation/translation-web-release-20261110.json', JSON.stringify(report, null, 2) + '\n')
console.log('PASS published translation template/schema hashes, frontend assets, server-secret boundary and authenticated-function/CORS entry. No live student data written.')
