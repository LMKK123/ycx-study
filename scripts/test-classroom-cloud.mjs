import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import cloudbase from '@cloudbase/js-sdk'
import * as scope from '../src/lib/exerciseScope.js'
import * as dates from '../src/utils/date.js'
import { summarizeExerciseAttempts, newExerciseIds } from '../src/lib/exerciseProgress.js'
import { exerciseDayProgress, prepareExerciseAttempt } from '../src/lib/exerciseKnowledge.js'
import { EXERCISE_IMPORT_EXAMPLE, parsePastedExercises, validateExerciseRows } from '../src/lib/exerciseImport.js'

const app = cloudbase.init({ env: process.env.VITE_CLOUDBASE_ENV_ID, region: process.env.VITE_CLOUDBASE_REGION, accessKey: process.env.VITE_CLOUDBASE_PUBLISHABLE_KEY, timeout: 20000 })
const db = app.rdb()
const user = `classroom-probe-${crypto.randomUUID()}`
globalThis.__classroomCloud = { database: db, requireCurrentUser: () => user, trackCloudOperation: (_user, _key, run) => run(), ...scope, ...dates, summarizeExerciseAttempts, newExerciseIds, exerciseDayProgress }
const source = (await readFile(new URL('../src/store/exercises.js', import.meta.url), 'utf8')).replace(/^import .*\r?\n/gm, '')
const store = await import(`data:text/javascript;base64,${Buffer.from(`const { ${Object.keys(globalThis.__classroomCloud).join(', ')} } = globalThis.__classroomCloud;\n${source}`).toString('base64')}`)
const created = []
try {
  const date = dates.toStudyKey()
  const daily = await store.createExerciseSet('同名题集')
  created.push(daily)
  const classroom = await store.createExerciseSet('同名题集', '', 'classroom')
  created.push(classroom)
  assert.deepEqual((await store.getExerciseSets()).map(set => set.id), [daily])
  const classes = await store.getExerciseSets('classroom')
  assert.deepEqual(classes.map(set => set.id), [classroom])
  assert.equal(classes[0].name, '同名题集')
  const imported = await store.importExercises(classroom, validateExerciseRows(parsePastedExercises(EXERCISE_IMPORT_EXAMPLE)))
  assert.equal(imported.imported, 3)
  await store.createExerciseStudyCard(classroom, { wordPairs: [{ left: 'go', right: 'went', chinese: '去' }], caption: '课堂预学', insertIndex: 0 })
  assert.equal((await store.getStudyCardLibrary()).length, 0, 'Classroom study cards must not appear in the daily library')
  assert.equal((await store.getExerciseQueue('daily_new', date)).length, 0)
  const queue = await store.getExerciseQueue('practice', date, { scope: 'classroom', setId: classroom, includeCompleted: true })
  assert.equal(queue.length, 4)
  assert.equal(queue[0].itemType, 'study_card')
  assert.equal(queue[0].targetQuestionId, queue[1].id)
  const choice = prepareExerciseAttempt(queue[1])
  const answer = await store.answerExercise(choice, choice.correctIndex, date)
  assert(answer.correct)
  const fill = prepareExerciseAttempt(queue.find(q => q.questionType === 'fill'))
  assert((await store.answerExercise(fill, 'became', date)).correct)
  assert.equal((await store.getExerciseAdminReport(date)).totalAttempts, 0, 'Classroom records must stay out of the daily report')
  const activity = await store.getRecentExerciseActivity(date)
  assert(activity.days.every(day => day.correct === 0 && day.wrong === 0))
  console.log('PASS real CloudBase: same-name daily/classroom sets, scoped reads, imported choice/fill questions, canonical answers, saved records and daily-report isolation.')
} finally {
  for (const id of created.reverse()) await store.deleteExerciseSet(id)
  for (const table of ['exercise_sets', 'exercise_questions', 'exercise_study_cards']) {
    const { data, error } = await db.from(table).select('id').eq('user_id', user)
    assert.equal(error, null)
    assert.equal(data.length, 0, `Probe cleanup: ${table}`)
  }
  for (const table of ['exercise_attempts', 'exercise_daily_records']) {
    const { data, error } = await db.from(table).select('id').eq('learner_id', user)
    assert.equal(error, null)
    assert.equal(data.length, 0, `Probe cleanup: ${table}`)
  }
  delete globalThis.__classroomCloud
}
process.exit(0)
