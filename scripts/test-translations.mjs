import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { translationUnits, systemOneRequest, translationResult, translationSummary, TRANSLATION_PREFIX } from '../src/lib/translation.js'
import { encodeExerciseContent, decodeExerciseContent, evaluateExerciseAnswer } from '../src/lib/exerciseTypes.js'
import { parseExerciseInput, validateExerciseRows, validateDailyExercisePackage } from '../src/lib/exerciseImport.js'
import { exerciseDayProgress } from '../src/lib/exerciseKnowledge.js'
import { createHandler } from '../cloudbase/functions/study-translation/handler.mjs'

const file = readFileSync('public/exercise-templates/translation.example.json', 'utf8')
const question = { ...validateExerciseRows(parseExerciseInput(file))[0], id: 'translation' }
assert(question.valid, question.errors.join(';'))
assert.deepEqual(decodeExerciseContent(encodeExerciseContent(question)).translation, question.translation)
assert.equal(encodeExerciseContent(question).question_type, 'fill')
assert.deepEqual(translationUnits(question).map(unit => unit.wordCount), [1, 1, 3, 2])
const request = systemOneRequest(question, '汤姆通常坐公交车去上学。')
assert.equal(Object.keys(request.questions).length, 5, 'One batched request covers the whole sentence and every semantic unit')
const response = values => ({ model: 'Kev-4b', answers: Object.fromEntries(Object.keys(request.questions).map((key, i) => [key, { type: 'noul', noul: values[i] }])) })
const first = translationResult(question, '汤姆通常去上学。', response([.9, .9, .9, .9, .1]))
assert.equal(first.wordCount, 5)
assert.equal(first.totalWords, 7)
assert.equal(first.passed, false)
assert.equal(first.units[3].matched, false)
const correct = translationResult(question, '汤姆一般乘公交去学校。', response([.9, .9, .9, .9, .9]))
assert.equal(correct.passed, true)
assert.equal(correct.wordCount, 7)
assert.equal(translationResult(question, '汤姆不坐公交去上学。', response([.1, .9, .9, .9, .9])).passed, false, 'Correct keywords cannot override reversed sentence meaning')
assert.throws(() => translationResult(question, '...', response([.9, .9, .9, .9, NaN])), /不完整/)
assert.throws(() => translationResult(question, '...', { answers: {} }), /不完整/)
const omitted = structuredClone(question); omitted.translation.keywords.splice(1, 1)
assert(!validateExerciseRows([omitted])[0].valid)
const duplicate = structuredClone(question); duplicate.translation.keywords[1].id = 'subject'
assert(!validateExerciseRows([duplicate])[0].valid)
assert.throws(() => systemOneRequest(question, ''), /请输入/)
const encode = result => TRANSLATION_PREFIX + JSON.stringify(result)
assert.equal(evaluateExerciseAnswer(question, encode(first)).correct, false)
assert.equal(evaluateExerciseAnswer(question, encode(correct)).correct, true)
assert.throws(() => evaluateExerciseAnswer(question, 'raw answer'), /AI/)
first.missingWords = [{ id: 'bus-id', spelling: 'bus' }]
const attempts = [first, correct].map((result, i) => ({ id: 'a' + i, question_id: question.id, text_answer: encode(result), attempt_date: '2026-11-10', answered_at: `2026-11-10T09:00:0${i}Z`, is_correct: result.passed }))
const summary = translationSummary(attempts.reverse())
assert.equal(summary.first.get(question.id).wordCount, 5, 'Retries never overwrite the chronological first score')
assert.equal(summary.missing[0].spelling, 'bus', 'Uncertain vocabulary remains reviewable after correction')
assert.equal(exerciseDayProgress(attempts, '2026-11-10', [question]).get(question.id).passed, true, 'Translation passes immediately once all semantic units and overall meaning pass')
const pkg = validateDailyExercisePackage({ version: 1, kind: 'daily-exercise-package', title: '翻译', items: JSON.parse(file).questions })
assert(pkg.valid, pkg.errors.join(';'))
let calls = 0
const handler = createHandler({ config: { SILICONFLOW_API_KEY: 'server-only-test' }, authenticate: async () => {}, fetchImpl: async (url, init) => {
  calls++; assert.equal(url, 'https://api.siliconflow.cn/v1/systemone'); assert.equal(init.headers.Authorization, 'Bearer server-only-test')
  assert.equal(Object.keys(JSON.parse(init.body).questions).length, 5)
  return { ok: true, json: async () => response([.9, .9, .9, .9, .9]) }
} })
assert.equal((await handler({ user: 'student', token: 'a'.repeat(64), question, answer: '汤姆通常坐公交去上学。' })).result.passed, true)
assert.equal(calls, 1)
assert.equal((await handler({ user: 'student', token: '', question, answer: '...' })).ok, false)
assert.equal(calls, 1, 'Unauthenticated requests never reach the paid provider')
assert.equal((await createHandler({ config: {}, authenticate: async () => {} })({ user: 'student', token: 'a'.repeat(64) })).ok, false)
console.log('PASS translation: semantic units, weighted word count, immutable first score, retry pass, JSON/package round trips, malformed responses, vocabulary evidence and authenticated SystemOne batch.')
