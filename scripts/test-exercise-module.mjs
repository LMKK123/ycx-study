import assert from 'node:assert/strict'
import {
  EXERCISE_IMPORT_EXAMPLE,
  STUDY_WORD_IMPORT_EXAMPLE,
  parseDailyExercisePackage,
  parsePastedExercises,
  parseStudyWordPairs,
  validateExerciseRows
} from '../src/lib/exerciseImport.js'
import { summarizeExerciseAttempts } from '../src/lib/exerciseProgress.js'

const parsed = parsePastedExercises(EXERCISE_IMPORT_EXAMPLE)
assert.equal(parsed.length, 3)
assert.equal(parsed[0].stem, 'She ___ to school every day.')
assert.equal(parsed[0].options.length, 4)
assert.equal(parsed[0].correctLetter, 'B')
assert.match(parsed[0].explanation, /第三人称单数/)

const validated = validateExerciseRows(parsed)
assert.equal(validated.every((row) => row.valid), true)
assert.equal(validated[1].correctIndex, 2)
assert.equal(validated[2].questionType, 'fill')
assert.equal(validated[2].textAnswer, 'became')
assert.deepEqual(validated[2].options, [])

const broken = validateExerciseRows(parsePastedExercises(`【题目】只有一个选项
【A】错误
【答案】C`))
assert.equal(broken[0].valid, false)
assert.match(broken[0].errors.join(','), /至少需要 2 个选项/)
assert.match(broken[0].errors.join(','), /答案必须对应/)

const wordPairs = parseStudyWordPairs(STUDY_WORD_IMPORT_EXAMPLE)
assert.equal(wordPairs.length, 5)
assert.equal(wordPairs.every((pair) => pair.valid), true)
assert.deepEqual(wordPairs[0], {
  sourceRow: 1,
  left: 'become',
  right: 'became',
  chinese: '变成、成为',
  errors: [],
  valid: true
})

const numberedWordPairs = parseStudyWordPairs('1. eat → ate | 吃\n2、write -> wrote ｜ 写')
assert.equal(numberedWordPairs.every((pair) => pair.valid), true)
assert.equal(numberedWordPairs[1].right, 'wrote')
assert.equal(numberedWordPairs[1].chinese, '写')

const brokenWordPair = parseStudyWordPairs('become became\ngo -> went |')
assert.equal(brokenWordPair.every((pair) => !pair.valid), true)
assert.match(brokenWordPair[0].errors.join(','), /使用/)
assert.match(brokenWordPair[1].errors.join(','), /中文释义/)

const dailyPackage = parseDailyExercisePackage(JSON.stringify({
  version: 1,
  kind: 'daily-exercise-package',
  title: '一般过去时',
  description: '预学后完成检测',
  items: [
    { type: 'study_card', caption: '先记变化', wordPairs: [{ left: 'go', right: 'went', chinese: '去' }] },
    { type: 'choice', stem: 'Yesterday I ___ home.', options: ['go', 'went'], answer: 'B', explanation: '过去时用 went。' },
    { type: 'fill', stem: 'We ___ a film. (see)', answer: 'saw', explanation: 'see 的过去式是 saw。' }
  ]
}))
assert.equal(dailyPackage.valid, true)
assert.equal(dailyPackage.questions.length, 2)
assert.equal(dailyPackage.studyCards.length, 1)
assert.deepEqual(dailyPackage.questions.map(question => question.questionType), ['choice', 'fill'])

const trailingCard = parseDailyExercisePackage(JSON.stringify({
  version: 1,
  kind: 'daily-exercise-package',
  title: '错误示例',
  items: [
    { type: 'choice', stem: '1 + 1 = ?', options: ['1', '2'], answer: 'B' },
    { type: 'study_card', caption: '无目标题', wordPairs: [{ left: 'one', right: 'two', chinese: '一到二' }] }
  ]
}))
assert.equal(trailingCard.valid, false)
assert.match(trailingCard.errors.join(','), /后面必须有一道题目/)

const duplicatePackage = parseDailyExercisePackage(JSON.stringify({
  version: 1,
  kind: 'daily-exercise-package',
  title: '重复示例',
  items: [
    { type: 'fill', stem: '同一道题', answer: 'A' },
    { type: 'fill', stem: '同一道题', answer: 'B' }
  ]
}))
assert.equal(duplicatePackage.valid, false)
assert.match(duplicatePackage.errors.join(','), /题目重复/)

