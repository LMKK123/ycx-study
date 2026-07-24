// Date helpers. Keys use local YYYY-MM-DD so tasks are per-calendar-day.

export function toKey(date) {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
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
