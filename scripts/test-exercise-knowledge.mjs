import assert from 'node:assert/strict'
import { exerciseDayProgress, initialExerciseProgress, observeExerciseDay, prepareExerciseAttempt } from '../src/lib/exerciseKnowledge.js'
import { summarizeExerciseAttempts } from '../src/lib/exerciseProgress.js'

const date = '2026-10-09', question = { id: 'q', questionType: 'choice', options: ['yes', 'no', 'maybe', 'other'], correctIndex: 0 }
const attempt = (correct, index, day = date, mode = 'practice') => ({ id: `a-${day}-${index}`, question_id: 'q', is_correct: correct, attempt_date: day, mode,
  answered_at: `${day}T08:00:${String(index).padStart(2, '0')}.000Z` })
assert.equal(exerciseDayProgress([attempt(true, 0)], date, [question]).get('q').passed, true)
assert.equal(exerciseDayProgress([attempt(true, 0), attempt(true, 1)], date, [question]).get('q').passed, true, 'Further correct answers must preserve a first-answer pass')
let progress = initialExerciseProgress(), history = [attempt(false, 0)]
progress = observeExerciseDay(progress, false)
assert.equal(progress.passed, false)
assert.equal(progress.score, 20)
assert.equal(progress.prior, .2, 'An error cannot lower the next attempt starting point')
assert.equal(progress.errors, 1)
history.push(attempt(true, 1))
progress = exerciseDayProgress(history, date, [question]).get('q')
assert.equal(progress.passed, false, 'A correction alone cannot award a pass')
const higher = progress.score
history.push(attempt(false, 2))
progress = exerciseDayProgress(history, date, [question]).get('q')
assert.equal(progress.score, higher, 'Errors preserve earned progress')
for (let i = 3; i < 12 && !progress.passed; i++) {
  history.push(attempt(true, i))
  progress = exerciseDayProgress(history, date, [question]).get('q')
}
assert(progress.passed && progress.score >= 95)
assert.deepEqual(exerciseDayProgress([...history, history.at(-1)], date, [question]).get('q'), progress, 'A retried write is not a new observation')
history.push(attempt(false, 12, date, 'mistakes'))
const passedAfterError = exerciseDayProgress(history, date, [question]).get('q')
assert.equal(passedAfterError.passed, true, 'A later error preserves the pass across modes')
assert.equal(passedAfterError.score, progress.score)
assert.equal(passedAfterError.prior, progress.prior)
assert.equal(passedAfterError.errors, progress.errors + 1)
const firstPassAfterError = exerciseDayProgress([attempt(true, 0), attempt(false, 1)], date, [question]).get('q')
assert.equal(firstPassAfterError.passed, true, 'A first-answer pass also survives a later error')
const tomorrow = exerciseDayProgress(history, '2026-10-10', [question]).get('q')
assert.equal(tomorrow.attempts, 0)
assert.equal(tomorrow.passed, false)
assert(tomorrow.prior < exerciseDayProgress(history, date, [question]).get('q').prior)
history.push(attempt(true, 0, '2026-10-10', 'mistakes'))
assert.equal(exerciseDayProgress(history, '2026-10-10', [question]).get('q').passed, true, 'The first-answer shortcut resets each study day')
const fill = { ...question, questionType: 'fill', options: [], correctIndex: null }
assert.equal(exerciseDayProgress([attempt(false, 0), attempt(true, 1)], date, [fill]).get('q').passed, true)

const shuffled = prepareExerciseAttempt(question, () => 0)
assert.notDeepEqual(shuffled.options, question.options)
assert.equal(shuffled.options[shuffled.correctIndex], 'yes')
const shuffledAgain = prepareExerciseAttempt(shuffled, () => .99)
assert.equal(shuffledAgain.options[shuffledAgain.correctIndex], 'yes')
assert.equal(shuffledAgain.optionOrder[shuffledAgain.correctIndex], 0)
assert.notEqual(shuffled.attemptId, shuffledAgain.attemptId)
const duplicate = prepareExerciseAttempt({ ...question, options: ['same', 'same', 'no', 'other'], correctIndex: 1 }, () => 0)
assert.equal(duplicate.optionOrder[duplicate.correctIndex], 1)
assert.equal(question.correctIndex, 0)
assert.deepEqual(question.options, ['yes', 'no', 'maybe', 'other'])
assert.equal(prepareExerciseAttempt(fill).correctIndex, null)
assert.equal(summarizeExerciseAttempts([attempt(false, 0, date, 'mistakes'), attempt(true, 1, date, 'mistakes')], date, [question]).dueMistakeQuestionIds.has('q'), true)
console.log('Exercise BKT passed: first-answer pass, errors preserve progress and completion, 95% recovery, idempotent replay, shared modes, day reset, forgetting, fill answers and canonical shuffled indices.')
