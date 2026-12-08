import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { runInNewContext } from 'node:vm'
import { transformWithEsbuild } from 'vite'
import { selectDueWords } from '../src/lib/wordScheduling.js'
import * as learningPlan from '../src/lib/learningPlan.js'
import { wordFamiliarity } from '../src/lib/wordInsights.js'
import * as dailyWordPractice from '../src/lib/dailyWordPractice.js'

const day = '2026-09-30'
const now = new Date(`${day}T12:00:00+08:00`).getTime()
const words = ['strong', 'weak', 'future', 'new', 'tie', 'legacy'].map((id, sourceOrder) => ({ id, sourceOrder }))
const state = (word_id, halflife_days, lastDay, due) => ({
  word_id, halflife_days, status: 'review', review_count: 3,
  last_review_at: `${lastDay}T12:00:00+08:00`, next_review_date: due
})
const states = [
  state('strong', 30, '2026-08-01', '2026-08-10'),
  state('weak', 1, '2026-09-29', day),
  state('tie', 1, '2026-09-28', '2026-09-29'),
  state('future', .5, day, '2026-10-01'),
  state('legacy', 50, '2026-09-01', '2026-11-01')
]
const queue = selectDueWords(words, states, day, now)
assert.deepEqual(queue.map(word => word.id), ['tie', 'weak', 'strong'], 'Future reviews stay out even when the previous answer was more than 21 days ago')
assert(wordFamiliarity(states[1]) < wordFamiliarity(states[0]))
assert.equal(words[0].id, 'strong', 'Selection must not mutate the source order')
const longWord = [{ id: 'long' }]
const longState = [{ ...state('long', 5000, '2026-09-01', '2030-01-01') }]
assert.deepEqual(selectDueWords(longWord, longState, '2029-05-26'), [], 'A review is not pulled forward before the 999-day ceiling')
assert.deepEqual(selectDueWords(longWord, longState, '2029-05-27').map(word => word.id), ['long'], 'The 999-day ceiling still applies')
const fresh = Array.from({ length: 80 }, (_, n) => ({ id: `new-${n}` }))
const reviews = Array.from({ length: 70 }, (_, n) => ({ id: `review-${n}` }))
assert.deepEqual(learningPlan.makeWordPlan(fresh, queue, 2).ids, ['tie', 'weak'])
assert.deepEqual(learningPlan.makeWordPlan(fresh, reviews).ids, reviews.slice(0, 55).map(word => word.id))
assert.equal(learningPlan.makeWordPlan(fresh, reviews.slice(0, 54)).newIds.length, 1)
assert.equal(learningPlan.makeWordPlan(fresh, []).ids.length, 55)
assert.equal(learningPlan.makeWordPlan(fresh, reviews.slice(0, 21)).newIds.length, 34, 'New words fill the gap left by 21 reviews')
assert.equal(learningPlan.makeWordPlan(fresh.slice(0, 5), reviews.slice(0, 21)).ids.length, 26, 'An exhausted library stays below the target')
assert.deepEqual(learningPlan.makeWordPlan(fresh, queue).ids.slice(0, queue.length), queue.map(word => word.id))
assert.deepEqual(learningPlan.makeWordPlan([queue[0], fresh[0], fresh[0]], [queue[0], queue[0]]).ids, ['tie', 'new-0'])

