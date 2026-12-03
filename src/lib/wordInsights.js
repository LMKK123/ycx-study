import { addDays, fromKey, toKey, toStudyKey } from '../utils/date.js'
import { continueWordMemory, isCurrentWordMemory, memoryAnswerTime, replayWordMemory, wordMemoryMetrics } from './wordMemory.js'
import { passedWordIds } from './dailyWordPractice.js'

export function accuracyTone(rate) {
  return rate == null ? 'empty' : rate > 80 ? 'green' : rate >= 50 ? 'blue' : 'red'
}

export function buildWordActivity(states, logs, todayKey, savedDays = {}) {
  const studied = new Set()
  const activity = new Map()
  for (const log of logs) {
    if (!log.word_id || !log.review_date || log.review_date > todayKey) continue
    studied.add(log.word_id)
    const day = activity.get(log.review_date) || { ids: new Set(), passed: new Set() }
    day.ids.add(log.word_id)
    if (log.state_after?.bkt?.passed === true || log.state_after?.daily_score >= 95) day.passed.add(log.word_id)
    activity.set(log.review_date, day)
  }
  for (const state of states) {
    if (state.word_id && state.last_review_at && toStudyKey(state.last_review_at) <= todayKey) studied.add(state.word_id)
  }
  for (const [date, day] of Object.entries(savedDays)) {
    if (date > todayKey) continue
    for (const id of Object.keys(day.wordResults || {})) studied.add(id)
    for (const [id, progress] of Object.entries(day.wordProgress || {})) {
      if (progress.attempts > 0 || progress.passed) studied.add(id)
    }
  }
  const first = fromKey(`${todayKey.slice(0, 7)}-01`)
  const length = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate()
  const month = Array.from({ length }, (_, index) => {
    const date = toKey(addDays(first, index))
    const future = date > todayKey
    const day = future ? null : savedDays[date]
    const observed = future ? null : activity.get(date)
    const plan = [...new Set(day?.wordPlan?.ids || [])]
    const passed = new Set(passedWordIds(day, [...(observed?.passed || [])]))
    const completed = plan.length ? plan.filter(id => passed.has(id)).length : passed.size
    const count = new Set([...(observed?.ids || []), ...Object.keys(day?.wordResults || {}),
      ...Object.entries(day?.wordProgress || {}).filter(([, progress]) => progress.attempts > 0 || progress.passed).map(([id]) => id)]).size
    const complete = plan.length > 0 && completed === plan.length
    const ratio = plan.length ? completed / plan.length : 0
    const level = complete ? 4 : !count ? 0 : ratio >= .66 ? 3 : ratio >= .33 ? 2 : 1
    return { date, count, completed, total: plan.length, complete, future, level }
  })
  return { learnedCount: studied.size, month }
}

// A stable strength score based on memory half-life. Unlike predicted recall,
// it does not fall just because a day has passed without a review.
export function wordFamiliarity(state) {
  if (!state?.last_review_at || !Number(state.review_count)) return 0
  const halfLife = Math.max(0, Number(state.halflife_days) || 0)
  return Math.min(100, Math.round(1000 * Math.log1p(halfLife) / Math.log1p(30)) / 10)
}

export function compareWordDays(words, states, logs, selectedKey, todayKey = toStudyKey(), options = {}) {
  const previousKey = toKey(addDays(fromKey(selectedKey), -1))
  const byWord = new Map()
  for (const log of logs) {
    const list = byWord.get(log.word_id) || []
    list.push(log)
    byWord.set(log.word_id, list)
  }
  const current = new Map(states.map(state => [state.word_id, state]))
  const timeAt = date => {
    if (date === todayKey) return new Date(options.now || new Date())
    const end = addDays(fromKey(date), 1)
    end.setHours(4, 0, 0, -1)
    return end
  }
  return words.map(word => {
    const replay = replayWordMemory(byWord.get(word.id) || [], null, { before: new Date(+timeAt(selectedKey) + 1).toISOString(), resetAt: options.resets?.[word.id] })
    const cardAt = date => {
      const time = +timeAt(date)
      const item = replay.timeline.filter(entry => Date.parse(entry.log.answered_at) <= time).at(-1)
      let card = item?.card
      const stored = options.cards?.[word.id]
      const resetAt = options.resets?.[word.id]
      if (isCurrentWordMemory(stored) && (!resetAt || Date.parse(memoryAnswerTime(stored)) > Date.parse(resetAt)) && Date.parse(memoryAnswerTime(stored)) <= time
        && (!card || Date.parse(memoryAnswerTime(stored)) >= Date.parse(memoryAnswerTime(card)))) card = stored
      if (!card) {
        const seed = replay.timeline[0]?.log.state_before
        if (seed?.fsrs && Date.parse(seed.last_review_at) <= time) card = continueWordMemory(seed.fsrs, seed)
      }
      if (!card && current.get(word.id)?.last_review_at && (!resetAt || Date.parse(current.get(word.id).last_review_at) > Date.parse(resetAt)) && Date.parse(current.get(word.id).last_review_at) <= time) return { legacy: true }
      return card
    }
    const card = cardAt(selectedKey)
    const memory = wordMemoryMetrics(card, timeAt(selectedKey))
    const yesterday = wordMemoryMetrics(cardAt(previousKey), timeAt(previousKey))
    const change = memory.stabilityDays != null && yesterday.stabilityDays != null
      ? memory.stabilityDays - yesterday.stabilityDays : null
    return { word, memory, yesterday, change, studied: !!card }
  }).sort((a, b) => ({ Relearning: 0, Learning: 1, Review: 2, New: 3 }[a.memory.phase]
    - { Relearning: 0, Learning: 1, Review: 2, New: 3 }[b.memory.phase])
    || (a.memory.stabilityDays ?? Infinity) - (b.memory.stabilityDays ?? Infinity) || a.word.spelling.localeCompare(b.word.spelling))
}

export function buildWordInsights(words, states, logs, todayKey = toStudyKey(), options = {}) {
  const dates = Array.from({ length: 7 }, (_, index) => toKey(addDays(fromKey(todayKey), index - 6)))
  const yesterdayKey = toKey(addDays(fromKey(todayKey), -1))
  const days = new Map(dates.map(date => [date, { date, ids: new Set(), attempts: 0, wrong: 0 }]))

  for (const log of logs) {
    const day = days.get(log.review_date)
    if (day) {
      day.ids.add(log.word_id)
      day.attempts += 1
      if (log.is_correct === false) day.wrong += 1
    }
  }

  const entries = compareWordDays(words, states, logs, todayKey, todayKey, options)

  const yesterday = days.get(yesterdayKey)
  const today = days.get(todayKey)
  return {
    ...buildWordActivity(states, logs, todayKey, options.days),
    trend: [...days.values()].map(day => ({ date: day.date, count: day.ids.size })),
    todayAccuracy: today.attempts ? Math.round((today.attempts - today.wrong) / today.attempts * 100) : null,
    todayAttempts: today.attempts,
    yesterdayAccuracy: yesterday?.attempts ? Math.round((yesterday.attempts - yesterday.wrong) / yesterday.attempts * 100) : null,
    yesterdayErrorRate: yesterday?.attempts ? Math.round(yesterday.wrong / yesterday.attempts * 100) : null,
    yesterdayAttempts: yesterday?.attempts || 0,
    todayKey,
    firstDate: logs.reduce((first, log) => log.review_date < first ? log.review_date : first, todayKey),
    history: { words, states, logs, options },
    entries,
    weakest: entries.filter(entry => entry.studied).slice(0, 10)
  }
}