const packageOf = items => JSON.stringify({ version: 1, kind: 'daily-exercise-package', title: '校验测试', items })
assert.equal(parseDailyExercisePackage(packageOf([{ type: 'study_card', caption: '先观察时间词。' }, { type: 'fill', stem: 'Yesterday I ___ home.', answer: 'went' }])).valid, true)
for (const item of [null, [], 'invalid', { stem: '缺少题型', answer: 'a' }, { type: 'choice', stem: '选项结构错误', options: {}, answer: 'A' }, { type: 'study_card', wordPairs: 'bad' }]) {
  assert.equal(parseDailyExercisePackage(packageOf([item])).valid, false, `Malformed item must not throw or become importable: ${JSON.stringify(item)}`)
}
assert.equal(parseDailyExercisePackage(packageOf([{ type: 'fill', stem: '超量' , answer: 'a' }, ...Array(200).fill({ type: 'study_card', caption: '提示' })])).valid, false)

const firstWrongThenPracticeCorrect = summarizeExerciseAttempts([
  { question_id: 'question-1', is_correct: false, mode: 'practice', attempt_date: '2026-08-16' },
  { question_id: 'question-1', is_correct: true, mode: 'practice', attempt_date: '2026-08-16' }
], '2026-08-16')
assert.equal(firstWrongThenPracticeCorrect.mistakeQuestionIds.has('question-1'), true)
assert.equal(firstWrongThenPracticeCorrect.dueMistakeQuestionIds.has('question-1'), true)
assert.equal(firstWrongThenPracticeCorrect.latestByQuestion.get('question-1').is_correct, true)

const correctedInMistakeSet = summarizeExerciseAttempts([
  { question_id: 'question-1', is_correct: false, mode: 'practice', attempt_date: '2026-08-16' },
  { question_id: 'question-1', is_correct: true, mode: 'mistakes', attempt_date: '2026-08-16' }
], '2026-08-16')
assert.equal(correctedInMistakeSet.mistakeQuestionIds.has('question-1'), true)
assert.equal(correctedInMistakeSet.dueMistakeQuestionIds.has('question-1'), true, 'One correction after an error has not reached 95%')
assert.equal(correctedInMistakeSet.mistakeProgressByQuestion.get('question-1').nextReviewDate, '2026-08-17')
assert.equal(correctedInMistakeSet.mistakeProgressByQuestion.get('question-1').memoryDay, 2)

const extraPracticeBeforeDue = summarizeExerciseAttempts([
  { question_id: 'question-1', is_correct: false, mode: 'practice', attempt_date: '2026-08-16' },
  ...Array.from({ length: 5 }, () => ({ question_id: 'question-1', is_correct: true, mode: 'mistakes', attempt_date: '2026-08-16' }))
], '2026-08-16')
assert.equal(extraPracticeBeforeDue.mistakeQuestionIds.has('question-1'), true)
assert.equal(extraPracticeBeforeDue.dueMistakeQuestionIds.has('question-1'), false)
assert.equal(extraPracticeBeforeDue.mistakeProgressByQuestion.get('question-1').completedReviews, 1)
assert.equal(extraPracticeBeforeDue.mistakeProgressByQuestion.get('question-1').nextReviewDate, '2026-08-17')

const dueTomorrow = summarizeExerciseAttempts([
  { question_id: 'question-1', is_correct: false, mode: 'practice', attempt_date: '2026-08-16' },
  { question_id: 'question-1', is_correct: true, mode: 'mistakes', attempt_date: '2026-08-16' }
], '2026-08-17')
assert.equal(dueTomorrow.dueMistakeQuestionIds.has('question-1'), true)

const completedCurve = summarizeExerciseAttempts([
  { question_id: 'question-1', is_correct: false, mode: 'practice', attempt_date: '2026-08-16' },
  { question_id: 'question-1', is_correct: true, mode: 'mistakes', attempt_date: '2026-08-16' },
  { question_id: 'question-1', is_correct: true, mode: 'mistakes', attempt_date: '2026-08-17' },
  { question_id: 'question-1', is_correct: true, mode: 'mistakes', attempt_date: '2026-08-19' },
  { question_id: 'question-1', is_correct: true, mode: 'mistakes', attempt_date: '2026-08-22' },
  { question_id: 'question-1', is_correct: true, mode: 'mistakes', attempt_date: '2026-08-30' }
], '2026-08-30')
assert.equal(completedCurve.mistakeQuestionIds.has('question-1'), false)

const wrongAgain = summarizeExerciseAttempts([
  { question_id: 'question-1', is_correct: false, mode: 'practice', attempt_date: '2026-08-16' },
  { question_id: 'question-1', is_correct: true, mode: 'mistakes', attempt_date: '2026-08-16' },
  { question_id: 'question-1', is_correct: false, mode: 'mistakes', attempt_date: '2026-08-17' }
], '2026-08-17')
assert.equal(wrongAgain.dueMistakeQuestionIds.has('question-1'), true, 'An incorrect review must remain available today')
assert.equal(wrongAgain.mistakeProgressByQuestion.get('question-1').nextReviewDate, '2026-08-18')
assert.equal(wrongAgain.mistakeProgressByQuestion.get('question-1').reviewNumber, 1)

console.log('Exercise parser tests passed.')
