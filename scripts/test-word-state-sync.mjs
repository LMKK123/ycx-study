import assert from 'node:assert/strict'
import cloudbase from '@cloudbase/js-sdk'
import { saveReviewedWordState } from '../src/lib/wordStateSync.js'
import { mergeLegacyGrowth } from '../src/lib/growthMigration.js'

const rows = new Map(), writes = []
let beforeWrite = async () => {}, failMethod = '', loseInsertResponse = false
const key = state => `${state.learner_id}:${state.word_id}`
// Exercise the installed CloudBase query builder and its actual request filters.
const app = cloudbase.init({ env: 'word-sync-test', accessKey: 'test-key' })
app.request.fetch = async ({ url: input, ...init }) => {
  const response = await (async () => {
    const url = new URL(input), state = JSON.parse(init.body), method = init.method
    writes.push({ method, url, state })
    await beforeWrite(method, state)
    if (failMethod === method) return Response.json({ message: 'offline' }, { status: 503 })
    const current = rows.get(key(state))
    if (method === 'POST') {
      assert.equal(url.searchParams.get('on_conflict'), 'learner_id,word_id')
      assert.ok(new Headers(init.headers).get('prefer').includes('resolution=ignore-duplicates'))
      if (!current) rows.set(key(state), structuredClone(state))
      if (loseInsertResponse) { loseInsertResponse = false; return Response.json({ message: 'lost response' }, { status: 503 }) }
    } else {
      assert.equal(method, 'PATCH')
      assert.equal(url.searchParams.get('learner_id'), `eq.${state.learner_id}`)
      assert.equal(url.searchParams.get('word_id'), `eq.${state.word_id}`)
      const condition = url.searchParams.get('or')
      const match = condition.match(/^\(last_review_at.is.null,last_review_at.lt.(.+)\)$/)
      assert.ok(match, 'Timestamp comparison must be part of the write')
      if (current && (!current.last_review_at || Date.parse(current.last_review_at) < Date.parse(match[1]))) rows.set(key(state), structuredClone(state))
    }
    return new Response(null, { status: 204 })
  })()
  return { statusCode: response.status, statusMessage: response.statusText, header: Object.fromEntries(response.headers), data: response.status === 204 ? null : await response.json() }
}
const client = app.rdb()
const old = { learner_id: 'learner', word_id: 'apple', last_review_at: '2026-10-08T01:00:00Z', review_count: 1 }
const recent = { ...old, last_review_at: '2026-10-08T02:00:00Z', review_count: 2 }
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r }); return { promise, resolve } }
async function race(method) {
  rows.clear()
  if (method === 'PATCH') rows.set(key(old), { ...old, last_review_at: null })
  const reached = deferred(), release = deferred()
  beforeWrite = async (m, state) => {
    if (m === method && state.last_review_at === old.last_review_at) { reached.resolve(); await release.promise }
  }
  const delayed = saveReviewedWordState(client, old)
  await reached.promise
  await saveReviewedWordState(client, recent)
  release.resolve(); await delayed
  assert.deepEqual(rows.get(key(old)), recent, `Late ${method} must not roll back another device`)
  beforeWrite = async () => {}
}
await race('POST') // Two devices creating the same word for the first time.
await race('PATCH') // The old write finishes after the latest answer.
await saveReviewedWordState(client, { ...recent, review_count: 99 })
assert.deepEqual(rows.get(key(old)), recent, 'Equal timestamp replay must keep the committed result')
await saveReviewedWordState(client, { ...old, learner_id: 'another' })
assert.equal(rows.get('another:apple').review_count, 1)
assert.deepEqual(rows.get(key(old)), recent, 'Accounts stay isolated')
const count = writes.length
await assert.rejects(() => saveReviewedWordState(client, { ...old, last_review_at: null }))
assert.equal(writes.length, count, 'Unstudied states produce no requests')
failMethod = 'PATCH'
await assert.rejects(() => saveReviewedWordState(client, recent))
failMethod = ''
loseInsertResponse = true
const pear = { ...old, word_id: 'pear' }
await assert.rejects(() => saveReviewedWordState(client, pear))
await saveReviewedWordState(client, pear)
assert.deepEqual(rows.get(key(pear)), pear, 'Lost response retries keep the same record')
let checks = 0
await assert.rejects(() => saveReviewedWordState(client, recent, () => { if (++checks === 2) throw new Error('account changed') }))
assert.equal(checks, 2, 'Stop before PATCH after account switch')

const date = '2026-10-08'
const profile = (at, attempts) => ({ days: { [date]: {
  wordProgress: { apple: { attempts, lastAnsweredAt: at, passed: attempts === 4 } },
  wordResults: { apple: { log: { answered_at: at }, state: { last_review_at: at } } },
  wordAnswers: { actual: { wordId: 'apple', selectedIndex: 0, answeredAt: at } }
} }, wordMemory: { apple: { last_review: at } }, wordKnowledge: { apple: { lastAnsweredAt: at, lastStudyDate: date } } })
const remote = profile(old.last_review_at, 1), local = profile(recent.last_review_at, 4)
for (const [cloud, incoming] of [[remote, local], [local, remote]]) {
  const merged = mergeLegacyGrowth(cloud, incoming)
  assert.deepEqual(merged.days[date].wordProgress.apple, local.days[date].wordProgress.apple)
  assert.deepEqual(merged.wordMemory.apple, local.wordMemory.apple)
  assert.deepEqual(merged.wordKnowledge.apple, local.wordKnowledge.apple)
  assert.deepEqual(merged.days[date].wordResults.apple, local.days[date].wordResults.apple)
}
const idle = { days: { [date]: { wordProgress: { apple: { attempts: 0, passed: false }, untouched: { attempts: 0, passed: false } },
  wordAnswers: { placeholder: { wordId: 'untouched', selectedIndex: null } } } } }
const merged = mergeLegacyGrowth(local, idle)
assert.deepEqual(merged.days[date].wordProgress.apple, local.days[date].wordProgress.apple)
assert.equal(merged.days[date].wordProgress.untouched, undefined)
assert.equal(merged.days[date].wordAnswers.placeholder, undefined)
const reset = mergeLegacyGrowth({ days: {}, wordKnowledgeResetAt: { apple: '2026-10-08T03:00:00Z' } }, local)
assert.equal(reset.wordMemory.apple, undefined, 'Old devices cannot restore memory cleared by the teacher')
assert.equal(reset.wordKnowledge.apple, undefined)
console.log('Passed multi-device word sync: delayed insert/update, equal-time replay, account isolation, no unstudied uploads, errors, lost responses and latest legacy learning snapshots.')
process.exit(0)
