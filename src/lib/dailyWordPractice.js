import { buildRecognitionChoice, isCloze, scheduleWordObservation } from './twoPassWords.js'
import { WORD_KNOWLEDGE_VERSION, WORD_DAY_PASS_RULE, WORD_KNOWLEDGE_PARAMETERS, initialWordDayProgress, observeWordDay } from './wordKnowledge.js'
import { applyLegacyDailyWordAnswer } from './legacyDailyWordPractice.js'
import { isCurrentWordMemory, memoryAnswerTime, nativeWordCard, scheduleWordMemory, WORD_FSRS_VERSION } from './wordMemory.js'
import { recordWordSpark } from './wordSpark.js'
import { getPlanConfig, getNextQuestionType } from './sketchPlanStrategy.js'
import { buildSketchAwareChoice, choiceWordPool, countSketchOptions } from './sketchChoiceBuilder.js'

export const DAILY_WORD_PASS_SCORE = WORD_KNOWLEDGE_PARAMETERS.passThreshold * 100
export const isGroupRetry = q => q?.isGroupRetry === true || /^(cloze|recognition)-retry-/.test(String(q?.id || ''))

export function dailyWordProgress(day, wordId, state, date) {
  if (day?.wordProgress?.[wordId]) return day.wordProgress[wordId]
  if (day?.wordResults?.[wordId]) return { score: 100, errors: 0, attempts: 0, passed: true, grandfathered: true }
  return initialWordDayProgress(state, wordId, date)
}

// Convert an unfinished legacy word using the answers actually observed. Already
// completed legacy words keep today's completion, even if the new threshold is stricter.
export function prepareWordDay(state, date, wordId, questions = [], parameters = WORD_KNOWLEDGE_PARAMETERS, legacy) {
  const day = state.days[date] ||= {}
  const old = day.wordProgress?.[wordId]
  if (old?.version === WORD_KNOWLEDGE_VERSION && old.passRule === WORD_DAY_PASS_RULE) return old
  let progress = initialWordDayProgress(state, wordId, date, old?.parameters || parameters, legacy)
  const observations = questions.filter(q => q.wordId === wordId).map(q => ({ q, answer: day.wordAnswers?.[q.id] || q }))
    .filter(item => item.answer.selectedIndex != null)
    .sort((a,b) => String(a.answer.answeredAt || '').localeCompare(String(b.answer.answeredAt || '')) || a.q.position - b.q.position)
  for (const { q, answer } of observations) {
    progress = observeWordDay(progress, answer.isCorrect === true, isCloze(q))
    progress.lastAnsweredAt = answer.answeredAt || progress.lastAnsweredAt
  }
  if (old?.passed || (!old && day.wordResults?.[wordId])) progress = { ...progress, passed: true, grandfathered: true }
  ;(day.wordProgress ||= {})[wordId] = progress
  saveKnowledge(state, wordId, date, progress)
  return progress
}

function saveKnowledge(state, wordId, date, progress) {
  if (!progress.attempts || state.wordKnowledge?.[wordId]?.lastStudyDate > date) return
  if (state.wordKnowledge?.[wordId]?.lastAnsweredAt > progress.lastAnsweredAt) return
  ;(state.wordKnowledge ||= {})[wordId] = { version: WORD_KNOWLEDGE_VERSION, prior: progress.prior,
    posterior: progress.posterior, parameters: progress.parameters, lastStudyDate: date, lastAnsweredAt: progress.lastAnsweredAt }
}

export function prepareGroupKnowledge(state, date, questions, memoryStates = {}) {
  for (const id of new Set(questions.map(q => q.wordId))) prepareWordDay(state, date, id, questions, WORD_KNOWLEDGE_PARAMETERS, memoryStates[id])
  return state
}

