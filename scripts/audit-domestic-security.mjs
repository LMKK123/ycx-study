// Read-only audit: no writes, real passwords, or returned records in logs.
import { readFile, mkdir, writeFile } from 'node:fs/promises'
const config = JSON.parse(await readFile('.tmp/cloudbase-migration/client-config.json', 'utf8'))
const release = JSON.parse(await readFile('.tmp/cos-fullsite/manifest.json', 'utf8'))
const base = `https://${config.envId}.api.tcloudbasegateway.com/v1/rdb/rest/`
const results = []
async function check(name, url, init = {}, kind = 'api') {
  try {
    const response = await fetch(url, { ...init, signal: AbortSignal.timeout(20000) })
    const body = await response.text()
    let data
    try { data = JSON.parse(body) } catch {}
    const names = ['content-type', 'access-control-allow-origin', 'access-control-allow-headers', 'content-security-policy', 'x-frame-options', 'x-content-type-options', 'strict-transport-security', 'referrer-policy', 'retry-after']
    const result = { name, status: response.status, headers: Object.fromEntries(names.map(k => [k, response.headers.get(k)])) }
    if (kind === 'api') {
      result.returnedRows = Array.isArray(data) ? data.length : undefined
      result.code = data?.code
      result.scalar = typeof data === 'boolean' || data === null ? data : undefined
    } else {
      result.bytes = Buffer.byteLength(body)
      result.confirmationPage = /确定访问|访问确认/.test(body)
      result.metaCsp = /http-equiv\s*=\s*["']Content-Security-Policy/i.test(body)
      result.includesPublicClientKey = body.includes(config.publishableKey)
      result.securityRelease = body.match(/data-security="([^"]+)"/)?.[1]
      result.frameGuard = body.includes('data-study-frame-guard="v1"')
      result.wasmAllowed = body.includes("'wasm-unsafe-eval'")
      result.blobConnectionsAllowed = /connect-src[^;]*blob:/.test(body)
    }
    results.push(result)
  } catch (error) { results.push({ name, error: error.message }) }
}
const headers = { Authorization: `Bearer ${config.publishableKey}` }
for (const table of ['tasks', 'flowers', 'knowledge_points', 'words', 'word_books', 'word_import_jobs', 'learner_word_states', 'word_quiz_questions', 'word_quiz_sessions', 'word_review_logs', 'exercise_sets', 'exercise_questions', 'exercise_study_cards', 'exercise_attempts', 'exercise_daily_records', 'exercise_daily_reviews']) {
  await check(`anonymous ${table}`, `${base}${table}?limit=1`, { headers })
}
await check('anonymous app_users', `${base}app_users?select=username&limit=1`, { headers })
await check('anonymous study_growth_sessions', `${base}study_growth_sessions?select=username&limit=1`, { headers })
await check('anonymous list_app_users', `${base}rpc/list_app_users`, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: '{}' })
await check('anonymous identity', `${base}rpc/study_request_identity`, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: '{}' })
await check('invalid growth session', `${base}rpc/get_study_growth`, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_user: 'security_audit_nonexistent', p_token: 'invalid-token' }) })
await check('untrusted Origin tasks', `${base}tasks?select=id&limit=1`, { headers: { ...headers, Origin: 'https://security-audit.invalid' } })
await check('forged session tasks', `${base}tasks?select=id&limit=1`, { headers: { ...headers, 'x-study-session': '0'.repeat(64) } })
await check('forged gateway session tasks', `${base}tasks?select=id&limit=1`, { headers: { ...headers, 'X-Csrfcode': 'study-v1.' + '0'.repeat(64) } })
await check('domestic homepage', release.directUrl, {}, 'html')
await check('domestic release homepage', `${release.baseUrl}index.html`, {}, 'html')
await check('Cloudflare homepage', 'https://ycx.lununl.cn/', {}, 'html')
const asset = release.files.find(f => f.key.endsWith('.css'))
if (asset) await check('asset with untrusted Referer', release.baseUrl + asset.key, { headers: { Referer: 'https://security-audit.invalid/' } }, 'asset')
await mkdir('.tmp/security-audit-20261025', { recursive: true })
await writeFile('.tmp/security-audit-20261025/public-probes.json', JSON.stringify({ checkedAt: new Date().toISOString(), results }, null, 2))
console.log(JSON.stringify(results, null, 2))
