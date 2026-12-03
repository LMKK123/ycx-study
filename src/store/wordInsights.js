import { database } from '../lib/cloudbase'
import { requireCurrentUser } from '../lib/auth'
import { toStudyKey } from '../utils/date'
import { buildWordInsights } from '../lib/wordInsights'
import { localWordGrowth, localWordRecalls } from './wordAnswerOutbox'
import { summarizeWordRecalls } from '../lib/wordRecallStats'
import { getGrowth } from './growth'

async function allRows(makeQuery) {
  const rows = []
  const pageSize = 500
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await makeQuery().range(offset, offset + pageSize - 1)
    if (error) throw error
    rows.push(...(data || []))
    if (!data || data.length < pageSize) return rows
  }
}

export async function getWordInsights() {
  const userId = requireCurrentUser()
  const todayKey = toStudyKey()
  const cached = localWordGrowth()
  const [words, states, logs, local] = await Promise.all([
    allRows(() => database.from('words')
      .select('id, spelling, chinese, source_order')
      .eq('user_id', userId).eq('active', true)
      .order('id', { ascending: true })),
    allRows(() => database.from('learner_word_states')
      .select('word_id, halflife_days, review_count, last_review_at')
      .eq('learner_id', userId).order('word_id', { ascending: true })),
    allRows(() => database.from('word_review_logs')
      .select('id, question_id, learner_id, word_id, review_date, is_correct, state_before, state_after, answered_at, algorithm_version')
      .eq('learner_id', userId)
      .order('answered_at', { ascending: true }).order('id', { ascending: true })),
    cached ? Promise.resolve(cached) : getGrowth()
  ])
  const localEvents = Object.values(local?.days || {}).flatMap(day => [...Object.values(day.wordEvents || day.wordResults || {}), ...Object.values(day.wordMemoryEvents || {})])
  const byWord = new Map(states.map(state => [state.word_id, state]))
  const byLog = new Map(logs.map(log => [log.id, log]))
  for (const event of localEvents) {
    const current = byWord.get(event.state.word_id)
    if (!current?.last_review_at || current.last_review_at <= event.state.last_review_at) byWord.set(event.state.word_id, event.state)
    byLog.set(event.log.id, event.log)
  }
  if (requireCurrentUser() !== userId) throw new Error('账号已切换，请重新读取统计。')
  const recallRecords = new Map(Object.values(local?.days || {}).flatMap(day => Object.values(day.wordRecalls || {})).map(record => [record.id, record]))
  for (const record of localWordRecalls(userId)) recallRecords.set(record.id, record)
  const insights = buildWordInsights(words, [...byWord.values()], [...byLog.values()], todayKey,
    { cards: local?.wordMemory, resets: local?.wordKnowledgeResetAt, days: local?.days, now: new Date().toISOString() })
  insights.recalls = summarizeWordRecalls([...recallRecords.values()])
  return insights
}