// Fixed command IDs make local replay and cloud CAS retries idempotent.
export function applyDailyWordAnswer(state, command) {
  // Pending v2 commands retain their original behavior until they have synced.
  if (command.practiceVersion !== WORD_KNOWLEDGE_VERSION) {
    const newerCard = memoryAnswerTime(state.wordMemory?.[command.question.wordId]) > command.answeredAt ? state.wordMemory[command.question.wordId] : null
    const result = applyLegacyDailyWordAnswer(state, command)
    if (newerCard) state.wordMemory[command.question.wordId] = newerCard
    recordWordSpark(state.days[command.date], command.answeredAt, command.sparkGroupWordIds)
    return result
  }
  const { question: q, date, selectedIndex, answeredAt, user, mode, firstQuestionId } = command
  const resetAt = state.wordKnowledgeResetAt?.[q.wordId]
  const legacy = resetAt && command.legacy?.last_review_at <= resetAt ? null : command.legacy
  const day = state.days[date] ||= {}
  const answers = day.wordAnswers ||= {}
  if (answers[q.id]) return { answer: answers[q.id], event: day.wordEvents?.[q.id], progress: day.wordProgress?.[q.wordId] }
  if (!Number.isInteger(selectedIndex) || selectedIndex < 0 || selectedIndex >= q.options.length) throw new Error('答案选项无效。')
  const correct = selectedIndex === q.correctIndex
  const first = answers[firstQuestionId] || command.firstAnswer
  if (isCloze(q) && first?.selectedIndex == null) throw new Error('请先完成第一遍单词认读。')
  // Persist the rest of this retry round too, so switching devices/refreshing
  // cannot start another round before its remaining words have been tested.
  for (const retry of command.pendingRetryQuestions || []) {
    if (isGroupRetry(retry) && retry.sessionId === q.sessionId) (day.wordRetryQuestions ||= {})[retry.id] ||= retry
  }
  const previous = prepareWordDay(state, date, q.wordId, command.previousQuestions, command.knowledgeParameters, legacy)
  const progress = observeWordDay(previous, correct, isCloze(q))
  progress.scoreBefore = previous.score
  progress.lastAnsweredAt = previous.lastAnsweredAt > answeredAt ? previous.lastAnsweredAt : answeredAt
  day.wordProgress[q.wordId] = progress
  answers[q.id] = { selectedIndex, isCorrect: correct, answeredAt, wordId: q.wordId,
    practiceVersion: WORD_KNOWLEDGE_VERSION, posterior: progress.posterior, prior: progress.prior }
  // Save the displayed choices alongside the answer. An older server question
  // may still contain the options from before the recognition rules changed.
  ;(day.wordChoices ||= {})[q.id] = { options: [...q.options], correctIndex: q.correctIndex }
  if (isGroupRetry(q)) (day.wordRetryQuestions ||= {})[q.id] = q

  const results = day.wordResults ||= {}
  const history = Object.values(state.days).map(d => d.wordResults?.[q.wordId]).filter(event => event?.state.last_review_at <= answeredAt && (!resetAt || event.state.last_review_at > resetAt))
    .sort((a,b) => b.state.last_review_at.localeCompare(a.state.last_review_at))[0]
  const priorEvent = results[q.wordId]?.state.last_review_at <= answeredAt ? results[q.wordId] : history
  const before = priorEvent?.state && (!legacy?.last_review_at || priorEvent.state.last_review_at >= legacy.last_review_at)
    ? priorEvent.state : legacy || { learner_id: user, word_id: q.wordId }
  const todayCard = priorEvent?.log?.state_after?.fsrs
  const storedCard = state.wordMemory?.[q.wordId]
  let savedCard = todayCard || (memoryAnswerTime(storedCard) > answeredAt ? null : storedCard)
  if (command.memoryVersion === WORD_FSRS_VERSION) {
    const candidates = [savedCard, storedCard, command.memoryBaseline?.card]
      .filter(card => isCurrentWordMemory(card) && (!memoryAnswerTime(card) || Date.parse(memoryAnswerTime(card)) <= Date.parse(answeredAt)))
      .sort((a,b) => (Date.parse(memoryAnswerTime(b)) || 0) - (Date.parse(memoryAnswerTime(a)) || 0))
    savedCard = candidates[0] || savedCard
    if (storedCard && !isCurrentWordMemory(storedCard)) {
      ;(state.wordMemoryArchive ||= {})[q.wordId] ||= { card: structuredClone(storedCard), archivedAt: answeredAt, reason: WORD_FSRS_VERSION }
    }
  }
  const memory = command.memoryVersion === WORD_FSRS_VERSION
    ? scheduleWordMemory(savedCard, before, correct, progress.errors, new Date(answeredAt))
    : scheduleWordObservation(isCurrentWordMemory(savedCard) ? nativeWordCard(savedCard) : savedCard, before, correct, progress.errors, new Date(answeredAt))
  const event = { state: memory.state, passed: progress.passed, log: {
    id: `daily-answer-${q.id}`, question_id: q.id, session_id: q.sessionId, learner_id: user, word_id: q.wordId,
    mode, review_date: date, options: q.options, correct_option: q.correctIndex, selected_option: selectedIndex,
    is_correct: correct, state_before: before.last_review_at ? { ...before, ...(memory.observation ? { fsrs: memory.observation.card_before } : {}) } : null,
    state_after: { ...memory.state, fsrs: memory.card, rating: memory.rating,
      ...(memory.observation ? { memory_observation: memory.observation } : {}),
      bkt: { version: progress.version, passRule: progress.passRule, reviewDay: progress.reviewDay,
        parameters: progress.parameters, prior_before: previous.prior,
        posterior: progress.posterior, prior_after_feedback: progress.prior, initial_prior: progress.initialPrior,
        passed: progress.passed }, daily_score: progress.score, errors: progress.errors,
      first_correct: first?.isCorrect === true, second_correct: isCloze(q) ? correct : null,
      recovery: isGroupRetry(q), second_prompt_type: q.promptType || null,
      question_type: q.questionType || null, plan_mode: q.planMode || null },
    algorithm_version: memory.state.algorithm_version, answered_at: answeredAt
  } }
  ;(day.wordEvents ||= {})[q.id] = event
  if (!results[q.wordId]?.state.last_review_at || results[q.wordId].state.last_review_at <= answeredAt) results[q.wordId] = event
  // Recovery of an older day's outbox must not replace a newer memory card.
  if (!memoryAnswerTime(state.wordMemory?.[q.wordId]) || memoryAnswerTime(state.wordMemory[q.wordId]) <= answeredAt) {
    ;(state.wordMemory ||= {})[q.wordId] = memory.card
  }
  saveKnowledge(state, q.wordId, date, progress)
  recordWordSpark(day, answeredAt, command.sparkGroupWordIds)
  return { answer: answers[q.id], event, progress }
}

