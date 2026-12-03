import assert from 'node:assert/strict'
import { encodeExerciseContent, decodeExerciseContent } from '../src/lib/exerciseTypes.js'
import { validateExerciseRows, validateDailyExercisePackage } from '../src/lib/exerciseImport.js'

const oldChoice = { questionType: 'choice', options: ['a', 'b'], correctIndex: 1 }
assert.deepEqual(encodeExerciseContent(oldChoice), { question_type: 'choice', options: ['a', 'b'], correct_option: 1, text_answer: null })
const oldFill = { questionType: 'fill', textAnswer: 'went|gone' }
assert.equal(encodeExerciseContent(oldFill).text_answer, 'went|gone')

const metadata = { instruction: '听一听', pronunciationWord: "can't", readAloud: { segments: [{ key: 'stem', text: 'Hello', lang: 'en-US', word: 'hello' }] }, autoPlay: ['stem'] }
for (const questionType of ['choice', 'fill', 'sentence_order', 'preposition_match', 'phrase_meaning', 'recording']) {
  const q = { questionType, ...metadata, options: ['x', 'y'], correctIndex: 0, textAnswer: 'answer', tokens: ['a', 'b'], answerTokens: ['b', 'a'], pairs: [{ left: 'l', right: 'r' }], context: 'context' }
  const decoded = decodeExerciseContent(encodeExerciseContent(q))
  assert.equal(decoded.questionType, questionType)
  assert.equal(decoded.instruction, metadata.instruction)
  assert.equal(decoded.pronunciationWord, metadata.pronunciationWord)
  assert.deepEqual(decoded.readAloud, metadata.readAloud)
  assert.deepEqual(decoded.autoPlay, metadata.autoPlay)
  if (questionType === 'fill') assert.equal(decoded.textAnswer, 'answer')
  if (questionType === 'phrase_meaning') assert.equal(decoded.context, 'context')
}

const legacyRich = '@exercise-content/v1:' + JSON.stringify({ version: 1, type: 'sentence_order', tokens: ['a', 'b'], answerTokens: ['b', 'a'], context: 'legacy context' })
const decodedLegacy = decodeExerciseContent({ question_type: 'fill', options: [], correct_option: null, text_answer: legacyRich })
assert.equal(decodedLegacy.context, 'legacy context')
assert.deepEqual(decodedLegacy.tokens, ['a', 'b'])

const readAloud = { segments: [{ key: 'stem', text: 'hello', word: 'hello' }] }
const row = { questionType: 'recording', stem: '音标', pronunciationWord: 'apple', instruction: 'Listen', readAloud, autoPlay: ['stem'] }
assert.equal(validateExerciseRows([row])[0].valid, true)
assert.equal(validateExerciseRows([{ ...row, autoPlay: ['missing'] }])[0].valid, false)
assert.equal(validateExerciseRows([{ ...row, readAloud: { segments: Array.from({ length: 31 }, (_, i) => ({ key: `k${i}`, text: 'x' })) } }])[0].valid, false)

const pkg = validateDailyExercisePackage({ version: 1, kind: 'daily-exercise-package', title: 'meta', items: [
  { type: 'study_card', caption: '提示', readAloud, autoPlay: ['stem'], wordPairs: [{ left: 'go', right: 'went', chinese: '去', readAloud, autoPlay: ['stem'] }] },
  { type: 'recording', stem: 'Read', pronunciationWord: 'apple', instruction: '听', readAloud, autoPlay: ['stem'] }
] })
assert.equal(pkg.valid, true, pkg.errors.join('\n'))
assert.deepEqual(pkg.studyCards[0].wordPairs[0].readAloud, readAloud)
assert.deepEqual(pkg.questions[0].readAloud, readAloud)
console.log('Read-aloud config, codec compatibility, and import metadata checks passed.')
