import assert from 'node:assert/strict'
import { EXERCISE_TYPE_EXAMPLES, parseExerciseInput, validateExerciseRows } from '../src/lib/exerciseImport.js'
import { decodeExerciseContent, encodeExerciseContent, evaluateExerciseAnswer, exerciseModuleProgress, RECORDING_PREFIX, parseExerciseRecording } from '../src/lib/exerciseTypes.js'
import { prepareExerciseAttempt } from '../src/lib/exerciseKnowledge.js'
import { scoredPromptParts, scoreTone } from '../src/lib/recordingPrompt.js'

assert.deepEqual([null, NaN, 59, 60, 79, 79.9, 80, 100].map(scoreTone), ['unknown', 'unknown', 'poor', 'fair', 'fair', 'fair', 'good', 'good'])
const scored = scoredPromptParts('请跟读：I eat an apple.（我吃苹果）', { text: 'I eat an apple.', words: [{ text: 'I', score: 85 }, { text: 'eat', score: 40 }, { text: 'an', score: 65 }, { text: 'apple', score: 90 }] })
assert.deepEqual(scored.filter(part => part.tone).map(part => [part.text, part.tone]), [['I', 'good'], ['eat', 'poor'], ['an', 'fair'], ['apple', 'good']])
assert.equal(scored.map(part => part.text).join(''), '请跟读：I eat an apple.（我吃苹果）')
assert.deepEqual(scoredPromptParts('I think I can.', { text: 'I think I can.', words: [{ text: 'I', score: 90 }, { text: 'think', score: null }, { text: 'I', score: 30 }, { text: 'can', score: 70 }] }).filter(part => part.tone).map(part => part.tone), ['good', 'unknown', 'poor', 'fair'])
assert.deepEqual(scoredPromptParts('Listen: rain（雨）', { text: 'rain', words: [] }).filter(part => part.tone), [{ text: 'rain', tone: 'unknown' }])

