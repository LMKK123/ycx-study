import { isCloze, scheduleTwoPassWord } from './twoPassWords.js'

export const DAILY_WORD_PASS_SCORE = 100
export const DAILY_WORD_CORRECT_GAIN = 50
export const DAILY_WORD_WRONG_LOSS = 50
export const isGroupRetry = q => q?.isGroupRetry === true || String(q?.id || '').startsWith('cloze-retry-')

export function dailyWordProgress(day, wordId) {
  if (day?.wordProgress?.[wordId]) return day.wordProgress[wordId]
  // Preserve completed records from the previous two-pass policy.
  return { score: day?.wordResults?.[wordId] ? 100 : 0, errors: 0, attempts: 0, passed: !!day?.wordResults?.[wordId] }
}

// A durable answer command is replayed against the latest cloud revision.
// Its ID and timestamp stay fixed even after a lost response or a refresh.
export function applyLegacyDailyWordAnswer(state, command) {
  const { question: q, date, selectedIndex, answeredAt, user, mode, firstQuestionId, legacy } = command
  const day = state.days[date] ||= {}
  const answers = day.wordAnswers ||= {}
  if (answers[q.id]) return { answer: answers[q.id], event: day.wordEvents?.[q.id] }
  const correct = selectedIndex === q.correctIndex
  const previous = dailyWordProgress(day, q.wordId)
  const first = answers[firstQuestionId] || command.firstAnswer
  if (isCloze(q) && first?.selectedIndex == null) throw new Error('请先完成第一遍单词认读。')
  const score = Math.max(0, Math.min(100, previous.score + (correct ? 50 : -50)))
  const progress = { score, errors: previous.errors + (correct ? 0 : 1), attempts: previous.attempts + 1,
    passed: score === 100 && (isCloze(q) || previous.secondSeen), secondSeen: previous.secondSeen || isCloze(q) }
  day.wordProgress ||= {}
  day.wordProgress[q.wordId] = progress
  answers[q.id] = { selectedIndex, isCorrect: correct, answeredAt }
  if (isGroupRetry(q)) (day.wordRetryQuestions ||= {})[q.id] = q

  let event
  const results = day.wordResults ||= {}
  // One formal observation after both probes, and at most one small recovery
  // gain after passing. Extra wrong answers never manufacture memory gains.
  if (isCloze(q) && !results[q.wordId]) {
    state.wordMemory ||= {}
    const memory = scheduleTwoPassWord(state.wordMemory[q.wordId], legacy || { learner_id: user, word_id: q.wordId }, first.isCorrect === true, correct, new Date(answeredAt))
    state.wordMemory[q.wordId] = memory.card
    event = makeEvent(memory, legacy, first.isCorrect === true && correct)
  } else if (progress.passed && !previous.passed && results[q.wordId] && !results[q.wordId].passed) {
    const before = results[q.wordId].state
    const memory = recoverWordMemory(state.wordMemory[q.wordId], before, progress.errors, new Date(answeredAt))
    state.wordMemory[q.wordId] = memory.card
    event = makeEvent(memory, before, true)
  }
  function makeEvent(memory, before, passed) {
    return { state: memory.state, passed, log: {
      id: `daily-answer-${q.id}`, question_id: q.id, session_id: q.sessionId, learner_id: user, word_id: q.wordId,
      mode, review_date: date, options: q.options, correct_option: q.correctIndex, selected_option: selectedIndex,
      is_correct: passed, state_before: before || null,
      state_after: { ...memory.state, fsrs: memory.card, rating: memory.rating, daily_score: progress.score, errors: progress.errors,
        first_correct: first?.isCorrect === true, second_correct: correct, recovery: isGroupRetry(q), second_prompt_type: q.promptType || null },
      algorithm_version: memory.state.algorithm_version, answered_at: answeredAt
    } }
  }
  if (event) {
    (day.wordEvents ||= {})[q.id] = event
    results[q.wordId] = event
  }
  return { answer: answers[q.id], event, progress }
}


// Only for replay of v2 commands queued before the upgrade. New answers never
// use this historical recovery policy.
function recoverWordMemory(savedCard, previous, errors, now) {
  const card = { ...savedCard, stability: Math.max(.01, Number(savedCard?.stability || .01)) * (1 + .05 / (1 + Math.max(0, Number(errors) || 0))) }
  return { card, rating: 2, state: { ...previous,
    halflife_days: card.stability / -Math.log2(.9), last_review_at: now.toISOString(), updated_at: now.toISOString() } }
}