// Exercise the real daily-store path using in-memory persistence and queues.
const source = await readFile(new URL('../src/store/dailyLearning.js', import.meta.url), 'utf8')
const { code } = await transformWithEsbuild(source, 'dailyLearning.js', { format: 'cjs', sourcemap: false })
let saved, candidates, writes, createdGroup
let studyDay = day
const module = { exports: {} }
const mocks = {
  '../lib/cloudbase': {}, '../lib/auth': { requireCurrentUser: () => 'priority-test' }, '../store/unused': {},
  './wordLoading': { assertWordUser: () => {}, createDailyWordGroup: async (date, index, ids, questions) => {
    createdGroup = { date, index, ids, questions }
    return { id: 'new-group', questions }
  } },
  '../lib/learningPlan': learningPlan,
  '../lib/dailyWordPractice': dailyWordPractice,
  './wordAnswerOutbox': { wordGrowth: async () => saved, localWordGrowth: () => null, cachedWordDay: () => null, cacheWordDay: async () => {}, kickWordSync: () => {} },
  './growth': {
    getGrowth: async () => saved,
    updateGrowth: async fn => { writes++; return { result: fn(saved) } }
  },
  '../utils/date': { toStudyKey: () => studyDay },
  './words': { getWordPlanCandidates: async () => candidates },
  './exercises': {}, '../lib/exerciseKnowledge': {}, '../lib/exerciseSchedule': {}, './courseWords': {},
  './twoPassWords': { hydrateTwoPassSession: session => session },
  '../lib/twoPassWords': { buildRecognitionChoice: () => ({ options: ['a', 'b', 'c', 'd'], correctIndex: 0 }) },
  '../lib/sketchPlanStrategy': { normalizeWordStudyMode: mode => mode, WORD_STUDY_MODES: { LEGACY: 'LEGACY' } }
}
runInNewContext(code, { module, exports: module.exports, crypto: globalThis.crypto, require: name => {
  assert(Object.hasOwn(mocks, name), `Unexpected import: ${name}`)
  return mocks[name]
} })
const { getDailyWords } = module.exports
const reset = plan => {
  writes = 0
  saved = { days: { [day]: { wordPlan: plan } } }
  candidates = { words: [...fresh, ...reviews], newQueue: fresh, reviewQueue: reviews, logs: [] }
}
const ids = plan => Array.from(plan.ids)
reset({ ids: ['new-0', 'review-69'], newIds: ['new-0'], groups: [] })
let result = await getDailyWords(day)
assert.deepEqual(ids(result.plan), reviews.slice(0, 55).map(word => word.id))
assert.equal(result.plan.policy, learningPlan.WORD_PLAN_POLICY)
assert.equal(writes, 1)
await getDailyWords(day)
assert.equal(writes, 1, 'A generated plan stays fixed on refresh')

reset({ ids: ['new-0', 'review-69'], newIds: ['new-0'], groups: ['started'] })
assert.deepEqual(ids((await getDailyWords(day)).plan), ['new-0', 'review-69'])
assert.equal(writes, 0, 'An active group must not move')

reset({ ids: ['new-0', 'review-69'], newIds: ['new-0'], groups: [] })
candidates.logs = [{ word_id: 'new-0', mode: 'learn' }]
assert.deepEqual(ids((await getDailyWords(day)).plan), ['new-0', 'review-69'])
assert.equal(writes, 0, 'Completed words must keep their plan')

reset({ ids: ['new-0'], newIds: ['new-0'], groups: [], light: true })
result = await getDailyWords(day)
assert.equal(result.plan.light, true)
assert.deepEqual(ids(result.plan), reviews.slice(0, 11).map(word => word.id))

reset(undefined)
candidates.logs = [{ word_id: 'new-0', mode: 'learn' }]
result = await getDailyWords(day)
assert.equal(result.plan.ids.length, 55)
assert.equal(result.plan.ids[0], 'new-0')
assert.equal(result.progress.completed, 1)

reset(undefined)
saved.days['2026-09-29'] = { wordPlan: { ids: ['new-0'], newIds: ['new-0'], groups: [] } }
assert.deepEqual(ids((await getDailyWords('2026-09-29')).plan), ['new-0'])
assert.equal(writes, 0, 'Historical plans are read-only')

