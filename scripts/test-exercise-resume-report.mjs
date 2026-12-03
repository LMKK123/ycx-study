import assert from 'node:assert/strict'
import { exerciseResumeKey, exerciseContentKey, resumeExerciseQueue } from '../src/lib/exerciseResume.js'
import { prepareExerciseAttempt } from '../src/lib/exerciseKnowledge.js'
import { buildExerciseDailyReport } from '../src/lib/exerciseDailyReport.js'

const date = '2026-10-26'
const question = (id, setId = 'm1') => ({ id, setId, setName: setId, itemType: 'question', questionType: 'choice', stem: id, options: ['yes', 'no'], correctIndex: 0 })
const q1 = question('q1'), q2 = question('q2'), q3 = question('q3', 'm2')
const card = { id: 'card', itemType: 'study_card', targetQuestionId: 'q1', caption: 'hello' }
assert.notEqual(exerciseResumeKey('alice', date, 'daily', 'practice'), exerciseResumeKey('bob', date, 'daily', 'practice'))
assert.notEqual(exerciseResumeKey('alice', date, 'daily', 'practice'), exerciseResumeKey('alice', date, 'classroom', 'practice'))
assert.notEqual(exerciseResumeKey('alice', date, 'daily', 'practice'), exerciseResumeKey('alice', '2026-10-27', 'daily', 'practice'))
const prepared = prepareExerciseAttempt(q2, () => 0)
assert.equal(exerciseContentKey(prepared), exerciseContentKey(q2))
const saved = { version: 1, remaining: ['q2', 'q1'], current: prepared, contentKey: exerciseContentKey(q2), draft: { fill: 'unfinished' }, viewedCards: { card: exerciseContentKey(card) } }
let restored = resumeExerciseQueue([card, q1, q2], saved)
assert.deepEqual(restored.queue.map(q => q.id), ['q2', 'q1'])
assert.equal(restored.queue[0].attemptId, prepared.attemptId)
assert.equal(restored.draft.fill, 'unfinished')
assert.deepEqual(resumeExerciseQueue([card, { ...q1, exerciseProgress: { passed: true } }], null).queue, [], 'Cards for passed module questions are skipped too')
restored = resumeExerciseQueue([card, { ...q1, exerciseProgress: { passed: true } }, q2, q3], saved)
assert.deepEqual(restored.queue.map(q => q.id), ['q2', 'q3'], 'Cloud passes win; newly imported questions append')
restored = resumeExerciseQueue([{ ...card, caption: 'changed' }, q1, { ...q2, stem: 'changed' }], saved)
assert.equal(restored.draft, null, 'Changed content invalidates the old draft')
assert(restored.queue.some(q => q.id === 'card'), 'Changed study card is shown again')
assert.equal(resumeExerciseQueue([{ ...q2, exerciseProgress: { attempts: 1 } }], saved).draft, null, 'Another device answer invalidates stale interaction')
assert.deepEqual(resumeExerciseQueue([q3], saved).queue.map(q => q.id), ['q3'], 'Archived/deleted questions never reappear from a checkpoint')
const attempt = (id, q, correct, day = date) => ({ id, question_id: q, is_correct: correct, attempt_date: day, selected_option: correct ? 0 : 1, answered_at: `${day}T10:0${id}:00Z`, mode: 'practice' })
const report = buildExerciseDailyReport({ date, questions: [q1, q2, q3, question('q4')],
  attempts: [attempt('1', 'q1', true), attempt('2', 'q2', false), attempt('3', 'q2', true), attempt('4', 'q3', true, '2026-10-27')],
  plan: { ids: ['q1', 'q2', 'q3'] }, reviews: [{ question_id: 'q1' }],
  deferrals: { q4: { fromDate: date, toDate: '2026-10-27' } } })
assert.equal(report.required, 3, 'Overlapping review/new assignments count once')
assert.equal(report.uniqueAnswered, 2)
assert.equal(report.firstAccuracy, 50, 'Retries do not inflate first-answer accuracy')
assert.equal(report.completed, 1)
assert.equal(report.pending, 2)
assert.equal(report.consolidating, 1, 'A wrong answer followed by one right answer still uses BKT')
assert.equal(report.deferred, 1)
assert.equal(report.rows.find(q => q.id === 'q2').answers.length, 2)
assert.equal(report.rows.find(q => q.id === 'q3').status, '未开始', 'Future answers cannot rewrite a historical report')
assert.equal(report.modules[0].errors, 1)
assert.equal(report.modules[0].attempts, 3)
assert.equal(buildExerciseDailyReport({ date, questions: [], attempts: [] }).firstAccuracy, null)
const audioQuestion = { ...question('audio'), questionType: 'recording', options: [] }
const audioAttempt = { ...attempt('5', 'audio', true), text_answer: '@exercise-recording/v1:{"url":"https://example.test/audio.webm","duration":2}' }
const audioReport = buildExerciseDailyReport({ date, questions: [audioQuestion], attempts: [audioAttempt], plan: { ids: ['audio'] } })
assert.equal(audioReport.completed, 1, 'A submitted recording completes its assignment')
assert.equal(audioReport.firstAccuracy, null, 'Recordings are not automatically graded')
assert.equal(audioReport.rows[0].answers[0].selectedText, '已提交录音（待老师回听）')
const mixedReport = buildExerciseDailyReport({ date, questions: [q1, audioQuestion], attempts: [attempt('6', 'q1', false), audioAttempt] })
assert.equal(mixedReport.firstAccuracy, 0, 'A recording never inflates graded accuracy')
console.log('PASS exercise resume/report: account/day/scope isolation, queue and draft recovery, cloud precedence, content changes, archive safety, daily metrics, retries and historical dates.')
