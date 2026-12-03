import assert from 'node:assert/strict'
import { createBoundedFetch } from '../src/lib/request.js'

const url = 'https://example.test/rest/v1/words'
let calls = 0
let signals = []
const hung = createBoundedFetch(async (_, { signal }) => {
  calls++; signals.push(signal)
  return new Promise(() => {})
}, 10)
await assert.rejects(hung(url), /连接超时/)
assert.equal(calls, 2, 'A hanging read gets one retry, then settles')
assert(signals.every(signal => signal.aborted), 'Timed-out network requests are cancelled')
calls = 0
await assert.rejects(hung(url, { method: 'POST', body: '{}' }), /连接超时/)
assert.equal(calls, 1, 'Never retry an uncertain write')

calls = 0
const recover = createBoundedFetch(async () => {
  calls++
  if (calls === 1) throw new TypeError('Failed to fetch')
  return new Response('[{"id":"word"}]', { headers: { 'Content-Range': '0-0/1' } })
})
const recovered = await recover(url)
assert.deepEqual(await recovered.json(), [{ id: 'word' }])
assert.equal(recovered.headers.get('content-range'), '0-0/1')
assert.equal(calls, 2)

calls = 0
const unavailable = createBoundedFetch(async () => {
  calls++
  return new Response('{}', { status: 503 })
})
assert.equal((await unavailable('https://example.test/rest/v1/rpc/get_study_growth', { method: 'POST' })).status, 503)
assert.equal(calls, 2, 'Read-only growth RPC can retry')
calls = 0
await unavailable('https://example.test/rest/v1/rpc/save_study_growth_secure', { method: 'POST' })
assert.equal(calls, 1, 'Growth writes must not retry automatically')

const stalledBody = createBoundedFetch(async () => ({
  arrayBuffer: () => new Promise(() => {})
}), 10)
await assert.rejects(stalledBody(url), /连接超时/, 'Body download must also time out')
const controller = new AbortController()
controller.abort()
calls = 0
await assert.rejects(unavailable(url, { signal: controller.signal }), /请求已取消/)
assert.equal(calls, 0)
const empty = createBoundedFetch(async () => new Response(null, { status: 204 }))
assert.equal((await empty(url, { method: 'DELETE' })).status, 204)
console.log('Loading request tests passed: timeout, body stall, safe read retries, no write replay, cancellation and response preservation.')