// Imported words must reopen a completed two-word day without replaying its
// finished session or granting another full new-word allowance on refresh.
reset({ ids: ['review-0', 'review-1'], newIds: [], groups: ['finished-short-group'], policy: learningPlan.WORD_PLAN_POLICY })
candidates.logs = ['review-0', 'review-1'].map(word_id => ({ word_id, mode: 'review' }))
saved.days[day].wordProgress = { 'review-0': { passed: true }, 'review-1': { passed: true } }
result = await getDailyWords(day)
assert.equal(result.progress.completed, 2)
assert.equal(result.progress.total, 55)
assert.equal(result.progress.complete, false)
assert.equal(result.newCount, 0)
assert.deepEqual(ids(result.plan).slice(0, 2), ['review-0', 'review-1'])
assert.equal(result.plan.groups.length, 0, 'A short completed session must not hide the added questions')
assert.equal(Object.keys(saved.days[day].wordProgress).length, 2)
await getDailyWords(day)
assert.equal(writes, 1, 'Repeated refresh does not append again')
await module.exports.startWordGroup(day, 0)
assert.equal(createdGroup.ids.length, 11)
assert.equal(createdGroup.questions.length, 9, 'The expanded first group creates one recognition question for each of nine added words')
assert(!createdGroup.questions.some(q => ['review-0', 'review-1'].includes(q.word_id)), 'Finished words are not asked again')
candidates.logs.push(...reviews.slice(2, 55).map(word => ({ word_id: word.id, mode: 'review' })))
result = await getDailyWords(day)
assert.equal(result.progress.complete, true)
assert.equal(result.progress.total, 55, 'Finishing the new words does not create another allowance')
assert.equal(writes, 1)

const completedPlan = { ids: ['new-0', 'new-1'], newIds: ['new-0', 'new-1'], groups: ['finished'], policy: learningPlan.WORD_PLAN_POLICY }
const topped = learningPlan.supplementCompletedWordPlan(completedPlan, fresh, completedPlan.ids)
assert.equal(topped.ids.length, 55, 'Previously completed new words count toward the daily cap')
assert.equal(learningPlan.supplementCompletedWordPlan({ ...completedPlan, light: true }, fresh, completedPlan.ids).ids.length, 2)
assert.equal(learningPlan.supplementCompletedWordPlan(completedPlan, fresh, ['new-0']), completedPlan, 'An unfinished group stays fixed')
const fullGroup = { ids: reviews.slice(0, 11).map(w => w.id), newIds: [], groups: ['finished-full'], policy: learningPlan.WORD_PLAN_POLICY }
assert.deepEqual(learningPlan.supplementCompletedWordPlan(fullGroup, fresh, fullGroup.ids).groups, ['finished-full'])
assert.equal(learningPlan.supplementCompletedWordPlan(completedPlan, [], completedPlan.ids), completedPlan)

