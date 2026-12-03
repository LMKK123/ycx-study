import { toStudyKey } from '../utils/date.js'

// BKT evidence/learning updates with a time-based forgetting transition.
// These are initial, unfitted product parameters, not fitted research results.
export const WORD_KNOWLEDGE_VERSION = 'bkt-forgetting-v1'
export const WORD_DAY_PASS_RULE = 'recognition-only-review-first-correct-v2'
export const WORD_KNOWLEDGE_PARAMETERS = Object.freeze({
  initial: .2, guess: .25, slip: .1, learn: .1, forgetPerDay: .2, passThreshold: .95,
  parameterVersion: 'initial-unfitted-v1'
})

const probability = p => Math.max(1e-9, Math.min(1 - 1e-9, Number(p)))
export function studyDaysBetween(earlier, later) {
  const date = key => Date.UTC(...key.split('-').map((value, n) => Number(value) - (n === 1 ? 1 : 0)))
  return Math.max(0, Math.round((date(later) - date(earlier)) / 86400000))
}
export function forgetWordKnowledge(knowledge, date, parameters = WORD_KNOWLEDGE_PARAMETERS) {
  if (!knowledge?.lastStudyDate) return parameters.initial
  const days = studyDaysBetween(knowledge.lastStudyDate, date)
  return probability(knowledge.prior * (1 - parameters.forgetPerDay) ** days)
}
export function observeWordKnowledge(prior, correct, parameters = WORD_KNOWLEDGE_PARAMETERS) {
  const p = probability(prior)
  const { guess, slip, learn } = parameters
  const numerator = p * (correct ? 1 - slip : slip)
  const posterior = numerator / (numerator + (1 - p) * (correct ? guess : 1 - guess))
  return { posterior, prior: posterior + (1 - posterior) * learn }
}

// Bootstrap old records from observable responses, never from the old 0–100
// points or FSRS recall probability. No mastery is invented by migration.
export function wordKnowledgeBeforeDay(state, wordId, date, parameters = WORD_KNOWLEDGE_PARAMETERS) {
  const saved = state?.wordKnowledge?.[wordId]
  if (saved?.lastStudyDate < date) return forgetWordKnowledge(saved, date, parameters)
  let knowledge
  const resetAt = state?.wordKnowledgeResetAt?.[wordId]
  for (const [dayKey, day] of Object.entries(state?.days || {}).filter(([key]) => key < date).sort(([a], [b]) => a.localeCompare(b))) {
    const progress = day.wordProgress?.[wordId]
    if (progress?.version === WORD_KNOWLEDGE_VERSION) {
      if (resetAt && (!progress.lastAnsweredAt || progress.lastAnsweredAt <= resetAt)) continue
      knowledge = { prior: progress.prior, lastStudyDate: dayKey }
      continue
    }
    const event = day.wordResults?.[wordId]
    if (!event) continue
    if (resetAt && event.log.answered_at <= resetAt) continue
    const events = Object.values(day.wordEvents || {}).filter(e => e.log.word_id === wordId).sort((a,b) => a.log.answered_at.localeCompare(b.log.answered_at))
    const formal = (events[0] || event).log.state_after
    if (typeof formal?.first_correct !== 'boolean' || typeof formal?.second_correct !== 'boolean') continue
    let prior = forgetWordKnowledge(knowledge, dayKey, parameters)
    for (const correct of [formal.first_correct, formal.second_correct]) prior = observeWordKnowledge(prior, correct, parameters).prior
    const retries = Object.values(day.wordRetryQuestions || {}).filter(q => q.wordId === wordId && day.wordAnswers?.[q.id])
      .sort((a,b) => a.position - b.position)
    for (const q of retries) prior = observeWordKnowledge(prior, day.wordAnswers[q.id].isCorrect, parameters).prior
    knowledge = { prior, lastStudyDate: dayKey }
  }
  return forgetWordKnowledge(knowledge, date, parameters)
}

export function wordSeenBeforeDay(state, wordId, date, legacy) {
  const resetAt = state?.wordKnowledgeResetAt?.[wordId]
  const valid = timestamp => timestamp && (!resetAt || timestamp > resetAt)
  const earlier = timestamp => valid(timestamp) && Number.isFinite(Date.parse(timestamp)) && toStudyKey(timestamp) < date
  const knowledge = state?.wordKnowledge?.[wordId]
  if (knowledge?.lastStudyDate < date && (!resetAt || valid(knowledge.lastAnsweredAt))) return true
  if (earlier(state?.wordMemory?.[wordId]?.last_review)) return true
  if (earlier(legacy?.first_learned_at) || earlier(legacy?.last_review_at)) return true
  return Object.entries(state?.days || {}).some(([key, day]) => {
    if (key >= date) return false
    const progress = day.wordProgress?.[wordId]
    if (progress?.attempts > 0 && (!resetAt || valid(progress.lastAnsweredAt))) return true
    if (Object.values(day.wordAnswers || {}).some(a => a.wordId === wordId && a.selectedIndex != null && (!resetAt || valid(a.answeredAt)))) return true
    const event = day.wordResults?.[wordId]
    return !!event && (!resetAt || valid(event.log?.answered_at || event.state?.last_review_at))
  })
}

export function initialWordDayProgress(state, wordId, date, parameters = WORD_KNOWLEDGE_PARAMETERS, legacy) {
  const prior = wordKnowledgeBeforeDay(state, wordId, date, parameters)
  return { version: WORD_KNOWLEDGE_VERSION, passRule: WORD_DAY_PASS_RULE, reviewDay: wordSeenBeforeDay(state, wordId, date, legacy),
    parameters: { ...parameters }, initialPrior: prior,
    posterior: prior, prior, score: prior * 100, errors: 0, attempts: 0, firstSeen: false, secondSeen: false, passed: false }
}

export function observeWordDay(progress, correct, cloze) {
  // Daily progress rewards correct answers; errors still count for review.
  const observed = correct ? observeWordKnowledge(progress.prior, true, progress.parameters)
    : { posterior: progress.posterior, prior: progress.prior }
  return { ...progress, ...observed, score: correct ? observed.posterior * 100 : progress.score,
    errors: progress.errors + (correct ? 0 : 1), attempts: progress.attempts + 1,
    firstSeen: progress.firstSeen || !cloze, secondSeen: progress.secondSeen || cloze,
    passed: progress.passed || (!!correct && ((progress.reviewDay && progress.attempts === 0)
      || observed.posterior >= progress.parameters.passThreshold)) }
}
