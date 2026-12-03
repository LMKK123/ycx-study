import assert from 'node:assert/strict'
import { completedSparkGroup, hasWordSpark, recordWordSpark, wordSparkStats } from '../src/lib/wordSpark.js'
import { applyDailyWordAnswer } from '../src/lib/dailyWordPractice.js'
import { WORD_KNOWLEDGE_VERSION } from '../src/lib/wordKnowledge.js'
import { getStudyDate, toKey } from '../src/utils/date.js'

const ids = Array.from({ length: 22 }, (_, n) => `w${n}`)
const day = { wordPlan: { ids }, wordProgress: {} }
assert.equal(hasWordSpark(day), false, 'Opening a plan is not a check-in')
ids.slice(0, 10).forEach(id => { day.wordProgress[id] = { passed: true } })
assert.equal(hasWordSpark(day), false, 'Ten out of eleven words do not complete a group')
day.wordProgress.w10 = { passed: false }
day.wordResults = { w10: {} }
assert.equal(hasWordSpark(day), false, 'An answer log does not override an unpassed word')
day.wordProgress.w10.passed = true
assert.deepEqual(completedSparkGroup(day), ids.slice(0, 11))
recordWordSpark(day, '2026-10-22T02:00:00Z')
const marker = structuredClone(day.wordSpark)
recordWordSpark(day, '2026-10-22T03:00:00Z')
assert.deepEqual(day.wordSpark, marker, 'The first completion is immutable')
day.wordPlan.ids = ids.slice(11)
assert.equal(hasWordSpark(day), true, 'Editing the plan cannot erase an earned spark')
assert.equal(hasWordSpark({ wordPlan: { ids: ['last'] }, wordProgress: { last: { passed: true } } }), true, 'A final short group is a group')
assert.equal(hasWordSpark({ wordPlan: { ids: [] } }), false, 'An empty plan never earns a spark')

const earned = () => ({ wordSpark: { earnedAt: 'saved' } })
const state = { days: Object.fromEntries(['2026-09-30', '2026-10-01', '2026-10-02', '2026-10-20', '2026-10-21'].map(d => [d, earned()])) }
assert.deepEqual(wordSparkStats(state, '2026-10-22'), { dates: Object.keys(state.days).sort(), current: 2, longest: 3, todayChecked: false })
state.days['2026-10-22'] = earned()
assert.equal(wordSparkStats(state, '2026-10-22').current, 3)
assert.equal(wordSparkStats(state, '2026-10-24').current, 0, 'A missed day breaks the streak')
assert.equal(wordSparkStats(state, '2026-10-21').todayChecked, true)
assert.equal(wordSparkStats(state, '2026-10-21').longest, 3, 'Future dates are excluded')
assert.equal(wordSparkStats({ days: { '2028-02-28': earned(), '2028-02-29': earned(), '2028-03-01': earned() } }, '2028-03-01').current, 3)
assert.equal(wordSparkStats({ days: { '2026-12-31': earned(), '2027-01-01': earned() } }, '2027-01-01').current, 2)
assert.equal(toKey(getStudyDate(new Date(2026, 9, 22, 3, 59))), '2026-10-21')
assert.equal(toKey(getStudyDate(new Date(2026, 9, 22, 4, 0))), '2026-10-22')

const date = '2026-10-22'
const practice = { days: { [date]: { wordPlan: { ids: ids.slice(0, 11) }, wordProgress: Object.fromEntries(ids.slice(0, 10).map(id => [id, { passed: true }])) } } }
let command
for (let n = 0; n < 4; n++) {
  command = { practiceVersion: WORD_KNOWLEDGE_VERSION, date, user: 'spark-test', mode: 'learn', selectedIndex: 0,
    answeredAt: `2026-10-22T02:00:0${n}Z`, question: { id: `q${n}`, wordId: 'w10', sessionId: 's', options: ['对', '错'], correctIndex: 0 } }
  applyDailyWordAnswer(practice, command)
  assert.equal(!!practice.days[date].wordSpark, n === 3, 'Award only when the final word actually passes')
}
const saved = JSON.stringify(practice)
applyDailyWordAnswer(practice, command)
assert.equal(JSON.stringify(practice), saved, 'Cloud/outbox replay is idempotent')
const changed = structuredClone(practice.days[date]); delete changed.wordSpark; changed.wordPlan.ids = ids.slice(11)
recordWordSpark(changed, command.answeredAt, ids.slice(0, 11))
assert.ok(changed.wordSpark, 'A queued answer retains its completed group across plan edits')
console.log('Spark passed: whole-group threshold, immutable award, empty/short groups, historical streaks, missed days, month/year/leap boundaries, 04:00 rollover, answer integration and replay.')