// Configured groups define the total; review inventory consumes it first.
const settings = { newGroups: 2, reviewGroups: 2 }
for (const [reviewCount, expectedNew] of [[0, 44], [10, 34], [43, 1], [44, 0], [70, 0]]) {
  reset(undefined)
  candidates.reviewQueue = reviews.slice(0, reviewCount)
  await module.exports.saveWordPlanSettings(settings)
  result = await getDailyWords(day)
  assert.equal(result.plan.target, 44)
  assert.equal(result.plan.ids.length, 44)
  assert.equal(result.newCount, expectedNew)
  assert.deepEqual(ids(result.plan).slice(0, Math.min(reviewCount, 44)), reviews.slice(0, Math.min(reviewCount, 44)).map(w => w.id))
  const savedWrites = writes
  await getDailyWords(day)
  assert.equal(writes, savedWrites, 'Refresh does not allocate another allowance')
  const snapshot = JSON.stringify(saved.days[day])
  await getDailyWords('2026-10-01')
  assert.equal(JSON.stringify(saved.days[day]), snapshot, 'A next-day read cannot rewrite today')
}
reset(undefined)
await module.exports.saveWordPlanSettings({ newGroups: 0, reviewGroups: 0 })
assert.equal((await getDailyWords(day)).plan.ids.length, 0)
for (const invalid of [1.5, '', ' ', -1, Infinity, null]) {
  await assert.rejects(module.exports.saveWordPlanSettings({ newGroups: invalid, reviewGroups: 2 }))
}
await assert.rejects(module.exports.saveWordPlanSettings({ newGroups: Number.MAX_SAFE_INTEGER, reviewGroups: 0 }))
reset(undefined)
const expandedSettings = await module.exports.saveWordPlanSettings({ newGroups: '7', reviewGroups: '6' })
assert.equal(expandedSettings.newGroups, 7)
assert.equal(expandedSettings.reviewGroups, 6)
result = await getDailyWords(day)
assert.equal(result.plan.target, 143)
assert.equal(result.plan.ids.length, 143)
assert.equal(result.newCount, 73)
let grouped = learningPlan.makeGroupedWordPlan(fresh.slice(0, 2), reviews.slice(0, 2), settings)
assert.equal(grouped.ids.length, 4)
const supplemented = learningPlan.supplementCompletedWordPlan(grouped, fresh, grouped.ids)
assert.equal(supplemented.ids.length, 44, 'Later imports fill only the configured target')
assert.equal(supplemented.newIds.length, 42)
assert.equal(learningPlan.supplementCompletedWordPlan(supplemented, fresh, supplemented.ids), supplemented)
const emptyGrouped = learningPlan.makeGroupedWordPlan([], [], settings)
assert.equal(learningPlan.supplementCompletedWordPlan(emptyGrouped, fresh, []).ids.length, 44)
assert.equal(learningPlan.makeGroupedWordPlan(fresh, reviews, settings, undefined, true).ids.length, 11)
for (let newGroups = 0; newGroups <= 5; newGroups++) {
  for (let reviewGroups = 0; reviewGroups <= 5; reviewGroups++) {
    for (const newCount of [0, 2, 21, 44, 70]) {
      for (const reviewCount of [0, 2, 21, 44, 70]) {
        const target = (newGroups + reviewGroups) * 11
        const plan = learningPlan.makeGroupedWordPlan(fresh.slice(0, newCount), reviews.slice(0, reviewCount), { newGroups, reviewGroups })
        assert.equal(plan.ids.length, Math.min(target, newCount + reviewCount))
        assert.equal(plan.newIds.length, Math.min(newCount, Math.max(0, target - reviewCount)))
        assert.equal(new Set(plan.ids).size, plan.ids.length)
      }
    }
  }
}
const duplicateMix = learningPlan.makeGroupedWordPlan([reviews[0], fresh[0], fresh[0]], [reviews[0], reviews[0]], settings)
assert.deepEqual(duplicateMix.ids, ['review-0', 'new-0'])
const dueSupplement = learningPlan.supplementCompletedWordPlan(grouped, [], grouped.ids, reviews)
assert.equal(dueSupplement.ids.length, 44)
assert.equal(dueSupplement.newIds.length, 2)
assert.equal(dueSupplement.groups.length, 0)

reset({ ids: ['new-0', 'review-0'], newIds: ['new-0'], groups: ['old-short'], policy: 'separate-word-groups-v1', settingsKey: '2:3' })
saved.wordPlanSettings = { ...learningPlan.DEFAULT_WORD_PLAN_SETTINGS }
saved.days[day].wordProgress = { 'new-0': { passed: true, attempts: 1 } }
result = await getDailyWords(day)
assert.equal(result.plan.ids.length, 55, 'Old configured plans migrate even after starting')
assert.deepEqual(ids(result.plan).slice(0, 2), ['new-0', 'review-0'])
assert.equal(result.plan.groups[0], null, 'A changed short group gets a new session')
assert.equal(result.progress.completed, 1)
assert.equal(result.plan.policy, learningPlan.GROUPED_WORD_PLAN_POLICY)
const migratedWrites = writes
await getDailyWords(day)
assert.equal(writes, migratedWrites, 'The migrated plan stays stable on refresh')

