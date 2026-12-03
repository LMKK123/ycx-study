import { WORD_GROUP_SIZE } from './learningPlan.js'
import { addDays, fromKey, toKey, toStudyKey } from '../utils/date.js'

function passed(day, id) {
  return day?.wordProgress?.[id] ? day.wordProgress[id].passed === true : !!day?.wordResults?.[id]
}

export function completedSparkGroup(day) {
  const ids = day?.wordPlan?.ids || []
  for (let i = 0; i < ids.length; i += WORD_GROUP_SIZE) {
    const group = ids.slice(i, i + WORD_GROUP_SIZE)
    if (group.length && group.every(id => passed(day, id))) return group
  }
  return null
}

export function hasWordSpark(day) {
  return !!day?.wordSpark?.earnedAt || !!completedSparkGroup(day)
}

// Lives in the same answer transaction/outbox as word progress. A saved spark
// survives later plan edits, and retrying an answer cannot award another day.
export function recordWordSpark(day, answeredAt, groupIds) {
  if (day.wordSpark?.earnedAt) return
  const group = groupIds?.length && groupIds.every(id => passed(day, id)) ? groupIds : completedSparkGroup(day)
  if (group) day.wordSpark = { earnedAt: answeredAt, wordIds: [...group] }
}

export function wordSparkStats(state, today = toStudyKey()) {
  const dates = Object.keys(state?.days || {}).filter(date => /^\d{4}-\d{2}-\d{2}$/.test(date) && date <= today && hasWordSpark(state.days[date])).sort()
  const checked = new Set(dates)
  const yesterday = toKey(addDays(fromKey(today), -1))
  let cursor = checked.has(today) ? today : yesterday
  let current = 0, longest = 0, run = 0, previous = null
  while (checked.has(cursor)) {
    current++
    cursor = toKey(addDays(fromKey(cursor), -1))
  }
  for (const date of dates) {
    run = previous && toKey(addDays(fromKey(previous), 1)) === date ? run + 1 : 1
    longest = Math.max(longest, run)
    previous = date
  }
  return { dates, current, longest, todayChecked: checked.has(today) }
}