const parsed = validateExerciseRows(parseExerciseInput(Object.values(EXERCISE_TYPE_EXAMPLES).join('\n\n')))
assert.equal(parsed.length, 6)
assert.deepEqual(parsed.map(q => q.errors), [[], [], [], [], [], []])
for (const q of parsed) {
  const restored = decodeExerciseContent(encodeExerciseContent(q))
  assert.equal(restored.questionType, q.questionType)
  if (q.questionType === 'sentence_order') assert.deepEqual(restored.answerTokens, q.answerTokens)
  if (q.questionType === 'preposition_match') assert.deepEqual(restored.pairs, q.pairs)
  const prepared = prepareExerciseAttempt(restored)
  if (q.questionType === 'choice' || q.questionType === 'phrase_meaning') assert.equal(prepared.options[prepared.correctIndex], q.options[q.correctIndex])
}
assert.equal(decodeExerciseContent({ question_type: 'fill', text_answer: 'went|gone', options: [] }).textAnswer, 'went|gone')
assert.throws(() => decodeExerciseContent({ text_answer: '@exercise-content/v1:{oops' }), /内容损坏/)
const order = parsed.find(q => q.questionType === 'sentence_order')
assert(evaluateExerciseAnswer(order, order.tokens.map((_, i) => i)).correct)
assert(!evaluateExerciseAnswer(order, [1, 0, 2, 3, 4, 5, 6, 7]).correct)
assert(!evaluateExerciseAnswer(order, [0, 0, 0, 0, 0, 0, 0, 0]).correct)
const repeated = { questionType: 'sentence_order', stem: '重复词', tokens: ['I', 'think', 'I', 'can.'], answerTokens: ['I', 'think', 'I', 'can.'] }
assert(validateExerciseRows([repeated])[0].valid)
assert(evaluateExerciseAnswer(repeated, [2, 1, 0, 3]).correct)
assert(!validateExerciseRows([{ ...repeated, answerTokens: ['I', 'think', 'can.'] }])[0].valid)
const pair = parsed.find(q => q.questionType === 'preposition_match')
assert(evaluateExerciseAnswer(pair, [0, 1, 2]).correct)
assert(!evaluateExerciseAnswer(pair, [1, 0, 2]).correct)
assert(!evaluateExerciseAnswer(pair, [0, 0, 0]).correct)
const phonics = validateExerciseRows(parseExerciseInput(JSON.stringify({ version: 1, questions: [{
  type: 'preposition_match', stem: '单词与 ai 的读音',
  pairs: ['rain', 'train', 'paint', 'wait', 'mail', 'said'].map((left, i) => ({ left, right: i < 5 ? '/eɪ/' : '/e/' }))
}] })))[0]
assert(phonics.valid, phonics.errors.join('；'))
assert(evaluateExerciseAnswer(phonics, [0, 0, 0, 0, 0, 5]).correct, 'One right option can serve multiple left items')
assert(evaluateExerciseAnswer(phonics, [4, 3, 2, 1, 0, 5]).correct, 'Equivalent right indices from old drafts are accepted')
assert(!evaluateExerciseAnswer(phonics, [0, 0, 0, 0, 0, 0]).correct, 'said must select its own sound')
for (const invalid of [[0, 0, 0, 0, 0], [0, 0, 0, 0, null, 5], [0, 0, 0, 0, -1, 5], [0, 0, 0, 0, 6, 5], [0, 0, 0, 0, '0', 5], Array(6)]) {
  assert(!evaluateExerciseAnswer(phonics, invalid).correct, 'Incomplete and invalid mappings never pass')
}
assert.equal(evaluateExerciseAnswer(phonics, [4, 4, 4, 4, 4, 5]).text, 'rain → /eɪ/；train → /eɪ/；paint → /eɪ/；wait → /eɪ/；mail → /eɪ/；said → /e/')
assert.deepEqual(decodeExerciseContent(encodeExerciseContent(phonics)).pairs, phonics.pairs)
assert(validateExerciseRows([{ ...pair, pairs: [{ left: 'a', right: 'of' }, { left: 'b', right: 'of' }] }])[0].valid)
assert(!validateExerciseRows([{ ...pair, pairs: [{ left: 'a', right: 'of' }, { left: 'a', right: 'at' }] }])[0].valid)
assert(validateExerciseRows(parseExerciseInput('【题目】相同读音\n【类型】左右互选\n【配对】rain -> /eɪ/\n【配对】train -> /eɪ/'))[0].valid)
assert(!validateExerciseRows(parseExerciseInput('{"version":1,"questions":[]}'))[0].valid)
assert(!validateExerciseRows(parseExerciseInput('{bad json'))[0].valid)
assert(!validateExerciseRows(parseExerciseInput('{"version":2,"questions":[{}]}'))[0].valid)
assert(!validateExerciseRows([{ stem: 'unknown', questionType: 'other' }])[0].valid)
assert(!validateExerciseRows([{ stem: 'max', questionType: 'choice', options: ['a', 'b', 'c', 'd', 'e', 'f'], correctIndex: 0 }])[0].valid)
const json = JSON.stringify({ version: 1, questions: parsed.map(q => ({ ...q, type: q.questionType })) })
assert(validateExerciseRows(parseExerciseInput(json)).every(q => q.valid))
assert.equal(validateExerciseRows([parsed[0]], [parsed[0]])[0].valid, false)
const recording = parsed.find(q => q.questionType === 'recording')
assert(recording.valid)
assert.equal(encodeExerciseContent(recording).question_type, 'fill')
const clip = RECORDING_PREFIX + JSON.stringify({ url: 'https://example.test/private/recording.webm', duration: 2.5 })
assert(evaluateExerciseAnswer(recording, clip).correct)
assert.equal(evaluateExerciseAnswer(recording, clip).text, clip)
assert(!evaluateExerciseAnswer(recording, '').correct)
assert.equal(parseExerciseRecording(RECORDING_PREFIX + '{bad'), null)
for (const invalid of [{ url: 'javascript:alert(1)', duration: 2 }, { url: 'https://example.test/x', duration: 0 }, { url: 'https://example.test/x', duration: 181 }]) assert.equal(parseExerciseRecording(RECORDING_PREFIX + JSON.stringify(invalid)), null)
assert(!validateExerciseRows([{ ...recording, options: ['a', 'b'] }])[0].valid)
const progress = exerciseModuleProgress([
  { id: 'q1', setId: 'm1', setName: '语法' },
  { id: 'q2', setId: 'm2', setName: '短语' },
  { id: 'q1', setId: 'm1', setName: '语法', exerciseProgress: { passed: true } }
])
assert.deepEqual(progress.map(m => [m.total, m.completed]), [[1, 1], [1, 0]])
console.log('PASS framework: 6 authoring types, text/JSON, legacy storage round trips, grading, repeated words, invalid inputs and independent deduplicated module progress.')
