import { toStudyKey } from '../utils/date.js'
import { exerciseDayProgress } from './exerciseKnowledge.js'

export const EXERCISE_MEMORY_DAYS = [1, 2, 4, 7, 15]

export function newExerciseIds(questions, attempts, date) {
  const firstAttempts = new Map()
  for (const attempt of attempts) {
    if (!firstAttempts.has(attempt.question_id)) firstAttempts.set(attempt.question_id, attempt)
  }
  return new Set(questions.filter(question => {
    const first = firstAttempts.get(question.id)
    // Keep today's first practice visible after answering, including wrong answers.
    return !first || (attemptDateKey(first) === date && first.mode === 'practice')
  }).map(question => question.id))
}

const REVIEW_GAPS = [0, 1, 2, 3, 8]

function validDateKey(value) {
  const key = String(value || '')
  return /^\d{4}-\d{2}-\d{2}$/.test(key) ? key : null
}

function attemptDateKey(attempt, fallbackDateKey) {
  return validDateKey(attempt?.attempt_date) ||
    (attempt?.answered_at && Number.isFinite(new Date(attempt.answered_at).getTime()) ? toStudyKey(attempt.answered_at) : null) ||
    validDateKey(fallbackDateKey)
}

function addDateKeyDays(dateKey, days) {
  if (!dateKey) return null
  const [year, month, day] = dateKey.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day + days))
  return date.toISOString().slice(0, 10)
}

export function summarizeExerciseAttempts(attempts = [], dateKey = null, questions = []) {
  const latestByQuestion = new Map()
  const mistakeQuestionIds = new Set()
  const dueMistakeQuestionIds = new Set()
  const mistakeProgressByQuestion = new Map()
  const stateByQuestion = new Map()
  const reviewedToday = new Set()
  const reviewDates = new Set()
  const dayProgress = exerciseDayProgress(attempts, dateKey, questions)

  attempts.forEach((attempt) => {
    const questionId = attempt?.question_id
    if (!questionId) return

    latestByQuestion.set(questionId, attempt)
    const reviewDate = attemptDateKey(attempt, dateKey)
    const isReview = ['mistakes', 'daily_review'].includes(attempt.mode)
    if (isReview && reviewDate === dateKey && dayProgress.get(questionId)?.passed) reviewedToday.add(questionId)
    if (attempt.is_correct === false) {
      stateByQuestion.set(questionId, {
        completedReviews: 0,
        nextReviewDate: addDateKeyDays(reviewDate, isReview ? 1 : 0)
      })
    } else if (attempt.is_correct === true && ['mistakes', 'daily_review'].includes(attempt.mode)) {
      if (reviewDates.has(`${questionId}:${reviewDate}`)) return
      reviewDates.add(`${questionId}:${reviewDate}`)
      const state = stateByQuestion.get(questionId)
      if (!state) return
      // Extra practice before the due date must not skip memory-curve stages.
      if (reviewDate && state.nextReviewDate && reviewDate < state.nextReviewDate) return
      const completedReviews = state.completedReviews + 1
      if (completedReviews >= EXERCISE_MEMORY_DAYS.length) {
        stateByQuestion.delete(questionId)
        return
      }
      stateByQuestion.set(questionId, {
        completedReviews,
        nextReviewDate: addDateKeyDays(
          attemptDateKey(attempt, dateKey),
          REVIEW_GAPS[completedReviews]
        )
      })
    }
  })

  stateByQuestion.forEach((state, questionId) => {
    const reviewNumber = state.completedReviews + 1
    const progress = dayProgress.get(questionId)
    const due = !progress?.passed && (!dateKey || !state.nextReviewDate || state.nextReviewDate <= dateKey || progress?.attempts > 0)
    mistakeQuestionIds.add(questionId)
    if (due) dueMistakeQuestionIds.add(questionId)
    mistakeProgressByQuestion.set(questionId, {
      completedReviews: state.completedReviews,
      reviewNumber,
      totalReviews: EXERCISE_MEMORY_DAYS.length,
      memoryDay: EXERCISE_MEMORY_DAYS[state.completedReviews],
      nextReviewDate: state.nextReviewDate,
      due
    })
  })

  return {
    latestByQuestion,
    reviewedToday,
    mistakeQuestionIds,
    dueMistakeQuestionIds,
    mistakeProgressByQuestion
  }
}
