// Operates only on explicitly seeded disposable sec_auth_* accounts.
import assert from 'node:assert/strict'
import { readFile, mkdir, writeFile } from 'node:fs/promises'
const config = JSON.parse(await readFile('.tmp/cloudbase-migration/client-config.json', 'utf8'))
const base = `https://${config.envId}.api.tcloudbasegateway.com/v1/rdb/rest/`
const user = 'sec_auth_limit_20261025', admin = 'sec_auth_admin_20261025'
const password = 'Temporary-Auth-Probe-2026!'
const mode = process.argv[2]
const checks = []
async function rpc(name, args = {}, token) {
  const response = await fetch(base + 'rpc/' + name, {
    method: 'POST', headers: { Authorization: `Bearer ${config.publishableKey}`, 'Content-Type': 'application/json', ...(token ? { 'X-Csrfcode': 'study-v1.' + token } : {}) },
    body: JSON.stringify(args), signal: AbortSignal.timeout(15000)
  })
  const text = await response.text()
  let data
  try { data = JSON.parse(text) } catch {}
  return { status: response.status, data }
}
const args = (candidate_username = user, candidate_password = password) => ({ candidate_username, candidate_password })
if (mode === 'before-lock') {
  assert.equal((await rpc('verify_login', args())).data, true)
  assert.equal((await rpc('check_admin', args())).data, false)
  const session = (await rpc('create_growth_session', args())).data
  assert.match(session?.token || '', /^[0-9a-f]{64}$/)
  assert(new Date(session.expires_at) - Date.now() <= 30 * 86400000 + 5000)
  assert.equal((await rpc('study_request_identity', {}, session.token)).data?.username, user)
  const adminSession = (await rpc('create_growth_session', args(admin))).data
  assert.match(adminSession?.token || '', /^[0-9a-f]{64}$/)
  assert(new Date(adminSession.expires_at) - Date.now() <= 12 * 3600000 + 5000)
  assert.equal((await rpc('study_request_identity', {}, adminSession.token)).data?.admin, true)
  checks.push('Student and administrator passwords, sessions and shorter expiry work')
  const target = 'sec_auth_created_20261025'
  const createArgs = { admin_username: admin, admin_password: password, new_username: target, new_password: password }
  assert((await rpc('create_app_user', createArgs)).status >= 400)
  assert((await rpc('create_app_user', createArgs, session.token)).status >= 400)
  assert((await rpc('create_app_user', createArgs, adminSession.token)).status < 300)
  assert.equal((await rpc('verify_login', args(target))).data, true)
  assert((await rpc('set_app_password', { admin_username: admin, admin_password: password, target_username: target, new_password: password + '2' }, adminSession.token)).status < 300)
  assert.equal((await rpc('verify_login', args(target, password + '2'))).data, true)
  assert((await rpc('delete_app_user', { admin_username: admin, admin_password: password, target_username: target }, adminSession.token)).status < 300)
  checks.push('Anonymous/student admin mutations denied; real administrator create/reset/delete works on disposable account')
  assert((await rpc('list_app_users')).status >= 400)
  assert((await rpc('list_app_users', {}, session.token)).status >= 400)
  assert(Array.isArray((await rpc('list_app_users', {}, adminSession.token)).data))
  for (let i = 0; i < 10; i++) {
    const name = ['verify_login', 'check_admin', 'create_growth_session'][i % 3]
    const result = await rpc(name, args(user, 'isolated-wrong-password'))
    assert.equal(result.status, 200)
    assert.equal(result.data, name === 'create_growth_session' ? null : false)
  }
  assert.equal((await rpc('verify_login', args())).data, false)
  assert.equal((await rpc('create_growth_session', args())).data, null)
  assert.equal((await rpc('check_admin', args())).data, false)
  checks.push('Ten failures across all three password endpoints persist and lock further login/session creation')
  assert.equal((await rpc('revoke_study_session', { p_token: session.token })).data, true)
  assert.equal((await rpc('study_request_identity', {}, session.token)).data, null)
  assert.equal((await rpc('revoke_study_session', { p_token: adminSession.token })).data, true)
  checks.push('Server-side session revocation invalidates the opaque token')
} else if (mode === 'after-unlock') {
  assert.equal((await rpc('verify_login', args())).data, true)
  const result = await rpc('create_growth_session', args())
  assert.match(result.data?.token || '', /^[0-9a-f]{64}$/)
  await rpc('revoke_study_session', { p_token: result.data.token })
  checks.push('Login recovers after cooldown and successful authentication clears failures')
} else throw new Error('Use before-lock or after-unlock with disposable accounts seeded by management SQL')
await mkdir('.tmp/security-audit-20261025', { recursive: true })
await writeFile(`.tmp/security-audit-20261025/auth-${mode}.json`, JSON.stringify({ checkedAt: new Date().toISOString(), result: 'PASS', checks }, null, 2))
console.log(JSON.stringify({ result: 'PASS', checks }))
