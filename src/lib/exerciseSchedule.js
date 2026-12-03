import { exerciseDayProgress } from './exerciseKnowledge.js'
import { toStudyKey } from '../utils/date.js'

export function isExerciseDeferred(deferral, date) {
  return !!deferral && deferral.fromDate <= date && date < deferral.toDate
}

// An assignment carried forward stays due until it passes on a later study day.
// Keep answer history intact: postponing is a scheduling change only.
export function pendingExerciseDeferrals(deferrals = {}, date, attempts = [], questions = [], includeCompleted = false) {
  const due = Object.entries(deferrals).filter(([, entry]) => entry.toDate <= date)
  if (!due.length) return []
  const ids = new Set(due.map(([id]) => id))
  const relevant = attempts.filter(attempt => ids.has(attempt.question_id))
  const passed = new Map()
  for (const day of new Set(relevant.map(a => a.attempt_date || (a.answered_at ? toStudyKey(a.answered_at) : date)).filter(day => day && day <= date))) {
    for (const [id, progress] of exerciseDayProgress(relevant, day, questions)) {
      if (progress.passed && (!passed.has(id) || passed.get(id) < day)) passed.set(id, day)
    }
  }
  return due.filter(([id, entry]) => !(passed.get(id) >= entry.toDate) || (includeCompleted && passed.get(id) === date))
    .map(([id, entry]) => ({ ...entry, questionId: id }))
}
