import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import cloudbase from '@cloudbase/js-sdk'
import { toStudyKey } from '../src/utils/date.js'
import { createCloudbaseRpc } from '../src/lib/cloudbaseRpc.js'

const config = JSON.parse(await readFile(new URL('../.tmp/cloudbase-migration/client-config.json', import.meta.url), 'utf8'))
const probe = JSON.parse(await readFile(new URL('../.tmp/cloudbase-migration/probe-config.json', import.meta.url), 'utf8'))
const app = cloudbase.init({ env: config.envId, region: config.region, accessKey: config.publishableKey, timeout: 30000 })
const db = app.rdb()
const callRpc = createCloudbaseRpc(config.envId, config.publishableKey)
async function rpc(name, args) {
  const { data, error } = await callRpc(name, args)
  if (error) throw new Error(`${name}: ${error.message}`)
  return data
}
assert.equal(await rpc('verify_login', { candidate_username: probe.user, candidate_password: probe.password }), true)
assert.equal(await rpc('verify_login', { candidate_username: probe.user, candidate_password: 'wrong-password' }), false)
assert.equal(await rpc('check_admin', { candidate_username: probe.user, candidate_password: probe.password }), false)
const session = await rpc('create_growth_session', { candidate_username: probe.user, candidate_password: probe.password })
assert(session.token && new Date(session.expires_at).getTime() > Date.now())
const args = { p_user: probe.user, p_token: session.token }
const data = { days: {}, inventory: {}, slots: {}, lights: {}, draws: [], units: [], spelling: {}, courseSessions: {} }
const prior = await rpc('get_study_growth', args)
const revision = prior?.revision || 0
assert.equal(await rpc('save_study_growth_secure', { ...args, p_revision: revision, p_data: data }), true)
assert.equal(await rpc('save_study_growth_secure', { ...args, p_revision: revision, p_data: data }), false)
const growth = await rpc('get_study_growth', args)
assert.equal(growth.revision, revision + 1)
assert.deepEqual(growth.data.days, {})
const candidates = await rpc('get_daily_word_candidates', { ...args, p_date: toStudyKey(), p_ids: [] })
assert.deepEqual(candidates.words, [])
const { data: words, count, error } = await db.from('words').select('id', { count: 'exact' }).limit(1)
assert.equal(error, null)
assert.equal(count, 884)
assert.equal(words.length, 1)
const taskId = `cloudbase-probe-${probe.user}`
const task = await db.from('tasks').upsert({ id: taskId, date: toStudyKey(), title: 'CloudBase connection probe', user_id: probe.user }).select().single()
assert.equal(task.error, null)
assert.equal(task.data.id, taskId)
const updated = await db.from('tasks').update({ completed: true }).eq('id', taskId).eq('user_id', probe.user)
assert.equal(updated.error, null)
const readback = await db.from('tasks').select('id,completed').eq('id', taskId).single()
assert.equal(readback.data.completed, true)
const removed = await db.from('tasks').delete().eq('id', taskId).eq('user_id', probe.user)
assert.equal(removed.error, null)
const protectedRows = await db.from('app_users').select('password_hash')
assert(protectedRows.error || protectedRows.data.length === 0, 'Account hashes must not be readable with a publishable key')
const invalid = await callRpc('get_study_growth', { p_user: probe.user, p_token: 'invalid-token' })
assert(invalid.error, 'Invalid application sessions must be rejected')
console.log('PASS: real CloudBase RPC login/password checks, session creation, protected growth write/read, daily-word RPC, PostgREST counts, account-hash isolation and invalid-token rejection.')
process.exit(0)
