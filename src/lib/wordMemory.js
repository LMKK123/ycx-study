import { createEmptyCard, fsrs, generatorParameters, Rating, State } from 'ts-fsrs'
import { addDays, fromKey, toKey, toStudyKey } from '../utils/date.js'
import { WORD_MAX_INTERVAL_DAYS, limitWordReviewInterval } from './wordMemoryPolicy.js'

export const WORD_FSRS_VERSION = 'fsrs-6-scheduled-observations-v4'
export const WORD_FSRS_PARAMETERS = Object.freeze(generatorParameters({
  request_retention: .9, maximum_interval: WORD_MAX_INTERVAL_DAYS, enable_fuzz: false,
  enable_short_term: true, learning_steps: ['1m', '10m'], relearning_steps: ['10m']
}))
export const wordScheduler = fsrs(WORD_FSRS_PARAMETERS)
const DAY_MS = 86400000
const halfLifeFactor = 1 / -Math.log2(.9)
export const memoryAnswerTime = card => card?.last_answer_at || card?.last_review
export const isCurrentWordMemory = card => card?.memory_version === WORD_FSRS_VERSION
const serialize = value => JSON.parse(JSON.stringify(value))
const validTime = value => Number.isFinite(Date.parse(value))

// Keep the native card fields separate from application metadata. In particular,
// never replace the scheduler's minute-based due date with the daily task date.
export function nativeWordCard(saved, now = new Date()) {
  if (!saved || ![0, 1, 2, 3].includes(saved.state) || !validTime(saved.due)
    || (saved.state !== State.New && (!validTime(saved.last_review) || !(saved.stability > 0)))) return null
  const card = createEmptyCard(now)
  for (const key of Object.keys(card)) if (key in saved) card[key] = saved[key]
  card.due = new Date(saved.due)
  card.last_review = saved.last_review ? new Date(saved.last_review) : undefined
  return card
}

export function continueWordMemory(saved, previous, now = new Date()) {
  const card = nativeWordCard(saved, now)
  if (card) return { ...serialize(card), memory_version: WORD_FSRS_VERSION,
    last_answer_at: memoryAnswerTime(saved) || previous?.last_review_at,
    migration_source: saved.migration_source || 'existing-fsrs-card' }
  if (!previous?.last_review_at) return { ...serialize(createEmptyCard(now)), memory_version: WORD_FSRS_VERSION, migration_source: 'new-word' }
  // Only a compatibility seed for incomplete pre-FSRS history; it is explicitly
  // labelled as an approximation, never presented as a measured probability.
  return { ...serialize(createEmptyCard(now)), memory_version: WORD_FSRS_VERSION,
    state: State.Review, stability: Math.max(.001, Number(previous.halflife_days || 1) / halfLifeFactor),
    difficulty: Math.min(10, Math.max(1, String(previous.algorithm_version || '').startsWith('fsrs-')
      ? Number(previous.difficulty || 5) : 1 + (Number(previous.difficulty || 5) - 1) * 9 / 17)),
    reps: Number(previous.review_count || 0), lapses: Number(previous.lapse_count || 0),
    last_review: new Date(previous.last_review_at).toISOString(), last_answer_at: previous.last_review_at,
    due: previous.next_review_date ? new Date(`${previous.next_review_date}T04:00:00`).toISOString() : previous.last_review_at,
    migration_source: 'legacy-snapshot-estimate' }
}

export function scheduleWordMemory(saved, previous = {}, correct, errorsToday = 0, now = new Date()) {
  now = new Date(now)
  const base = continueWordMemory(saved, previous, now)
  const before = nativeWordCard(base, now)
  if (before.last_review && now < before.last_review) throw new Error('不能用未来记忆状态计算过去的作答。')
  const rating = correct ? Rating.Good : Rating.Again
  const firstToday = !previous.last_review_at || toStudyKey(previous.last_review_at) !== toStudyKey(now)
  const independent = before.state === State.New || firstToday || now >= before.due
  const result = independent ? limitWordReviewInterval(wordScheduler.next(before, now, rating), now) : { card: before, log: null }
  const card = { ...serialize(result.card), memory_version: WORD_FSRS_VERSION,
    last_answer_at: now.toISOString(), migration_source: base.migration_source }
  const tomorrow = toKey(addDays(fromKey(toStudyKey(now)), 1))
  const firstLearningDay = !previous.first_learned_at || toStudyKey(previous.first_learned_at) === toStudyKey(now)
  // The existing daily plan still ends when its BKT progress passes. A short
  // learning step left at that point is carried to the next study day.
  const nextDate = errorsToday > 0 || firstLearningDay ? tomorrow
    : [tomorrow, toStudyKey(card.due)].sort().at(-1)
  return { card, rating, state: {
    learner_id: previous.learner_id, word_id: previous.word_id, status: 'review',
    difficulty: card.difficulty,
    // Compatibility projection only: not a percentage or the FSRS forgetting curve.
    halflife_days: card.stability * halfLifeFactor,
    last_review_at: now.toISOString(), next_review_date: nextDate,
    review_count: Number(previous.review_count || 0) + (firstToday ? 1 : 0),
    lapse_count: Number(previous.lapse_count || 0) + (!correct && errorsToday === 1 ? 1 : 0),
    first_learned_at: previous.first_learned_at || now.toISOString(),
    algorithm_version: WORD_FSRS_VERSION, updated_at: now.toISOString()
  }, observation: {
    version: WORD_FSRS_VERSION, library: 'ts-fsrs@5.4.2', parameters: WORD_FSRS_PARAMETERS,
    kind: independent ? 'scheduled' : 'practice', rating,
    reason: independent ? firstToday ? 'first-answer-of-study-day' : 'learning-step-due' : 'before-memory-due',
    elapsed_since_answer_days: previous.last_review_at ? Math.max(0, (now - new Date(previous.last_review_at)) / DAY_MS) : null,
    elapsed_since_memory_review_days: before.last_review ? (now - before.last_review) / DAY_MS : null,
    phase_before: State[before.state], phase_after: State[card.state],
    due_before: before.due.toISOString(), due_after: card.due,
    card_before: serialize(before), fsrs_log: result.log ? serialize(result.log) : null
  } }
}

