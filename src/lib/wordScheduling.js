import { calculateRecallProbability, effectiveDueDate } from './sspScheduler.js'
import { wordFamiliarity } from './wordInsights.js'

// Use the same familiarity score as the progress view; forgetting risk only
// breaks ties. Keep future reviews out of today's queue.
export function selectDueWords(words, states, dateKey, now = Date.now()) {
  const stateByWord = new Map(states.map(state => [state.word_id, state]))
  return words.map(word => {
    const state = stateByWord.get(word.id)
    const due = state?.status === 'review'
      ? effectiveDueDate(state.next_review_date, state.last_review_at)
      : null
    const elapsed = state?.last_review_at
      ? Math.max(0, (now - new Date(state.last_review_at).getTime()) / 86400000) : 0
    return { word, due, familiarity: wordFamiliarity(state), recall: calculateRecallProbability(elapsed, state?.halflife_days || 1) }
  })
    .filter(entry => entry.due && entry.due <= dateKey)
    .sort((a, b) => a.familiarity - b.familiarity || a.recall - b.recall || a.due.localeCompare(b.due) || (a.word.sourceOrder || 0) - (b.word.sourceOrder || 0) || String(a.word.id).localeCompare(String(b.word.id)))
    .map(entry => entry.word)
}
