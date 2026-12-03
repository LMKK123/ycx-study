import assert from 'node:assert/strict'
import { accuracyTone, buildWordActivity, buildWordInsights, compareWordDays } from '../src/lib/wordInsights.js'
import { replayWordMemory } from '../src/lib/wordMemory.js'

const reviewed = (day, halfLife, count) => ({
  last_review_at: `${day}T12:00:00+08:00`, halflife_days: halfLife, review_count: count
})
const words = [{ id: 'a', spelling: 'apple', chinese: '苹果' }, { id: 'b', spelling: 'book', chinese: '书' }]
const old = reviewed('2026-09-27', 1, 1)
const middle = reviewed('2026-09-28', 4, 2)
const current = reviewed('2026-09-29', 10, 3)
const states = [{ word_id: 'a', ...current }, { word_id: 'b', ...old }]
const logs = [
  { id: '3', word_id: 'a', review_date: '2026-09-29', answered_at: current.last_review_at, state_before: middle, state_after: current, is_correct: true },
  { id: '1', word_id: 'a', review_date: '2026-09-27', answered_at: old.last_review_at, state_before: null, state_after: old, is_correct: true },
  { id: '2', word_id: 'a', review_date: '2026-09-28', answered_at: middle.last_review_at, state_before: old, state_after: middle, is_correct: true }
]

const options = { now: '2026-09-29T12:00:01+08:00' }
const historical = compareWordDays(words, states, logs, '2026-09-28', '2026-09-29',options)
const twoDays = replayWordMemory(logs.filter(log => log.review_date <= '2026-09-28'))
assert.equal(historical.find(entry => entry.word.id === 'a').memory.stabilityDays, twoDays.card.stability)
assert.equal(historical.find(entry => entry.word.id === 'a').memory.label, '复习中')
assert.equal(historical.find(entry => entry.word.id === 'a').yesterday.label, '学习中')
assert.equal(historical.find(entry => entry.word.id === 'b').memory.recall, null,'Incomplete legacy snapshots do not invent a recall probability')
const today = buildWordInsights(words, states, logs, '2026-09-29',options)
assert.equal(today.firstDate, '2026-09-27')
assert.equal(today.entries.find(entry => entry.word.id === 'a').yesterday.stabilityDays, twoDays.card.stability)
assert.equal(today.trend.at(-1).count, 1)
assert.equal(today.learnedCount, 2, 'Count each studied word once, including older stored states')
assert.equal(today.yesterdayAccuracy, 100)
assert.equal(today.todayAccuracy, 100)
assert.equal(today.todayAttempts, 1)
const mixedToday = buildWordInsights(words, states, [...logs, { ...logs[0], id: 'wrong-today', is_correct: false }], '2026-09-29', options)
assert.equal(mixedToday.todayAccuracy, 50, 'Today uses only today’s answers, including repeated attempts')
assert.equal(mixedToday.todayAttempts, 2)
assert.equal(mixedToday.yesterdayAccuracy, 100)
const noToday = buildWordInsights(words, states, logs.filter(log => log.review_date !== '2026-09-29'), '2026-09-29', options)
assert.equal(noToday.todayAccuracy, null, 'Yesterday’s answers must not populate today’s accuracy')
assert.equal(noToday.todayAttempts, 0)
assert.equal(buildWordInsights([], [], [], '2026-09-29').yesterdayAccuracy, null, 'Missing answers are not 0% accuracy')
for (const [rate, tone] of [[null, 'empty'], [0, 'red'], [49, 'red'], [50, 'blue'], [80, 'blue'], [81, 'green'], [100, 'green']]) {
  assert.equal(accuracyTone(rate), tone, `Accuracy color for ${rate}`)
}
const activity = buildWordActivity([], [
  { word_id: 'a', review_date: '2026-10-01', state_after: { bkt: { passed: true } } },
  { word_id: 'a', review_date: '2026-10-01', state_after: { bkt: { passed: true } } },
  { word_id: 'b', review_date: '2026-10-01', state_after: { bkt: { passed: true } } },
  { word_id: 'b', review_date: '2026-10-02' },
  { word_id: 'future', review_date: '2026-10-30' },
  { word_id: 'old', review_date: '2026-09-30' }
], '2026-10-06', {
  '2026-10-01': { wordPlan: { ids: ['a', 'b'] }, wordProgress: { a: { passed: true, attempts: 4 }, b: { passed: true, attempts: 5 } } },
  '2026-10-02': { wordPlan: { ids: ['a', 'b'] }, wordProgress: { a: { passed: true, attempts: 1 }, b: { passed: false, attempts: 2 } }, wordResults: { b: {} } },
  '2026-10-03': { wordPlan: { ids: [] } },
  '2026-10-04': { wordProgress: { local: { passed: false, attempts: 1 }, untouched: { passed: false, attempts: 0 } } },
  '2026-10-30': { wordPlan: { ids: ['future'] }, wordProgress: { future: { passed: true, attempts: 1 } } }
})
assert.equal(activity.learnedCount, 4, 'Repeated reviews deduplicate; local unsynced answers count; future and untouched words do not')
assert.equal(activity.month.length, 31)
assert.equal(activity.month[0].level, 4, 'A completed real daily plan is dark blue')
assert.equal(activity.month[1].completed, 1, 'An unfinished modern progress record overrides a legacy result')
assert.equal(activity.month[1].level, 2)
assert.equal(activity.month[2].level, 0, 'An empty plan never counts as complete')
assert.equal(activity.month[3].level, 1, 'Activity without a saved plan does not imply full completion')
assert.equal(activity.month[29].future, true)
assert.equal(activity.month[29].level, 0)
assert.equal(buildWordActivity([], [], '2028-02-29').month.length, 29)
assert.equal(buildWordActivity([], [], '2026-02-01').month.length, 28)
assert.ok(today.entries.find(entry => entry.word.id === 'a').memory.recall > .99)
const unchangedHistory = compareWordDays(words, states, [...logs,{...logs[0],id:'future',answered_at:'2026-10-10T12:00:00+08:00',review_date:'2026-10-10',is_correct:false}], '2026-09-28','2026-09-29',options)
assert.deepEqual(unchangedHistory,historical,'Future answers cannot leak into historical metrics')
const decayed=compareWordDays(words,states,logs,'2026-09-30','2026-09-30',{now:'2026-09-30T12:00:01+08:00'})
assert.equal(decayed.find(entry=>entry.word.id==='a').change,0,'Stability is unchanged without another observation')
assert.ok(decayed.find(entry=>entry.word.id==='a').memory.recall < today.entries.find(entry=>entry.word.id==='a').memory.recall,'Recall changes with elapsed time')
console.log('单词历史记忆指标测试通过：阶段、原生稳定性、真实回忆概率、历史隔离与缺失记录。')
