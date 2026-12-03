import { toKey, toStudyKey } from '../utils/date.js'
import { isExerciseDeferred } from './exerciseSchedule.js'

export const DAILY_WORD_TARGET = 55
export const WORD_GROUP_SIZE = 11
export const WORD_PLAN_POLICY = 'familiarity-first-fill-55-v2'
export const GROUPED_WORD_PLAN_POLICY = 'review-first-configured-total-v3'
export const DEFAULT_WORD_PLAN_SETTINGS = { newGroups: 2, reviewGroups: 3 }
export const MAX_WORD_GROUPS = 5

export function normalizeWordPlanSettings(settings) {
  const count = (value, fallback) => value == null || value === '' || !Number.isFinite(Number(value))
    ? fallback : Math.max(0, Math.min(MAX_WORD_GROUPS, Math.floor(Number(value))))
  return {
    newGroups: count(settings?.newGroups, DEFAULT_WORD_PLAN_SETTINGS.newGroups),
    reviewGroups: count(settings?.reviewGroups, DEFAULT_WORD_PLAN_SETTINGS.reviewGroups)
  }
}

export function wordPlanSettingsKey(settings) {
  if (!settings) return null
  const { newGroups, reviewGroups } = normalizeWordPlanSettings(settings)
  return `${newGroups}:${reviewGroups}`
}

export function wordPlanTarget(settings) {
  const { newGroups, reviewGroups } = normalizeWordPlanSettings(settings)
  return (newGroups + reviewGroups) * WORD_GROUP_SIZE
}

export function makeGroupedWordPlan(newWords, dueWords, settings, earlier = { ids: [], newIds: [] }, light = false) {
  const normalized = normalizeWordPlanSettings(settings)
  const newLimit = normalized.newGroups * WORD_GROUP_SIZE
  const reviewLimit = normalized.reviewGroups * WORD_GROUP_SIZE
  const ids = [...new Set(earlier.ids)]
  const existing = new Set(ids)
  const earlierNew = new Set(earlier.newIds.filter(id => existing.has(id)))
  const configuredTarget = wordPlanTarget(settings)
  const target = light ? Math.min(WORD_GROUP_SIZE, configuredTarget) : configuredTarget
  const remaining = Math.max(0, target - existing.size)
  const reviewQueue = [...new Map(dueWords.map(word => [word.id, word])).values()]
    .filter(word => !existing.has(word.id))
  const reviewIds = new Set([...existing, ...reviewQueue.map(word => word.id)])
  const newQueue = [...new Map(newWords.map(word => [word.id, word])).values()]
    .filter(word => !reviewIds.has(word.id))
  // The configured sum is the total daily budget. Due reviews take priority;
  // fresh words only fill the gap. Preserved work already consumes the budget.
  const reviewCount = Math.min(remaining, reviewQueue.length)
  const newCount = Math.min(remaining - reviewCount, newQueue.length)
  const review = reviewQueue.slice(0, reviewCount)
  const fresh = newQueue.slice(0, newCount)
  return {
    ids: [...ids, ...review.map(word => word.id), ...fresh.map(word => word.id)],
    newIds: [...earlierNew, ...fresh.map(word => word.id)],
    target, newLimit, reviewLimit, settingsKey: wordPlanSettingsKey(settings),
    groups: [], policy: GROUPED_WORD_PLAN_POLICY, createdAt: new Date().toISOString(), ...(light ? { light: true } : {})
  }
}

// Preserve started group positions and every attempted word while changing the
// remaining work today. Old sessions and answer records remain in the profile.
export function reconcileGroupedWordPlan(plan, newWords, dueWords, settings, attemptedIds = [], light = false) {
  const oldIds = plan?.ids || []
  const groups = plan?.groups || []
  const lastStarted = groups.reduce((last, id, index) => id ? index : last, -1)
  const target = light ? Math.min(WORD_GROUP_SIZE, wordPlanTarget(settings)) : wordPlanTarget(settings)
  const startedLimit = Math.min(target, (lastStarted + 1) * WORD_GROUP_SIZE)
  const keep = new Set([...oldIds.slice(0, startedLimit), ...attemptedIds])
  const ids = [...new Set([...oldIds.filter(id => keep.has(id)), ...attemptedIds])]
  const oldNew = new Set(plan?.newIds || [])
  const proposed = makeGroupedWordPlan(newWords, dueWords, settings, { ids, newIds: ids.filter(id => oldNew.has(id)) }, light)
  proposed.groups = [...groups]
  for (let index = 0; index < proposed.groups.length; index++) {
    const start = index * WORD_GROUP_SIZE
    if (oldIds.slice(start, start + WORD_GROUP_SIZE).join('\0') !== proposed.ids.slice(start, start + WORD_GROUP_SIZE).join('\0')) proposed.groups[index] = null
  }
  proposed.groups.length = Math.min(proposed.groups.length, Math.ceil(proposed.ids.length / WORD_GROUP_SIZE))
  return proposed
}
export const EXERCISE_DAILY_TARGET = 5

export function selectExerciseRound(questions) {
  const selected = []
  let cost = 0
  for (const question of questions) {
    const weight = String(question.stem || '').length > 160 ? 2 : 1
    if (selected.length && cost + weight > EXERCISE_DAILY_TARGET) break
    selected.push(question); cost += weight
    if (cost >= EXERCISE_DAILY_TARGET) break
  }
  return selected
}

