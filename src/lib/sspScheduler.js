// Lightweight browser-side adaptation of the DHP state update published in
// SSP-MMC-Plus/SSP-MMC/DHP.cpp (KDD 2022《A Stochastic Shortest Path Algorithm
// for Optimizing Spaced Repetition Scheduling》). Each learner-word pair owns
// an independent difficulty and memory half-life.
//
// dhp-web-v2 调参依据（见 https://memodocs.maimemo.com/docs/paper ）：
// - 目标保持率 0.85 → 0.9：与 FSRS/MMX 把稳定性定义为 R=0.9 处间隔的口径对齐，
//   整体复习更靠前，避免"考得太晚"；
// - 间隔上限与现行 FSRS 共用 999 天；这是产品上限，具体间隔由记忆状态推导；
// - 单次答对半衰期增长封顶 2.5 倍：防止一次偶然答对就把单词排到很久以后；
// - 同日重考不走 DHP 增长：间隔效应表明同日重复对长期记忆贡献有限（墨墨开源数据集
//   也会剔除未按计划时间复习的记录），同日重考只安排次日复习。

import { getStudyDate } from '../utils/date.js'
import { WORD_MAX_INTERVAL_DAYS } from './wordMemoryPolicy.js'

export const SSP_ALGORITHM_VERSION = 'dhp-web-v2'
export const SSP_TARGET_RECALL = 0.9
export const SSP_MIN_INTERVAL_DAYS = 1
export const SSP_MAX_INTERVAL_DAYS = WORD_MAX_INTERVAL_DAYS
const MAX_HALFLIFE_DAYS = Math.max(3650, SSP_MAX_INTERVAL_DAYS / -Math.log2(SSP_TARGET_RECALL))
// 单次答对后半衰期最多增长的倍数，避免间隔一步跳得太远。
export const SSP_MAX_HALFLIFE_GROWTH = 2.5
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
  const h = clamp(finite(Number(halflifeDays), 1), 0.2, MAX_HALFLIFE_DAYS)
  const raw = Math.round(-h * Math.log2(SSP_TARGET_RECALL))
  return clamp(raw, SSP_MIN_INTERVAL_DAYS, SSP_MAX_INTERVAL_DAYS)
}

// Enforce only the shared maximum; a future review must not become due just
// because three weeks have passed since its previous answer.
export function effectiveDueDate(nextReviewDate, lastReviewAt, maxDays = SSP_MAX_INTERVAL_DAYS) {
  if (!nextReviewDate) return null
  if (!lastReviewAt) return nextReviewDate
  const last = new Date(lastReviewAt)
  if (Number.isNaN(last.getTime())) return nextReviewDate
  const capped = localDateKey(addLocalDays(last, maxDays))
  return nextReviewDate < capped ? nextReviewDate : capped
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
  const elapsedDays = Math.max(0, (now.getTime() - last.getTime()) / DAY_MS)
  const oldHalflife = clamp(
    finite(Number(previous.halflife_days), calculateInitialHalflife(oldDifficulty)),
    0.2,
    MAX_HALFLIFE_DAYS
  )

  let difficulty = oldDifficulty
  let halflife = oldHalflife
  if (elapsedDays >= 1) {
    const recallProbability = calculateRecallProbability(elapsedDays, oldHalflife)
    const forgetting = clamp(1 - recallProbability, 0.01, 0.99)
    if (correct) {
      const growth = 1 + Math.exp(3.252) *
        (difficulty ** -0.3855) *
        (oldHalflife ** -0.1471) *
        (forgetting ** 0.8214)
      halflife = oldHalflife * Math.min(growth, SSP_MAX_HALFLIFE_GROWTH)
    } else {
      halflife = Math.exp(1.003) *
        (difficulty ** -0.1524) *
        (oldHalflife ** 0.2648) *
        (forgetting ** -0.01736)
      difficulty = clamp(difficulty + 2, 1, 18)
    }
  } else if (!correct) {
    // 同日重考（错词当场重练）：不满足间隔条件，不计入 DHP 增长；
    // 答对保持现有记忆、次日再考，答错按遗忘下调。
    const forgetting = 0.99
    halflife = Math.exp(1.003) *
      (difficulty ** -0.1524) *
      (oldHalflife ** 0.2648) *
      (forgetting ** -0.01736)
    difficulty = clamp(difficulty + 2, 1, 18)
  }

  halflife = clamp(finite(halflife, oldHalflife), 0.2, MAX_HALFLIFE_DAYS)
  // 同日重考固定次日复习；跨天复习才按目标保持率推导间隔。
  const interval = elapsedDays >= 1
    ? calculateNextInterval(halflife)
    : SSP_MIN_INTERVAL_DAYS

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
