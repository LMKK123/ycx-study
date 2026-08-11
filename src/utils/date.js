// Date helpers. Keys use local YYYY-MM-DD.
// A study day begins at 04:00 local time, so the hours from midnight to
// 03:59 still belong to the previous day's tasks and learning records.

export const STUDY_DAY_START_HOUR = 4

export function toKey(date) {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function getStudyDate(input = new Date()) {
  const date = input instanceof Date ? new Date(input) : new Date(input)
  if (date.getHours() < STUDY_DAY_START_HOUR) date.setDate(date.getDate() - 1)
  // Noon is a stable representative of a calendar day across DST changes.
  date.setHours(12, 0, 0, 0)
  return date
}

export function toStudyKey(input = new Date()) {
  return toKey(getStudyDate(input))
}

export function msUntilNextStudyDay(input = new Date()) {
  const now = input instanceof Date ? new Date(input) : new Date(input)
  const next = new Date(now)
  next.setHours(STUDY_DAY_START_HOUR, 0, 0, 0)
  if (now >= next) next.setDate(next.getDate() + 1)
  return Math.max(1, next.getTime() - now.getTime())
}

export function fromKey(key) {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(y, m - 1, d)
}

export function isSameDay(a, b) {
  return toKey(a) === toKey(b)
}

export function addDays(date, n) {
  const d = new Date(date)
  d.setDate(d.getDate() + n)
  return d
}

// Whole-day difference a - b (both Date, time ignored).
export function diffDays(a, b) {
  const ms = new Date(a.getFullYear(), a.getMonth(), a.getDate()) -
    new Date(b.getFullYear(), b.getMonth(), b.getDate())
  return Math.round(ms / 86400000)
}

// Monday-first week containing the given date.
export function getWeekDates(date) {
  const day = date.getDay() // 0 Sun .. 6 Sat
  const offsetToMonday = day === 0 ? -6 : 1 - day
  const monday = addDays(date, offsetToMonday)
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i))
}

const WEEK_LABELS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
export function weekdayLabel(date) {
  return WEEK_LABELS[date.getDay()]
}

export function prettyDate(date) {
  return `${date.getMonth() + 1}月${date.getDate()}日`
}
