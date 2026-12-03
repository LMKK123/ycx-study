import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { reconcileExercisePlan, planProgress, selectExerciseRound, orderExerciseItems } from '../src/lib/learningPlan.js'
import { newExerciseIds } from '../src/lib/exerciseProgress.js'
import { exerciseDayProgress } from '../src/lib/exerciseKnowledge.js'
import { toStudyKey, addDays, fromKey, toKey } from '../src/utils/date.js'
import { isExerciseDeferred, pendingExerciseDeferrals } from '../src/lib/exerciseSchedule.js'

const date = toStudyKey()
const question = (id, sourceOrder, createdAt = new Date().toISOString()) => ({
  id, sourceOrder, createdAt, itemType: 'question', stem: id, setOrder: 0
})
const old = question('old', 0, '2020-01-01T12:00:00')
const added = question('added', 2)
const card = { id: 'card', sourceOrder: 1, itemType: 'study_card', targetQuestionId: added.id }
const backlog = Array.from({ length: 9 }, (_, i) => question(`backlog-${i}`, i + 10, '2020-01-01T12:00:00'))
const completed = { ids: [old.id], items: [old] }
const eligible = newExerciseIds([old, added, question('wrong-today', 3), question('review', 4)], [
  { question_id: old.id, attempt_date: '2020-01-01', is_correct: false, mode: 'practice' },
  { question_id: 'wrong-today', attempt_date: date, is_correct: false, mode: 'practice' },
  { question_id: 'review', attempt_date: date, is_correct: true, mode: 'mistakes' }
], date)
assert.deepEqual([...eligible], ['added', 'wrong-today'])
const withoutReview = reconcileExercisePlan(completed, [{ ...old, dailyEligible: false }, added, card], date)
assert.deepEqual(withoutReview.ids, ['added'])
const updated = reconcileExercisePlan(completed, [card, added, ...backlog], date)
assert.deepEqual(updated.ids, ['old', 'added'])
assert.deepEqual(updated.items.map(item => item.id), ['old', 'card', 'added'])
assert.deepEqual(planProgress(updated, ['old']), { total: 2, completed: 1, remaining: 1, complete: false })
assert.deepEqual(reconcileExercisePlan(updated, [card, added, ...backlog], date), updated)
assert.deepEqual(completed.ids, ['old'], 'Do not mutate the saved snapshot')
const archivedPlan = reconcileExercisePlan({ ids: [old.id, added.id], items: [old, card, added] }, [old, { ...added, archived: true, dailyEligible: false }, card], date, {}, [added.id])
assert.deepEqual(archivedPlan.ids, [old.id], 'Archiving overrides saved snapshots and carried deferrals')
assert.deepEqual(archivedPlan.items.map(item => item.id), [old.id], 'Attached cards pause with the archived question')
assert.equal(reconcileExercisePlan(null, backlog, date).ids.length, 5, 'Existing backlog stays bounded')
const manyNew = Array.from({ length: 12 }, (_, i) => question(`new-${i}`, i + 10))
const expanded = reconcileExercisePlan(completed, manyNew, date)
assert.equal(expanded.ids.length, 13, 'A new import remains accessible across rounds')
assert.equal(selectExerciseRound(expanded.items.filter(item => item.id !== old.id)).length, 5)
assert.equal(selectExerciseRound(manyNew.map(item => ({ ...item, stem: 'x'.repeat(200) }))).length, 2)
assert.equal(reconcileExercisePlan(completed, [question('early', 1, '2026-09-19T03:59:00')], '2026-09-18').ids.length, 2)
assert.equal(reconcileExercisePlan(completed, [question('next', 1, '2026-09-19T04:00:00')], '2026-09-18').ids.length, 1)
const midnightImport = question('midnight-import', 20, '2026-09-19T00:01:00')
assert.deepEqual(reconcileExercisePlan(completed, [...backlog, midnightImport], '2026-09-19').ids,
  ['old', midnightImport.id], 'Midnight imports remain available after the 04:00 rollover, even with an existing plan and backlog')
assert.equal(reconcileExercisePlan(null, [...backlog, midnightImport], '2026-09-19').ids.includes(midnightImport.id), true,
  'A midnight import beyond the initial five questions must still enter a new plan')
