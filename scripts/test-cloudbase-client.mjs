import assert from 'node:assert/strict'
import { createCloudbaseClient } from '../src/lib/cloudbaseClient.js'

const calls = []
let reply = []
let status = 200
const db = createCloudbaseClient({ env: 'isolated-test', publishableKey: 'test-key' }, async (url, init) => {
  calls.push({ url: new URL(url), init })
  return new Response(status === 204 ? null : JSON.stringify(reply), { status, headers: { 'Content-Type': 'application/json', 'Content-Range': '0-0/1' } })
})
reply = [{ id: 'one' }]
const rows = await db.from('words').select('id', { count: 'exact' }).eq('user_id', 'test').in('id', ['one', 'two']).order('created_at', { ascending: false }).range(0, 9)
assert.equal(rows.error, null)
assert.equal(rows.count, 1)
assert.deepEqual(rows.data, reply)
assert.equal(calls[0].url.origin, 'https://isolated-test.api.tcloudbasegateway.com')
assert.equal(calls[0].url.pathname, '/v1/rdb/rest/words')
assert.equal(calls[0].url.searchParams.get('user_id'), 'eq.test')
assert.equal(calls[0].url.searchParams.get('order'), 'created_at.desc')
assert.equal(calls[0].init.headers.get('authorization'), 'Bearer test-key')
reply = { id: 'one' }
assert.deepEqual((await db.from('words').insert({ id: 'one' }).select().single()).data, reply)
assert.equal(calls.at(-1).init.method, 'POST')
assert.equal(calls.at(-1).init.headers.get('accept'), 'application/vnd.pgrst.object+json')
status = 204
assert.equal((await db.from('words').update({ spelling: 'one' }).eq('id', 'one')).error, null)
assert.equal(calls.at(-1).init.method, 'PATCH')
assert.equal((await db.from('words').delete().eq('id', 'one')).error, null)
assert.equal(calls.at(-1).init.method, 'DELETE')
await db.from('word_review_logs').upsert({ question_id: 'one' }, { onConflict: 'question_id', ignoreDuplicates: true })
assert.equal(calls.at(-1).url.searchParams.get('on_conflict'), 'question_id')
assert.match(calls.at(-1).init.headers.get('prefer'), /resolution=ignore-duplicates/)
status = 200
for (const value of [false, true, null]) { reply = value; assert.equal((await db.rpc('verify_login', {})).data, value) }
status = 503; reply = { message: 'unavailable' }
let before = calls.length
assert((await db.from('words').select()).error)
assert.equal(calls.length - before, 2)
before = calls.length
assert((await db.from('words').insert({ id: 'one' })).error)
assert.equal(calls.length - before, 1, 'Uncertain writes must never be replayed')
console.log('PASS: official CloudBase query builder preserves reads, counts, filters, insert/select/single, update, delete, upsert, scalar RPCs, auth and bounded retry rules.')
