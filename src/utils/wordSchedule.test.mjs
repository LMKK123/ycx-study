import test from 'node:test'
import assert from 'node:assert/strict'
import {
  getWordMemoryDay,
  startDateTimestamp,
  wasExaminedOn
} from './wordSchedule.js'

const word = { created_at: '2026-07-24T04:00:00.000Z' }

test('word exams follow days 1, 2, 4, 7 and 15', () => {
  assert.equal(getWordMemoryDay(word, new Date('2026-07-24T12:00:00+08:00')), 1)
  assert.equal(getWordMemoryDay(word, new Date('2026-07-25T12:00:00+08:00')), 2)
  assert.equal(getWordMemoryDay(word, new Date('2026-07-26T12:00:00+08:00')), null)
  assert.equal(getWordMemoryDay(word, new Date('2026-07-27T12:00:00+08:00')), 4)
  assert.equal(getWordMemoryDay(word, new Date('2026-07-30T12:00:00+08:00')), 7)
  assert.equal(getWordMemoryDay(word, new Date('2026-08-07T12:00:00+08:00')), 15)
})

test('an exam is completed only for its current calendar day', () => {
  const stat = { attempted: true, updatedAt: '2026-07-24T05:00:00.000Z' }
  assert.equal(wasExaminedOn(stat, new Date('2026-07-24T20:00:00+08:00')), true)
  assert.equal(wasExaminedOn(stat, new Date('2026-07-25T12:00:00+08:00')), false)
})

test('selected first-study date is stored as a stable daytime timestamp', () => {
  const timestamp = startDateTimestamp('2026-07-24')
  assert.match(timestamp, /^2026-07-24T/)
})
