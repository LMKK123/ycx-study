import { toKey } from './date.js'

export const WORD_MEMORY_DAYS = [1, 2, 4, 7, 15]

function dateNumber(key) {
  const [year, month, day] = key.split('-').map(Number)
  return Math.floor(Date.UTC(year, month - 1, day) / 86400000)
}

export function getWordStartDate(word) {
  const date = new Date(word?.created_at || Date.now())
  return Number.isNaN(date.getTime()) ? toKey(new Date()) : toKey(date)
}

export function getWordMemoryDay(word, date = new Date()) {
  const elapsedDays = dateNumber(toKey(date)) - dateNumber(getWordStartDate(word))
  const memoryDay = elapsedDays + 1
  return WORD_MEMORY_DAYS.includes(memoryDay) ? memoryDay : null
}

export function wasExaminedOn(stat, date = new Date()) {
  if (!stat?.attempted || !stat.updatedAt) return false
  const updatedAt = new Date(stat.updatedAt)
  return !Number.isNaN(updatedAt.getTime()) && toKey(updatedAt) === toKey(date)
}

export function startDateTimestamp(dateKey) {
  const date = new Date(`${dateKey}T12:00:00`)
  if (Number.isNaN(date.getTime())) throw new Error('请选择正确的第一天背诵日期')
  return date.toISOString()
}