// Keep the original daily round, but include exercises added during this study
// day or calendar day. A midnight import must remain available after the 04:00
// study-day rollover. Older backlog must not become another required round.
export function reconcileExercisePlan(plan, queue, date, deferrals = {}, carriedIds = []) {
  const carried = new Set(carriedIds)
  const excluded = new Set([
    ...Object.keys(deferrals).filter(id => isExerciseDeferred(deferrals[id], date)),
    ...queue.filter(item => item.archived || (item.dailyEligible === false && !carried.has(item.id))).map(item => item.id)
  ])
  const questions = queue.filter(item => item.itemType === 'question' && !excluded.has(item.id))
  const ids = new Set((plan?.ids || []).filter(id => !excluded.has(id)))
  if (!ids.size && !plan?.selectionFrozen) selectExerciseRound(questions).forEach(question => ids.add(question.id))
  for (const question of questions) {
    if (carried.has(question.id) || (question.createdAt && (
      toStudyKey(question.createdAt) === date || toKey(new Date(question.createdAt)) === date
    ))) ids.add(question.id)
  }
  const refreshed = new Set(queue.filter(item => item.itemType === 'question').map(item => item.id))
  const items = new Map((plan?.items || []).filter(item => (
    item.itemType === 'question' ? ids.has(item.id) : ids.has(item.targetQuestionId) && !refreshed.has(item.targetQuestionId)
  )).map(item => [item.id, item]))
  for (const item of queue) {
    if (ids.has(item.id) || ids.has(item.targetQuestionId)) items.set(item.id, item)
  }
  return {
    ...plan,
    ids: [...ids],
    items: orderExerciseItems([...ids], [...items.values()])
  }
}

export function orderExerciseItems(ids, items) {
  const questions = new Map(items.filter(item => item.itemType === 'question').map(item => [item.id, item]))
  return ids.flatMap(id => [
    ...items.filter(item => item.itemType === 'study_card' && item.targetQuestionId === id)
      .sort((a, b) => (a.sourceOrder || 0) - (b.sourceOrder || 0)),
    questions.get(id)
  ].filter(Boolean))
}

// Freeze the selection, not the memory dates: unfinished words remain due tomorrow.
export function needsWordPlanRefresh(plan, answeredIds = [], settings = null) {
  if (!plan) return true
  // Oversized plans (legacy rows or an unbounded candidate RPC) must be
  // reconciled down to the configured daily budget, keeping finished work.
  const ceiling = settings ? wordPlanTarget(settings) : DAILY_WORD_TARGET
  const oversized = (plan.ids?.length || 0) > ceiling
  if (settings) return oversized || plan.policy !== GROUPED_WORD_PLAN_POLICY || plan.settingsKey !== wordPlanSettingsKey(settings)
  if (oversized) return true
  if (plan?.groups?.some(Boolean) || answeredIds.length) return false
  if (!plan.ids?.length) return true
  return plan.policy !== WORD_PLAN_POLICY
}

export function makeWordPlan(newWords, dueWords, target = DAILY_WORD_TARGET) {
  const limit = Math.max(1, Math.min(DAILY_WORD_TARGET, Number(target) || DAILY_WORD_TARGET))
  const review = [...new Map(dueWords.map(word => [word.id, word])).values()].slice(0, limit)
  const reviewIds = new Set(review.map(word => word.id))
  const fresh = [...new Map(newWords.map(word => [word.id, word])).values()]
    .filter(word => !reviewIds.has(word.id)).slice(0, limit - review.length)
  // Due reviews take priority; new words fill the remaining daily places.
  const ids = [...review, ...fresh].map(word => word.id)
  return { ids, newIds: fresh.map(word => word.id), target: limit, groups: [], policy: WORD_PLAN_POLICY, createdAt: new Date().toISOString() }
}

// An undersupplied, completed day may gain new words or due reviews. Keep the
// finished words and the daily total-word target; never change an active round.
export function supplementCompletedWordPlan(plan, newWords, answeredIds = [], dueWords = []) {
  const grouped = plan?.policy === GROUPED_WORD_PLAN_POLICY
  if (!plan || plan.light || (plan.ids?.length ? !planProgress(plan, answeredIds).complete : !grouped)) return plan
  const remaining = (plan.target ?? DAILY_WORD_TARGET) - plan.ids.length
  if (remaining <= 0) return plan
  const existing = new Set([...plan.ids, ...answeredIds])
  // A configured target may exceed the legacy makeWordPlan 55-word ceiling.
  // Fill this plan's remaining budget directly, preserving review priority.
  const review = [...new Set(dueWords.map(word => word.id))].filter(id => !existing.has(id)).slice(0, remaining)
  const reviewIds = new Set(review)
  const fresh = [...new Set(newWords.map(word => word.id))].filter(id => !existing.has(id) && !reviewIds.has(id)).slice(0, remaining - review.length)
  const added = [...review, ...fresh]
  if (!added.length) return plan
  // A completed short group has no questions for its new members. Retain the
  // old session as history, but create a new session for the added words.
  const groups = [...(plan.groups || [])]
  groups.length = Math.min(groups.length, Math.floor(plan.ids.length / WORD_GROUP_SIZE))
  return { ...plan, ids: [...plan.ids, ...added], newIds: [...(plan.newIds || []), ...fresh], groups }
}

export function planProgress(plan, answeredIds) {
  const done = new Set(answeredIds)
  const total = plan?.ids?.length || 0
  const completed = (plan?.ids || []).filter(id => done.has(id)).length
  return { total, completed, remaining: total - completed, complete: total > 0 && completed === total }
}

export function canRetryWord(questions, wordId) {
  const answered = questions.filter(q => q.wordId === wordId && q.selectedIndex != null)
  return answered.length < 3 && answered.at(-1)?.isCorrect === false
}

export function spellingMatches(answer, expected) {
  const normalize = value => String(value).trim().normalize('NFKC').toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' ')
  return normalize(answer) === normalize(expected)
}