export function isPendingDailyWordQuestion(question, day) {
  return !isCloze(question) && question.selectedIndex == null && !dailyWordProgress(day, question.wordId).passed
}

export function wordStudyRounds(session) {
  const words = [...new Map((session?.questions || []).map(q => [q.wordId, q.word])).values()]
  return words.length > 5 ? [words.slice(0, 5), words.slice(5)] : [words]
}

export function refreshPendingRecognitionOptions(session) {
  const groupWords = [...new Map(session.questions.map(q => [q.wordId, q.word])).values()]
  return { ...session, questions: session.questions.map(q => {
    if (isCloze(q) || q.selectedIndex != null || !q.word?.chinese) return q
    return { ...q, ...buildRecognitionChoice(q.word, groupWords, q.id) }
  }) }
}

// 手绘方案 A/B：按该词今日已作答次数和是否复习日取题型。未配置方案或没有画作时仍是原版认读题。
function sketchAwareQuestion(word, id, progress, context) {
  const { mode, sketchMap = {}, fallbackWords = [], groupWords = [] } = context || {}
  if (!getPlanConfig(mode).requiresSketch) return buildRecognitionChoice(word, groupWords, id)
  const questionType = getNextQuestionType({ mode, isReviewDay: progress?.reviewDay === true, attemptIndex: progress?.attempts || 0,
    hasSelfSketch: !!sketchMap[word.id], availableSketchCount: countSketchOptions(choiceWordPool(groupWords, fallbackWords), sketchMap, word) })
  return { ...buildSketchAwareChoice({ questionId: id, questionType, targetWord: word, groupWords, fallbackWords, sketchMap }), planMode: mode }
}

export function appendGroupRetries(session, day, wordIds, context = {}) {
  const inRound = q => !wordIds || wordIds.includes(q.wordId)
  if (session.questions.some(q => inRound(q) && isPendingDailyWordQuestion(q, day))) return session
  const words = [...new Map(session.questions.filter(inRound).map(q => [q.wordId, q.word])).entries()]
  const groupWords = [...new Map(session.questions.map(q => [q.wordId, q.word])).values()]
  const retry = words.filter(([id]) => !dailyWordProgress(day, id).passed).map(([wordId, word], n) => {
    const progress = dailyWordProgress(day, wordId)
    const count = progress.attempts
    const id = `recognition-retry-${session.id}-${wordId}-${count}`
    return { id, sessionId: session.id, wordId, word, isGroupRetry: true,
      position: Math.max((session.nextQuestionPosition || 0) - 1, -1, ...session.questions.map(q => q.position ?? -1)) + 1 + n,
      ...sketchAwareQuestion(word, id, progress, { ...context, groupWords }),
      selectedIndex: null, isCorrect: null, answeredAt: null }
  })
  return retry.length ? { ...session, questions: [...session.questions, ...retry] } : session
}

// 手绘完成后，把本轮尚未作答的题（含已生成的重练题）换成方案 A/B 对应的题型。
// 已作答的题保留实际展示过的选项快照，不会改写。
export function applySketchQuestionTypes(session, { day, wordIds, mode, sketchMap = {}, fallbackWords = [] } = {}) {
  if (!getPlanConfig(mode).requiresSketch || !wordIds?.length) return session
  const groupWords = [...new Map(session.questions.map(q => [q.wordId, q.word])).values()]
  let changed = false
  const questions = session.questions.map(q => {
    if (isCloze(q) || q.selectedIndex != null || !wordIds.includes(q.wordId) || !q.word?.chinese) return q
    changed = true
    return { ...q, ...sketchAwareQuestion(q.word, q.id, dailyWordProgress(day, q.wordId), { mode, sketchMap, fallbackWords, groupWords }) }
  })
  return changed ? { ...session, questions } : session
}

export function passedWordIds(day, legacyIds = []) {
  const ids = new Set([...legacyIds, ...Object.keys(day?.wordResults || {})])
  for (const [id, progress] of Object.entries(day?.wordProgress || {})) {
    if (progress.passed) ids.add(id)
    else ids.delete(id)
  }
  return [...ids]
}