reset({ ids: reviews.slice(0, 11).map(w => w.id), newIds: [], groups: [], light: true, policy: 'separate-word-groups-v1', settingsKey: '2:3' })
saved.wordPlanSettings = { ...learningPlan.DEFAULT_WORD_PLAN_SETTINGS }
result = await getDailyWords(day)
assert.equal(result.plan.ids.length, 11, 'Migration preserves the explicit light-day choice')
assert.equal(result.plan.light, true)

const protectedIds = [...reviews.slice(0, 55), ...fresh.slice(0, 11)].map(w => w.id)
const protectedPlan = { ids: protectedIds, newIds: fresh.slice(0, 11).map(w => w.id), groups: Array.from({ length: 6 }, (_, n) => `started-${n}`) }
const preserved = learningPlan.reconcileGroupedWordPlan(protectedPlan, fresh, reviews, settings)
assert.deepEqual(preserved.ids, protectedIds, 'Previously started words above 55 remain available without adding more')
console.log('Grouped quantities passed: review-first configured total, save validation, zero and above-five groups, shortage/import caps, active-plan preservation and light days.')
console.log('Word priority passed: familiarity order, due-date filtering, reviews plus new words fill 55, deduplication, daily migration, active/history preservation and light days.')

// Tomorrow independently receives its own budget; today's saved plan is frozen.
reset(undefined)
saved.wordPlanSettings = { newGroups: 2, reviewGroups: 2 }
await getDailyWords(day)
const yesterdaySnapshot = JSON.stringify(saved.days[day])
studyDay = '2026-10-01'
candidates.reviewQueue = reviews.slice(0, 10)
const tomorrow = await getDailyWords(studyDay)
assert.equal(tomorrow.plan.ids.length, 44)
assert.equal(tomorrow.newCount, 34)
assert.equal(JSON.stringify(saved.days[day]), yesterdaySnapshot)
assert.equal(learningPlan.makeGroupedWordPlan(fresh, reviews, { newGroups: 0, reviewGroups: 0 }, undefined, true).ids.length, 0)
console.log('Next study day passed: independent 44-word total, 10 reviews plus 34 new, yesterday unchanged.')

const largeFresh = Array.from({ length: 120 }, (_, n) => ({ id: `large-new-${n}` }))
const largeReviews = Array.from({ length: 120 }, (_, n) => ({ id: `large-review-${n}` }))
const empty110 = learningPlan.makeGroupedWordPlan([], [], { newGroups: 5, reviewGroups: 5 })
const imported110 = learningPlan.supplementCompletedWordPlan(empty110, largeFresh, [])
assert.equal(imported110.ids.length, 110, 'Empty configured plans fill to 110 in one import')
assert.equal(imported110.newIds.length, 110)
const completedTwo110 = learningPlan.makeGroupedWordPlan(largeFresh.slice(0, 2), [], { newGroups: 5, reviewGroups: 5 })
const topped110 = learningPlan.supplementCompletedWordPlan(completedTwo110, largeFresh, completedTwo110.ids, largeReviews.slice(0, 70))
assert.equal(topped110.ids.length, 110, 'Completed two-word plans top up all 108 remaining places')
assert.equal(topped110.newIds.length, 40, 'Two completed new words plus 38 fresh and 70 due reviews fill 110')
assert.deepEqual(topped110.ids.slice(0, 2), completedTwo110.ids)
assert.equal(new Set(topped110.ids).size, 110)
const reviewOnly110 = learningPlan.supplementCompletedWordPlan(empty110, largeFresh, [], largeReviews)
assert.equal(reviewOnly110.ids.length, 110)
assert.equal(reviewOnly110.newIds.length, 0)
assert.equal(learningPlan.makeWordPlan(largeFresh, [], 110).ids.length, 55, 'Legacy makeWordPlan retains its existing ceiling')
console.log('110-word supplementation passed: empty imports, completed two-word plan, review overflow and legacy ceiling.')
