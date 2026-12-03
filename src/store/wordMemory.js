import { database } from '../lib/cloudbase'
import { requireCurrentUser } from '../lib/auth'
import { continueWordMemory, isCurrentWordMemory, memoryAnswerTime, replayWordMemory } from '../lib/wordMemory'

export async function loadWordMemoryBaselines(state, wordIds, legacyStates = {}, cached = {}) {
  const user = requireCurrentUser()
  const result = { ...cached }
  const ids = wordIds.filter(id => !isCurrentWordMemory(state.wordMemory?.[id])
    && !(isCurrentWordMemory(cached[id]?.card) && !cached[id].historyUnavailable
      && (!state.wordKnowledgeResetAt?.[id] || memoryAnswerTime(cached[id].card) > state.wordKnowledgeResetAt[id])
      && memoryAnswerTime(cached[id].card) >= (legacyStates[id]?.last_review_at || '')))
  if (!ids.length) return result
  const logs = []
  let historyAvailable = true
  try {
    for (let offset = 0; ; offset += 500) {
      const { data, error } = await database.from('word_review_logs')
        .select('id,question_id,learner_id,word_id,is_correct,answered_at,review_date,state_before,state_after,algorithm_version')
        .eq('learner_id', user).in('word_id', ids).order('answered_at').order('id').range(offset, offset + 499)
      if (error) throw error
      logs.push(...(data || []))
      if (!data || data.length < 500) break
    }
  } catch { historyAvailable = false }
  if (requireCurrentUser() !== user) throw new Error('账号已切换，请重新进入学习。')
  const local = Object.values(state.days || {}).flatMap(day => [...Object.values(day.wordEvents || day.wordResults || {}), ...Object.values(day.wordMemoryEvents || {})].map(event => event.log))
  for (const id of ids) {
    const oldCard = state.wordMemory?.[id]
    const legacy = legacyStates[id]
    const resetAt = state.wordKnowledgeResetAt?.[id]
    const history = [...logs, ...local].filter(log => log?.word_id === id && log.learner_id === user)
    if (historyAvailable && history.length) {
      const replay = replayWordMemory(history, !resetAt || (legacy?.last_review_at || '') > resetAt ? legacy : null, { resetAt })
      result[id] = { card: replay.card, state: replay.state, sourceCount: replay.count }
    } else if (!result[id] || (resetAt && !(memoryAnswerTime(result[id].card) > resetAt))) {
      const validOld = !resetAt || (memoryAnswerTime(oldCard) || '') > resetAt ? oldCard : null
      const validLegacy = !resetAt || (legacy?.last_review_at || '') > resetAt ? legacy : null
      result[id] = { card: continueWordMemory(validOld, validLegacy), state: validLegacy,
        sourceCount: 0, historyUnavailable: !historyAvailable }
    }
  }
  return result
}
