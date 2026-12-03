import assert from 'node:assert/strict'
import { clozeContext, scheduleTwoPassWord, isCloze } from '../src/lib/twoPassWords.js'
import { summarizeExerciseAttempts } from '../src/lib/exerciseProgress.js'
import { toStudyKey } from '../src/utils/date.js'

const now = new Date(2026, 8, 18, 10)
const legacy = { learner_id: 'test', word_id: 'word', review_count: 0 }
for (const a of [true, false]) for (const b of [true, false]) {
  const result = scheduleTwoPassWord(null, legacy, a, b, now)
  assert.equal(result.rating, a && b ? 3 : 1)
  assert.equal(result.state.review_count, 1)
  assert.equal(result.state.next_review_date, '2026-09-19')
  assert.equal(result.state.lapse_count, a && b ? 0 : 1)
}
const first = scheduleTwoPassWord(null, legacy, true, true, now)
const second = scheduleTwoPassWord(first.card, first.state, true, true, new Date(2026, 8, 19, 10))
const forgotten = scheduleTwoPassWord(first.card, first.state, false, true, new Date(2026, 8, 19, 10))
assert.ok(second.card.scheduled_days >= forgotten.card.scheduled_days)
assert.equal(forgotten.card.scheduled_days, 1)
assert.equal(second.state.review_count, 2)
assert.equal(scheduleTwoPassWord(null, legacy, true, true, new Date(2026, 8, 19, 3, 59)).state.next_review_date, '2026-09-19')
assert.equal(scheduleTwoPassWord(null, legacy, true, true, new Date(2026, 8, 19, 4)).state.next_review_date, '2026-09-20')
assert.deepEqual(clozeContext({ spelling: 'borrow', chinese: '借用' }).parts, ['Can I ', ' your pen?'])
assert.deepEqual(clozeContext({ spelling: 'post office', chinese: '邮局' }).parts, ['The ', ' is next to the bank.'])
assert.equal(clozeContext({ spelling: 'he', chinese: '他', example: 'The cat is here.' }), null)
assert.deepEqual(clozeContext({ spelling: 'cat', chinese: '猫', example: 'A cat and a CAT.' }).parts, ['A ', ' and a ', '.'])
assert.equal(clozeContext({ spelling: 'unknown', chinese: '未知' }), null)
assert.equal(isCloze({ id: 'cloze-test' }), true)

const day = toStudyKey(now)
const attempts = [
  { question_id: 'q', mode: 'practice', is_correct: false, attempt_date: day },
  { question_id: 'q', mode: 'mistakes', is_correct: false, attempt_date: day }
]
assert.equal(summarizeExerciseAttempts(attempts.slice(0, 1), day).dueMistakeQuestionIds.has('q'), true)
assert.equal(summarizeExerciseAttempts(attempts, day).dueMistakeQuestionIds.has('q'), true)
assert.equal(summarizeExerciseAttempts(attempts, '2026-09-19').dueMistakeQuestionIds.has('q'), true)
assert.equal(summarizeExerciseAttempts([...attempts, { ...attempts[1], is_correct: true }], day).mistakeProgressByQuestion.get('q').completedReviews, 0)
console.log('Two-pass scheduling, failed-review recovery, cloze matching and 04:00 boundary passed.')
