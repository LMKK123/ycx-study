// Read-only release checks. Never upload fixture recordings or create test users.
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
const env = process.env.VITE_CLOUDBASE_ENV_ID, key = process.env.VITE_CLOUDBASE_PUBLISHABLE_KEY
assert.equal(env, 'ycx-d0gvm56pa0e15ba9d')
assert(key)
const base = `https://${env}.api.tcloudbasegateway.com/v1/`
const checks = []
async function request(path, body) {
  const response = await fetch(base + path, { method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(20000) })
  return { status: response.status, body: await response.json() }
}
const status = await request('functions/study-ise', { action: 'status' })
assert.equal(status.status, 200); assert.equal(status.body.ok, true)
checks.push({ name: 'browser HTTP API status', ...status })
const assessment = await request('functions/study-ise', { action: 'assess', text: 'apple', language: 'en_us' })
assert.equal(assessment.status, 200)
assert.equal(assessment.body.ok, false)
assert.equal(assessment.body.code, status.body.configured ? 'UNAUTHORIZED' : 'NOT_CONFIGURED')
assert(!Object.hasOwn(assessment.body, 'score'))
checks.push({ name: 'missing study session produces no score', ...assessment })
const growth = await request('rdb/rest/rpc/get_study_growth_since', { p_user: 'readaloud-test', p_token: 'a'.repeat(64), p_revision: null })
assert(growth.status >= 400, 'Invalid study session must not read growth')
checks.push({ name: 'invalid study session rejected', status: growth.status, code: growth.body.code })
for (const table of ['exercise_questions', 'exercise_attempts', 'exercise_study_cards', 'study_growth']) {
  const result = await request(`rdb/rest/${table}?select=*&limit=1`)
  assert(result.status >= 400 || (Array.isArray(result.body) && result.body.length === 0), `Anonymous ${table} read must not disclose rows`)
  checks.push({ name: `anonymous ${table} read denied or empty`, status: result.status })
}
const hosting = 'https://ycx-d0gvm56pa0e15ba9d-1406516883.tcloudbaseapp.com'
for (const file of ['questions.schema.json', 'daily-exercise-package.schema.json', 'daily-exercise-package.example.json', 'ai-daily-exercise-prompt.txt']) {
  const path = '/exercise-templates/' + file
  const response = await fetch(hosting + path, { cache: 'no-store', signal: AbortSignal.timeout(30000) })
  assert.equal(response.status, 200)
  const bytes = Buffer.from(await response.arrayBuffer())
  const hash = value => createHash('sha256').update(value).digest('hex')
  assert.equal(hash(bytes), hash(readFileSync('dist-cloudbase' + path)), `Published template differs: ${file}`)
  checks.push({ name: 'published template ' + file, status: response.status, sha256: hash(bytes) })
}
writeFileSync('docs/validation/ise-live-status.json', JSON.stringify({ checkedAt: new Date().toISOString(), env, configured: status.body.configured, checks, realIseAudio: status.body.configured ? 'Not exercised by this read-only status check. See ise-config-live-results.json for the separate live scoring verification.' : 'Not run: no ISE credentials configured. No score fixtures sent to production.' }, null, 2) + '\n')
console.log(`PASS live proxy HTTP, ${status.body.configured ? 'unauthorized requests rejected' : '未配置评分服务 (no fabricated score)'}, and existing private record isolation (${checks.length} checks).`)