assert.deepEqual(reconcileExercisePlan(completed, [midnightImport], '2026-09-20').ids, ['old'],
  'The calendar-day exception must not add yesterday’s import to tomorrow’s existing plan')
assert.deepEqual(reconcileExercisePlan(completed, [{ ...midnightImport, dailyEligible: false }], '2026-09-19').ids, ['old'],
  'An import already answered in the previous study day keeps the existing new-question eligibility rules')

// Exercise the real daily store with isolated data sources; no live learner data.
let state = { days: { [date]: { exercisePlan: structuredClone(completed), rewards: { exercises: { earnedAt: 'already-earned' } } } } }
let queue = [card, added, ...backlog]
let attempts = [{ question_id: old.id, is_correct: true, mode: 'practice' }]
let writes = 0
let queueReads = 0
let queueFailure = false
let concurrentPlan = null
const bindings = {
  reconcileExercisePlan, planProgress, toStudyKey, orderExerciseItems, exerciseDayProgress,
  isExerciseDeferred, pendingExerciseDeferrals, addDays, fromKey, toKey,
  loadExerciseAttempts: async () => attempts,
  requireCurrentUser: () => 'isolated-test-user',
  getGrowth: async () => structuredClone(state),
  getExerciseQueue: async () => { queueReads++; if (queueFailure) throw new Error('offline'); return queue },
  updateGrowth: async mutate => {
    writes++
    if (concurrentPlan) { state.days[date].exercisePlan = concurrentPlan; concurrentPlan = null }
    return { result: mutate(state) }
  },
  getDailyWords: async () => ({ progress: {} }),
  getCoursePlan: async () => ({ progress: {} }),
  getDailyReviewPlan: async () => [],
  database: { from: table => {
    assert.equal(table, 'exercise_attempts')
    let mode
    const query = { select: () => query, eq: (key, value) => { if (key === 'mode') mode = value; return query }, then: resolve => Promise.resolve({ data: attempts.filter(a => !mode || a.mode === mode), error: null }).then(resolve) }
    return query
  } }
}
globalThis.__dailyExerciseTest = bindings
const source = await readFile(new URL('../src/store/dailyLearning.js', import.meta.url), 'utf8')
const storeSource = source.slice(source.indexOf('export async function getDailyExercises'))
const store = await import(`data:text/javascript;base64,${Buffer.from(`const { ${Object.keys(bindings).join(', ')} } = globalThis.__dailyExerciseTest;\n${storeSource}`).toString('base64')}`)

const daily = await store.getDailyExercises(date)
assert.equal(daily.progress.complete, false)
assert.equal(daily.progress.remaining, 1)
assert.deepEqual(daily.plan.ids, ['old', 'added'])
assert.equal(state.days[date].rewards.exercises.earnedAt, 'already-earned')
assert.equal(writes, 1)
assert.deepEqual((await store.getLearningStatus(date)).exercises.progress, daily.progress, 'Homepage and practice use the same plan')
assert.equal(writes, 1, 'Refreshing unchanged content should not rewrite growth')
await store.moveDailyExercise(date, added.id, -1)
assert.deepEqual(state.days[date].exercisePlan.ids, ['added', 'old'])
assert.deepEqual((await store.getDailyExercises(date)).plan.items.map(item => item.id), ['card', 'added', 'old'])
await store.moveDailyExercise(date, added.id, 1)
const writesAfterMoves = writes
attempts.push({ question_id: added.id, is_correct: true, mode: 'practice' })
queue = backlog
assert.equal((await store.getDailyExercises(date)).progress.complete, true)
assert.equal(writes, writesAfterMoves, 'Completing new work must not assign old backlog')

const second = question('second', 4)
const otherDevice = question('other-device', 3)
concurrentPlan = reconcileExercisePlan(state.days[date].exercisePlan, [otherDevice], date)
queue = [second, ...backlog]
const concurrent = await store.getDailyExercises(date)
assert.deepEqual(concurrent.plan.ids, ['old', 'added', 'other-device', 'second'])

