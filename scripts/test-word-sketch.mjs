import assert from 'node:assert/strict'
import { QUESTION_TYPES, WORD_STUDY_MODES, getNextQuestionType, getWordsNeedingSketch, normalizeWordStudyMode } from '../src/lib/sketchPlanStrategy.js'
import { buildSketchAwareChoice, countSketchOptions, presentChoiceOptions } from '../src/lib/sketchChoiceBuilder.js'
import { applySketchQuestionTypes } from '../src/lib/dailyWordPractice.js'

const words = [
  { id: 'w1', spelling: 'ocean', chinese: '海洋', phonetic: '/ˈoʊʃən/' },
  { id: 'w2', spelling: 'river', chinese: '河流' },
  { id: 'w3', spelling: 'mountain', chinese: '山峰' },
  { id: 'w4', spelling: 'forest', chinese: '森林' },
]
const sketches = Object.fromEntries(words.map((word, index) => [word.id, `data:image/png;base64,${index}`]))

assert.equal(normalizeWordStudyMode('unknown'), WORD_STUDY_MODES.LEGACY)
assert.deepEqual(getWordsNeedingSketch(words, { w1: sketches.w1 }, WORD_STUDY_MODES.PLAN_A).map(word => word.id), ['w2', 'w3', 'w4'])
assert.deepEqual(getWordsNeedingSketch(words, sketches, WORD_STUDY_MODES.LEGACY), [])
assert.equal(getNextQuestionType({ mode: WORD_STUDY_MODES.PLAN_A, hasSelfSketch: true, attemptIndex: 0 }), QUESTION_TYPES.EN_IMG_TO_CN)
assert.equal(getNextQuestionType({ mode: WORD_STUDY_MODES.PLAN_A, hasSelfSketch: true, attemptIndex: 1 }), QUESTION_TYPES.IMG_TO_EN)
assert.equal(getNextQuestionType({ mode: WORD_STUDY_MODES.PLAN_A, hasSelfSketch: true, attemptIndex: 2 }), QUESTION_TYPES.EN_TO_CN)
assert.equal(getNextQuestionType({ mode: WORD_STUDY_MODES.PLAN_A, hasSelfSketch: true, attemptIndex: 1, availableSketchCount: 2 }), QUESTION_TYPES.IMG_TO_EN)
assert.equal(getNextQuestionType({ mode: WORD_STUDY_MODES.PLAN_A, hasSelfSketch: true, attemptIndex: 1, availableSketchCount: 4 }), QUESTION_TYPES.IMG_TO_EN)
assert.equal(getNextQuestionType({ mode: WORD_STUDY_MODES.PLAN_A, hasSelfSketch: false, attemptIndex: 0 }), QUESTION_TYPES.EN_TO_CN)

const imageChoice = buildSketchAwareChoice({ questionId: 'q-image', questionType: QUESTION_TYPES.CN_TO_IMG, targetWord: words[0], groupWords: words, sketchMap: sketches })
assert.equal(imageChoice.options.length, 4)
assert.equal(new Set(imageChoice.options).size, 4)
assert.equal(imageChoice.options[imageChoice.correctIndex], 'w1')
assert.equal(countSketchOptions(words, sketches, words[0]), 4)
const presented = presentChoiceOptions(imageChoice, { sketchMap: sketches, words })
assert.equal(presented[imageChoice.correctIndex].imageUrl, sketches.w1)

const textChoice = buildSketchAwareChoice({ questionId: 'q-text', questionType: QUESTION_TYPES.IMG_TO_EN, targetWord: words[0], groupWords: words, sketchMap: sketches })
assert.equal(textChoice.options.length, 4)
assert.equal(textChoice.options[textChoice.correctIndex], 'ocean')

const session = { id: 'session', questions: words.slice(0, 2).map((word, position) => ({ id: `q-${word.id}`, wordId: word.id, word, position })) }
const typed = applySketchQuestionTypes(session, { day: {}, wordIds: words.slice(0, 2).map(word => word.id), mode: WORD_STUDY_MODES.PLAN_A, sketchMap: sketches, fallbackWords: words })
assert.equal(typed.questions.length, 2)
assert.ok(typed.questions.every(question => question.questionType))
assert.equal(typed.questions[0].planMode, WORD_STUDY_MODES.PLAN_A)
console.log('Word sketch passed: mode normalization, sketch gating, question pipelines, image choices, text choices and session application.')
