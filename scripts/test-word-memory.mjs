import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { Rating, State } from 'ts-fsrs'
import { scheduleWordMemory, nativeWordCard, replayWordMemory, wordMemoryMetrics, wordScheduler, WORD_FSRS_VERSION, WORD_FSRS_PARAMETERS } from '../src/lib/wordMemory.js'
import { WORD_MAX_INTERVAL_DAYS } from '../src/lib/wordMemoryPolicy.js'
import { applyDailyWordAnswer } from '../src/lib/dailyWordPractice.js'
import { WORD_KNOWLEDGE_VERSION } from '../src/lib/wordKnowledge.js'
import { mergeLegacyGrowth } from '../src/lib/growthMigration.js'

const identity = { learner_id: 'student-a', word_id: 'word-a' }
assert.equal(WORD_MAX_INTERVAL_DAYS, 999)
assert.equal(WORD_FSRS_PARAMETERS.maximum_interval, WORD_MAX_INTERVAL_DAYS)
const mature = {
  state: State.Review, stability: 10000, difficulty: 3, reps: 20, lapses: 0,
  due: '2026-10-20T02:00:00Z', last_review: '2026-09-20T02:00:00Z',
  scheduled_days: 30, elapsed_days: 30, learning_steps: 0, memory_version: WORD_FSRS_VERSION
}
const matureState = { ...identity, first_learned_at: '2025-01-01T02:00:00Z', last_review_at: mature.last_review, review_count: 20 }
const extended = scheduleWordMemory(mature, matureState, true, 0, mature.due)
assert.equal(extended.card.scheduled_days, 999, 'Well-established words can reach the upper limit instead of being forced back in 21 days')
const nativeExtended = wordScheduler.next(nativeWordCard(mature), new Date(mature.due), Rating.Good)
assert.deepEqual(nativeWordCard(extended.card), { ...nativeExtended.card, scheduled_days: 999, due: new Date(Date.parse(mature.due) + 999 * 86400000) }, 'Keep native FSRS memory estimates and enforce only the configured ceiling')
assert.deepEqual(extended.observation.fsrs_log, JSON.parse(JSON.stringify(nativeExtended.log)))
assert.equal(extended.state.next_review_date, extended.card.due.slice(0, 10))
assert.equal(scheduleWordMemory(mature, matureState, false, 1, mature.due).state.next_review_date, '2026-10-21', 'Forgetting a mature word still brings it back tomorrow')
const cap21Recorded = { ...extended.card, scheduled_days: 21, due: '2026-11-10T02:00:00.000Z' }
const cap21Log = { id: 'recorded-cap-21', question_id: 'recorded-cap-21', learner_id: identity.learner_id, word_id: identity.word_id,
  answered_at: extended.card.last_answer_at, is_correct: true, state_after: { ...extended.state, fsrs: cap21Recorded, memory_observation: extended.observation } }
assert.deepEqual(replayWordMemory([cap21Log]).card, cap21Recorded, 'Changing the ceiling does not rewrite recorded historical scheduling decisions')
const start = '2026-10-10T02:00:00.000Z'
let result = scheduleWordMemory(null, identity, true, 0, start)
assert.equal(result.card.state, State.Learning)
assert.equal(result.card.due, '2026-10-10T02:10:00.000Z')
assert.equal(result.card.scheduled_days, 0, 'Daily plan must not overwrite native FSRS intervals')
assert.equal(result.state.next_review_date, '2026-10-11')
const first = structuredClone(result)
for (let n = 1; n <= 8; n++) result = scheduleWordMemory(result.card, result.state, false, n, `2026-10-10T02:00:${String(n).padStart(2,'0')}Z`)
assert.equal(result.observation.kind, 'practice')
assert.equal(result.card.stability, first.card.stability)
assert.equal(result.card.reps, first.card.reps)
assert.equal(result.card.due, first.card.due)
assert.equal(wordMemoryMetrics(result.card).label, '学习中')
assert.equal(wordMemoryMetrics(result.card).recall, null)
result = scheduleWordMemory(result.card, result.state, true, 8, first.card.due)
assert.equal(result.card.state, State.Review)
assert.equal(result.observation.kind, 'scheduled')
assert.equal(result.card.reps, 2)
for (const date of ['2026-10-11','2026-10-14','2026-10-20']) result = scheduleWordMemory(result.card, result.state, true, 0, `${date}T02:00:00Z`)
const beforeMiss = structuredClone(result)
const missTime = new Date('2026-10-25T02:00:00Z')
const native = wordScheduler.next(nativeWordCard(beforeMiss.card), missTime, Rating.Again)
result = scheduleWordMemory(beforeMiss.card, beforeMiss.state, false, 1, missTime)
assert.deepEqual(nativeWordCard(result.card), native.card, 'Use the full library transition, not one transplanted formula')
assert.equal(result.card.state, State.Relearning)
assert.equal(result.observation.phase_before, 'Review')
assert.equal(result.card.due, '2026-10-25T02:10:00.000Z')
assert.equal(result.state.next_review_date, '2026-10-26')
assert.ok(result.card.stability > 0)
assert.equal(wordMemoryMetrics(result.card).label, '重新学习')
assert.equal(wordMemoryMetrics(result.card).recall, null)
const missed = structuredClone(result)
result = scheduleWordMemory(result.card, result.state, false, 2, '2026-10-25T02:00:05Z')
assert.equal(result.card.stability, missed.card.stability, 'Immediate repeated failure does not collapse long-term memory again')
result = scheduleWordMemory(result.card, result.state, true, 2, result.card.due)
assert.equal(result.card.state, State.Review)
assert.ok(wordMemoryMetrics(result.card, new Date(result.card.last_review)).recall > .99)
assert.ok(wordMemoryMetrics(result.card, new Date('2026-11-25T02:00:00Z')).recall < .99)