state.days['2020-01-01'] = { exercisePlan: structuredClone(completed) }
const reads = queueReads
await store.getDailyExercises('2020-01-01')
assert.equal(queueReads, reads, 'Historical plans must not be expanded')
queueFailure = true
const failed = await store.getLearningStatus(date)
assert.equal(failed.exercises.error, 'offline', 'Failed refresh must not report stale completion')

state = { days: {} }; queueFailure = false; queue = []; attempts = []
assert.equal((await store.getDailyExercises(date)).required, false)
queue = [added]
assert.equal((await store.getDailyExercises(date)).progress.remaining, 1, 'An empty day picks up its first imported question')
// Scheduling changes preserve answers and move pre-learning cards with the question.
const tomorrow = toKey(addDays(fromKey(date), 1))
const afterTomorrow = toKey(addDays(fromKey(date), 2))
queue = [card, added, second]
state = { days: {} }; attempts = []
await store.getDailyExercises(date)
const adminSnapshot = await store.getExerciseDayAdmin(date)
const readsBeforePostpone = queueReads
await store.postponeDailyExercise(date, added.id, { question: adminSnapshot.questions.find(item => item.id === added.id) })
assert.equal(queueReads, readsBeforePostpone, 'An already loaded admin question should save without reloading the entire day')
let postponed = await store.getDailyExercises(date)
assert.deepEqual(postponed.plan.ids, [second.id])
assert.equal(postponed.plan.items.some(item => item.id === card.id), false)
assert.equal(postponed.deferred[0].toDate, tomorrow)
await store.postponeDailyExercise(date, second.id)
postponed = await store.getDailyExercises(date)
assert.deepEqual(postponed.plan.ids, [], 'An entirely deferred day must not refill itself')
assert.equal(postponed.progress.completed, 0, 'Postponing is not completing')
assert.equal((await store.getExerciseDayAdmin(date)).questions.length, 2, 'Deferred rows remain available to undo')
await store.undoExercisePostponement(date, added.id)
assert.deepEqual((await store.getDailyExercises(date)).plan.items.map(item => item.id), [card.id, added.id])
assert.deepEqual(attempts, [], 'Scheduling never creates answer records')
await store.undoExercisePostponement(date, second.id)
assert.deepEqual((await store.getDailyExercises(date)).plan.ids, [added.id, second.id], 'Undoing several postponements restores relative order')
await assert.rejects(store.postponeDailyExercise('2020-01-01', added.id), /今天/)
await assert.rejects(store.undoExercisePostponement('2020-01-01', added.id), /今天/)
attempts = [{ question_id: added.id, attempt_date: date, is_correct: true }]
await assert.rejects(store.postponeDailyExercise(date, added.id), /已完成/)

const deferrals = { [added.id]: { fromDate: date, toDate: tomorrow, kind: 'new' } }
assert(isExerciseDeferred(deferrals[added.id], date))
assert.equal(isExerciseDeferred(deferrals[added.id], tomorrow), false)
const forced = [{ ...added, dailyEligible: false }, card, ...backlog]
const due = pendingExerciseDeferrals(deferrals, tomorrow, [], forced).map(entry => entry.questionId)
const nextPlan = reconcileExercisePlan(null, forced, tomorrow, deferrals, due)
assert(nextPlan.ids.includes(added.id), 'A partially attempted deferred new question is forced into tomorrow')
assert(nextPlan.items.some(item => item.id === card.id), 'Cards follow the deferred question tomorrow')
const tomorrowPass = [{ question_id: added.id, attempt_date: tomorrow, is_correct: true }]
assert.equal(pendingExerciseDeferrals(deferrals, tomorrow, tomorrowPass, forced).length, 0)
assert.equal(pendingExerciseDeferrals(deferrals, tomorrow, tomorrowPass, forced, true).length, 1, 'Completed carried work remains in today’s record')
assert.equal(pendingExerciseDeferrals(deferrals, afterTomorrow, tomorrowPass, forced, true).length, 0, 'Passing carried work stops it from being reassigned')
assert.equal(pendingExerciseDeferrals(deferrals, afterTomorrow, [], forced).length, 1, 'Missed deferred work remains due')

delete globalThis.__dailyExerciseTest
console.log('Daily exercises passed: existing scheduling, concurrency, postponement/undo, empty deferred days, tomorrow carry, cards, completion retention and overdue work.')
