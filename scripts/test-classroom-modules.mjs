import assert from 'node:assert/strict'
import { buildClassroomModules, exportClassroomMistakes } from '../src/lib/classroomModules.js'
import { EXERCISE_TYPE_EXAMPLES, parseExerciseInput, validateExerciseRows } from '../src/lib/exerciseImport.js'

const date = '2026-10-31'
const types = ['choice', 'phrase_meaning', 'sentence_order', 'preposition_match', 'fill', 'recording']
const questions = types.map((type, index) => ({ ...validateExerciseRows(parseExerciseInput(EXERCISE_TYPE_EXAMPLES[type]))[0], id: `q${index}`, setId: 'm1' }))
questions.push({ ...questions[0], id: 'unanswered' })
const attempts = questions.slice(0, 6).flatMap((q, index) => [
  { id: `a${index}`, question_id: q.id, is_correct: index === 5, attempt_date: date, answered_at: '2026-10-31T01:00:00Z' },
  { id: `b${index}`, question_id: q.id, is_correct: true, attempt_date: date, answered_at: '2026-10-31T02:00:00Z' }
])
attempts.push({ id: 'future', question_id: 'unanswered', is_correct: false, attempt_date: '2026-11-01' })
const modules = buildClassroomModules([{ id: 'm1', name: '课堂综合' }, { id: 'm2', name: '空模块' }], questions, attempts.reverse(), date)
assert.equal(modules[0].total, 7)
assert.equal(modules[0].answered, 6)
assert.equal(modules[0].graded, 5)
assert.equal(modules[0].accuracy, 0, 'Reinforcement must not inflate first-answer accuracy')
assert.equal(modules[0].mistakes.length, 5)
assert(modules[0].mistakes.every(q => q.latest.is_correct && q.wrongCount === 1))
assert.equal(modules[1].accuracy, null)
assert.equal(exportClassroomMistakes(modules, ['m2'], date).questions.length, 0)
const exported = exportClassroomMistakes(modules, ['m1'], date)
assert.equal(exported.questions.length, 5)
assert.deepEqual(exported.questions[0].options, questions[0].options)
assert.equal(exported.questions[0].answer, String.fromCharCode(65 + questions[0].correctIndex))
const restored = validateExerciseRows(parseExerciseInput(JSON.stringify(exported)))
assert(restored.every(q => q.valid), JSON.stringify(restored.map(q => q.errors)))
for (let index = 0; index < 5; index++) assert.equal(restored[index].questionType, types[index])
assert(!JSON.stringify(exported).includes('answered_at'), 'Exports contain content, not account or attempt records')
console.log('PASS classroom modules: first-answer statistics, repeat corrections, recordings excluded, future/unanswered handling, empty modules, selective export and all graded question-type import round trips.')
