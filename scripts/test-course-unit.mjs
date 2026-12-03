import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { runInNewContext } from 'node:vm'
import { transformWithEsbuild } from 'vite'
import { selectCourseUnit } from '../src/lib/coursePlan.js'
import { spellingMatches } from '../src/lib/learningPlan.js'
import * as dates from '../src/utils/date.js'

const require = createRequire(import.meta.url)
const source = await readFile(new URL('../src/store/courseWords.js', import.meta.url), 'utf8')
const { code } = await transformWithEsbuild(source, 'courseWords.js', { format: 'cjs' })
let today = '2026-09-29'
let state
const module = { exports: {} }
const mocks = {
  './growth': {
    getGrowth: async () => state,
    updateGrowth: async mutate => ({ state, result: mutate(state) })
  },
  '../lib/learningPlan': { spellingMatches },
  '../lib/coursePlan': { selectCourseUnit },
  '../utils/date': { ...dates, toStudyKey: () => today }
}
runInNewContext(code, {
  module,
  exports: module.exports,
  require: name => mocks[name] || require(name),
  Date
})
const { getCoursePlan, answerCourseWord } = module.exports
const units = [
  { id: 'unit-1', name: 'Unit 1', active: true, words: Array.from({ length: 12 }, (_, i) => ({ id: `a${i}`, spelling: `apple${i}`, chinese: `苹果${i}` })) },
  { id: 'unit-2', name: 'Unit 2', active: true, words: [{ id: 'b0', spelling: 'banana', chinese: '香蕉' }] }
]
state = { days: {}, units, spelling: {} }
let daily = await getCoursePlan(today)
assert.equal(daily.plan.unitId, 'unit-1')
assert.equal(daily.plan.words.length, 12)
assert.ok(daily.plan.words.every(word => word.unitId === 'unit-1'))
await answerCourseWord(today, 'a0', 'apple0')
assert.equal((await getCoursePlan(today)).progress.completed, 1)

// Migrate a previously frozen mixed plan and keep answers from its chosen unit.
state.days[today].coursePlan = {
  words: [
    { ...units[0].words[0], unitName: 'Unit 1' },
    { ...units[1].words[0], unitName: 'Unit 2' }
  ],
  answers: { a0: { correct: true } }
}
daily = await getCoursePlan(today)
assert.equal(daily.plan.unitId, 'unit-2')
assert.deepEqual(Object.keys(daily.plan.answers), [])
assert.equal(daily.plan.words.length, 1)

today = '2026-09-30'
state.spelling = Object.fromEntries(units[0].words.map(word => [word.id, { nextDate: '2026-10-01', wrong: 0 }]))
daily = await getCoursePlan(today)
assert.equal(daily.plan.unitId, 'unit-2')
console.log('Course dictation: complete unit, saved progress, legacy plan migration, and next unit passed.')