export function orderedWordLogs(logs = [], { before, resetAt } = {}) {
  const unique = new Map()
  for (const log of logs) {
    if (!validTime(log.answered_at) || typeof log.is_correct !== 'boolean') continue
    if (before && Date.parse(log.answered_at) >= Date.parse(before)) continue
    if (resetAt && Date.parse(log.answered_at) <= Date.parse(resetAt)) continue
    unique.set(log.question_id || log.id, log)
  }
  return [...unique.values()].sort((a, b) => Date.parse(a.answered_at) - Date.parse(b.answered_at)
    || String(a.id || '').localeCompare(String(b.id || '')))
}

// Rebuild a separate memory projection; original answers, old snapshots and
// daily BKT progress are never rewritten by a history replay.
export function replayWordMemory(logs, fallback, options = {}) {
  const ordered = orderedWordLogs(logs, options)
  let previous = ordered[0]?.state_before || (ordered.length ? {} : fallback || {})
  let card = continueWordMemory(previous?.fsrs, previous, ordered[0]?.answered_at || new Date())
  const timeline = []
  let day, errors = 0
  for (const log of ordered) {
    const date = toStudyKey(log.answered_at)
    if (date !== day) { day = date; errors = 0 }
    if (!log.is_correct) errors++
    // New-format logs are the actual scheduling decision, including offline
    // migration seeds. Preserve it when viewing or rebuilding history.
    const recorded = log.state_after
    if (isCurrentWordMemory(recorded?.fsrs) && nativeWordCard(recorded.fsrs)
      && recorded.memory_observation?.version === WORD_FSRS_VERSION
      && Date.parse(memoryAnswerTime(recorded.fsrs)) === Date.parse(log.answered_at)) {
      card = serialize(recorded.fsrs)
      previous = serialize(recorded)
      timeline.push({ log, card, state: previous, observation: serialize(recorded.memory_observation) })
      continue
    }
    const result = scheduleWordMemory(card, { ...previous, learner_id: log.learner_id, word_id: log.word_id }, log.is_correct, errors, log.answered_at)
    card = { ...result.card, migration_source: ordered[0]?.state_before?.last_review_at ? 'history-with-legacy-seed' : 'answer-history' }
    previous = result.state
    timeline.push({ log, card, state: previous, observation: result.observation })
  }
  return { card, state: previous, timeline, count: ordered.length }
}

export function wordMemoryMetrics(saved, at = new Date()) {
  const card = nativeWordCard(saved, at)
  if (!card || card.state === State.New) return { phase: 'New', label: saved ? '待恢复记忆记录' : '未学习', stabilityDays: null, recall: null }
  const phase = State[card.state]
  const labels = { Learning: '学习中', Review: '复习中', Relearning: '重新学习' }
  // Learning/relearning are short steps, so show their phase rather than a
  // potentially misleading "100%" immediately after feedback.
  const recall = card.state === State.Review ? wordScheduler.get_retrievability(card, at, false) : null
  return { phase, label: labels[phase], stabilityDays: card.stability, recall, due: card.due.toISOString(), source: saved.migration_source }
}

export function formatStability(days) {
  if (days == null) return '暂无估计'
  if (days < 1 / 24) return `${Math.max(1, Math.round(days * 1440))} 分钟`
  if (days < 1) return `${Number((days * 24).toFixed(1))} 小时`
  return `${Number(days.toFixed(1))} 天`
}
