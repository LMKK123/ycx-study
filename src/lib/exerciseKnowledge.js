import { WORD_KNOWLEDGE_PARAMETERS, forgetWordKnowledge, observeWordKnowledge } from './wordKnowledge.js'
import { toStudyKey } from '../utils/date.js'
import { isTextExercise, isChoiceExercise } from './exerciseTypes.js'

export const EXERCISE_KNOWLEDGE_VERSION = 'bkt-first-correct-v1'
export const EXERCISE_PASS_THRESHOLD = .95

export function exerciseParameters(question) {
  return { ...WORD_KNOWLEDGE_PARAMETERS, guess: isTextExercise(question) ? 0 : 1 / Math.max(2, question?.options?.length || 4) }
}

export function initialExerciseProgress(prior = WORD_KNOWLEDGE_PARAMETERS.initial, parameters = WORD_KNOWLEDGE_PARAMETERS) {
  return { version: EXERCISE_KNOWLEDGE_VERSION, parameters, prior, posterior: prior,
    score: prior * 100, attempts: 0, errors: 0, passed: false, firstCorrect: false }
}

export function observeExerciseDay(progress, correct) {
  const observed = correct ? observeWordKnowledge(progress.prior, true, progress.parameters)
    : { posterior: progress.posterior, prior: progress.prior }
  const firstCorrect = progress.attempts === 0 ? correct : progress.firstCorrect
  return { ...progress, ...observed, score: correct ? observed.posterior * 100 : progress.score,
    attempts: progress.attempts + 1, errors: progress.errors + (correct ? 0 : 1), firstCorrect,
    passed: progress.passed || (!!correct && (progress.attempts === 0 || observed.posterior >= EXERCISE_PASS_THRESHOLD)) }
}

// Rebuild from immutable responses so refreshes and other devices agree without
// a second state write. Old daily records are valid observations too.
export function exerciseDayProgress(attempts = [], date, questions = []) {
  const questionById = new Map(questions.map(q => [q.id, q]))
  const daily = new Map(), knowledge = new Map(), seen = new Set()
  const ordered = attempts.map((a, index) => ({ ...a, date: a.attempt_date || (a.answered_at ? toStudyKey(a.answered_at) : date), index }))
    .filter(a => a.date <= date)
    .sort((a, b) => a.date.localeCompare(b.date) || String(a.answered_at || '').localeCompare(String(b.answered_at || '')) || a.index - b.index)
  for (const attempt of ordered) {
    if (!attempt.question_id || typeof attempt.is_correct !== 'boolean' || (attempt.id && seen.has(attempt.id))) continue
    if (attempt.id) seen.add(attempt.id)
    const id = attempt.question_id, parameters = exerciseParameters(questionById.get(id))
    const saved = knowledge.get(id)
    const previous = saved?.date === attempt.date ? saved.progress
      : initialExerciseProgress(forgetWordKnowledge(saved && { prior: saved.progress.prior, lastStudyDate: saved.date }, attempt.date, parameters), parameters)
    const progress = observeExerciseDay(previous, attempt.is_correct)
    if (questionById.get(id)?.questionType === 'translation' && attempt.is_correct) progress.passed = true
    knowledge.set(id, { date: attempt.date, progress })
    if (attempt.date === date) daily.set(id, progress)
  }
  for (const question of questions) {
    if (daily.has(question.id)) continue
    const saved = knowledge.get(question.id), parameters = exerciseParameters(question)
    daily.set(question.id, initialExerciseProgress(forgetWordKnowledge(saved && { prior: saved.progress.prior, lastStudyDate: saved.date }, date, parameters), parameters))
  }
  return daily
}

// Keep canonical indices for persistence and reports, even for duplicate labels.
export function prepareExerciseAttempt(question, random = Math.random) {
  if (question.optionOrder && isChoiceExercise(question)) {
    question = { ...question, options: question.optionOrder.map((_, i) => question.options[question.optionOrder.indexOf(i)]),
      correctIndex: question.questionType === 'fill' ? question.correctIndex : question.optionOrder[question.correctIndex] }
  }
  const indices = (question.options || []).map((_, index) => index)
  if (isChoiceExercise(question)) {
    for (let i = indices.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1))
      ;[indices[i], indices[j]] = [indices[j], indices[i]]
    }
  }
  return { ...question, attemptId: `exercise-${crypto.randomUUID()}`,
    optionOrder: indices, options: indices.map(i => question.options[i]),
    correctIndex: isChoiceExercise(question) ? indices.indexOf(question.correctIndex) : question.correctIndex }
}
