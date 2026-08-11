// Lightweight browser-side adaptation of the DHP state update published in
// SSP-MMC-Plus/SSP-MMC/DHP.cpp. Each learner-word pair owns an independent
// difficulty and memory half-life.

import { getStudyDate } from '../utils/date.js'

export const SSP_ALGORITHM_VERSION = 'dhp-web-v1'
export const SSP_TARGET_RECALL = 0.85
export const SSP_MIN_INTERVAL_DAYS = 1
export const SSP_MAX_INTERVAL_DAYS = 60
export const SSP_INITIAL_DIFFICULTY = 5

const DAY_MS = 86400000

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value))
}

function finite(value, fallback) {
  return Number.isFinite(value) ? value : fallback
}

function localDateKey(date) {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function addLocalDays(date, days) {
  const next = new Date(date)
  next.setHours(12, 0, 0, 0)
  next.setDate(next.getDate() + days)
  return next
}

export function calculateInitialHalflife(difficulty = SSP_INITIAL_DIFFICULTY) {
  const d = clamp(finite(Number(difficulty), SSP_INITIAL_DIFFICULTY), 1, 18)
  const initialRecall = Math.max(0.925 - 0.05 * d, 0.025)
  return -1 / Math.log2(initialRecall)
}

export function calculateRecallProbability(elapsedDays, halflifeDays) {
  const h = clamp(finite(Number(halflifeDays), 1), 0.2, 3650)
  const elapsed = Math.max(0, finite(Number(elapsedDays), 0))
  return clamp(2 ** (-elapsed / h), 0.01, 0.99)
}

export function calculateNextInterval(halflifeDays) {
  const h = clamp(finite(Number(halflifeDays), 1), 0.2, 3650)
  const raw = Math.round(-h * Math.log2(SSP_TARGET_RECALL))
  return clamp(raw, SSP_MIN_INTERVAL_DAYS, SSP_MAX_INTERVAL_DAYS)
}

export function updateWordMemory(previous, correct, answeredAt = new Date()) {
  const now = answeredAt instanceof Date ? answeredAt : new Date(answeredAt)
  const studyDate = getStudyDate(now)
  const oldDifficulty = clamp(
    finite(Number(previous?.difficulty), SSP_INITIAL_DIFFICULTY),
    1,
    18
  )

  // A missing state is the learner's first independent answer. The original
  // DHP code initializes half-life at interval zero; we additionally raise the
  // starting difficulty after a first-attempt miss.
  if (!previous?.last_review_at) {
    const difficulty = correct ? oldDifficulty : clamp(oldDifficulty + 2, 1, 18)
    const halflife = calculateInitialHalflife(difficulty)
    const interval = SSP_MIN_INTERVAL_DAYS
    return {
      learner_id: previous?.learner_id || 'default',
      word_id: previous?.word_id,
      status: 'review',
      difficulty,
      halflife_days: Number(halflife.toFixed(6)),
      last_review_at: now.toISOString(),
      next_review_date: localDateKey(addLocalDays(studyDate, interval)),
      review_count: 1,
      lapse_count: correct ? 0 : 1,
      first_learned_at: previous?.first_learned_at || now.toISOString(),
      algorithm_version: SSP_ALGORITHM_VERSION,
      updated_at: now.toISOString()
    }
  }

  const last = new Date(previous.last_review_at)
  const elapsedDays = Math.max(1, (now.getTime() - last.getTime()) / DAY_MS)
  const oldHalflife = clamp(
    finite(Number(previous.halflife_days), calculateInitialHalflife(oldDifficulty)),
    0.2,
    3650
  )
  const recallProbability = calculateRecallProbability(elapsedDays, oldHalflife)
  const forgetting = clamp(1 - recallProbability, 0.01, 0.99)

  let difficulty = oldDifficulty
  let halflife
  if (correct) {
    halflife = oldHalflife * (
      1 + Math.exp(3.252) *
      (difficulty ** -0.3855) *
      (oldHalflife ** -0.1471) *
      (forgetting ** 0.8214)
    )
  } else {
    halflife = Math.exp(1.003) *
      (difficulty ** -0.1524) *
      (oldHalflife ** 0.2648) *
      (forgetting ** -0.01736)
    difficulty = clamp(difficulty + 2, 1, 18)
  }

  halflife = clamp(finite(halflife, oldHalflife), 0.2, 3650)
  const interval = calculateNextInterval(halflife)

  return {
    learner_id: previous.learner_id || 'default',
    word_id: previous.word_id,
    status: 'review',
    difficulty,
    halflife_days: Number(halflife.toFixed(6)),
    last_review_at: now.toISOString(),
    next_review_date: localDateKey(addLocalDays(studyDate, interval)),
    review_count: Number(previous.review_count || 0) + 1,
    lapse_count: Number(previous.lapse_count || 0) + (correct ? 0 : 1),
    first_learned_at: previous.first_learned_at || now.toISOString(),
    algorithm_version: SSP_ALGORITHM_VERSION,
    updated_at: now.toISOString()
  }
}