function dayAnswers(sequence, state, date, useNew) {
  const questions = sequence.map((_, n) => ({ id: `recognition-${date}-${n}`, sessionId:'group', wordId:'word-a',
    position:n, word:{spelling:'ocean',chinese:'海洋'}, options:['海洋','天空'],correctIndex:0 }))
  for (let n = 0; n < sequence.length; n++) {
    const command = { practiceVersion:WORD_KNOWLEDGE_VERSION, ...(useNew ? { memoryVersion:WORD_FSRS_VERSION } : {}),
      user:'student-a',date,mode:'review',question:questions[n],previousQuestions:questions,
      selectedIndex:sequence[n]?0:1,answeredAt:`${date}T02:00:${String(n).padStart(2,'0')}.000Z` }
    const answer = applyDailyWordAnswer(state, command)
    Object.assign(questions[n],answer.answer)
    const saved = JSON.stringify(state)
    applyDailyWordAnswer(state, command)
    assert.equal(JSON.stringify(state),saved,'Duplicate commands preserve all memory and daily results')
  }
}
for (const sequence of [[true,true,true,true],[false,true,true,true,true],[true,false,true,true,true],[false,false,false,true,true,true,true]]) {
  const original={days:{}}, revised={days:{}}
  dayAnswers(sequence,original,'2026-10-10',false)
  dayAnswers(sequence,revised,'2026-10-10',true)
  for (const follow of [[true],[false,true,true]]) {
    const oldNext=structuredClone(original),newNext=structuredClone(revised)
    dayAnswers(follow,oldNext,'2026-10-11',false)
    dayAnswers(follow,newNext,'2026-10-11',true)
    assert.deepEqual(newNext.wordKnowledge,oldNext.wordKnowledge)
    for (const date of Object.keys(oldNext.days)) assert.deepEqual(newNext.days[date].wordProgress,oldNext.days[date].wordProgress,'Daily BKT estimates and passing rules must be identical')
  }
}
const originalSource = await readFile(new URL('../src/lib/wordKnowledge.js',import.meta.url))
assert.equal(createHash('sha256').update(originalSource).digest('hex'),'7eb48554d390b42a105ec7c694888a8e4c2d6c346e72652059a5b54270c54754','The user froze the daily-progress algorithm')
const oldCard = { ...first.card }; delete oldCard.memory_version; delete oldCard.last_answer_at
const migrated = { days:{},wordMemory:{'word-a':structuredClone(oldCard)} }
dayAnswers([true],migrated,'2026-10-11',true)
assert.deepEqual(migrated.wordMemoryArchive['word-a'].card,oldCard)
assert.equal(migrated.wordMemory['word-a'].memory_version,WORD_FSRS_VERSION)
const latestCard=structuredClone(migrated.wordMemory['word-a'])
dayAnswers([false],migrated,'2026-10-09',true)
assert.deepEqual(migrated.wordMemory['word-a'],latestCard,'A delayed historical answer cannot overwrite current memory')

const history = [true,true,false,true].map((correct,n)=>({id:`h${n}`,question_id:`h${n}`,learner_id:'student-a',word_id:'word-a',
  is_correct:correct,answered_at:`2026-10-${10+n}T02:00:00Z`,state_before:null}))
const preserved = JSON.stringify(history)
const replay = replayWordMemory(history)
assert.equal(JSON.stringify(history),preserved,'History replay is read-only')
assert.deepEqual(replayWordMemory([...history,history[2]]).card,replay.card,'Repeated log delivery is deduplicated')
assert.deepEqual(replayWordMemory(history,{},{before:history[2].answered_at}).card,replayWordMemory(history.slice(0,2)).card,'Future results cannot change prior predictions')
assert.equal(replayWordMemory(history,{},{resetAt:history[1].answered_at}).count,2)
const actualLog = { ...history.at(-1), state_after: { ...missed.state, fsrs: missed.card, memory_observation: missed.observation }, answered_at: missed.card.last_answer_at }
assert.deepEqual(replayWordMemory([...history, actualLog]).card,missed.card,'Recorded new-format decisions survive replay even when earlier migration used another seed')
const cloud={days:{},wordMemory:{w:{...first.card,last_answer_at:'2026-10-10T02:00:03Z'}}}
const local={days:{},wordMemory:{w:{...first.card,last_answer_at:'2026-10-10T02:00:04Z'}}}
assert.equal(mergeLegacyGrowth(cloud,local).wordMemory.w.last_answer_at,local.wordMemory.w.last_answer_at,'Practice events have their own freshness timestamp')
console.log('Memory passed: native phases/due dates, early-practice isolation, repeated/late answers, archives, daily-progress invariance, historical replay and multi-device freshness.')
