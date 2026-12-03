import { requireCurrentUser } from '../lib/auth'
import { updateGrowth } from './growth'
import { isCloze, clozeContext } from '../lib/twoPassWords'
import { toStudyKey } from '../utils/date'
import { appendGroupRetries, isGroupRetry, prepareGroupKnowledge, refreshPendingRecognitionOptions } from '../lib/dailyWordPractice'
import { WORD_KNOWLEDGE_VERSION } from '../lib/wordKnowledge'
import { wordGrowth, saveLocalWordAnswer, cacheWordGroup, projectWordEvent } from './wordAnswerOutbox'
import { loadWordMemoryBaselines } from './wordMemory'
import { WORD_FSRS_VERSION } from '../lib/wordMemory'
import { WORD_GROUP_SIZE } from '../lib/learningPlan'

export async function hydrateTwoPassSession(session) {
  const user = requireCurrentUser()
  const checkUser = () => { if (requireCurrentUser() !== user) throw new Error('账号已切换，请重新进入学习。') }
  const state = await wordGrowth()
  checkUser()
  const seen = new Set()
  const questions = session.questions.filter(q => {
    if (isGroupRetry(q) || isCloze(q)) return false
    const key = q.wordId
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  const day = state.days[session.date] || {}
  const retryById = new Map(session.questions.filter(isGroupRetry).map(q => [q.id, q]))
  for (const q of Object.values(day.wordRetryQuestions || {})) if (q.sessionId === session.id) retryById.set(q.id, q)
  // Replay all saved evidence when upgrading progress, including completed old
  // sentence questions. Only recognition questions remain in the active queue.
  const history = [...new Map([...(session.historicalQuestions || []), ...session.questions, ...retryById.values()].map(q => [q.id, q])).values()]
    .map(q => ({ ...q, ...day.wordAnswers?.[q.id] }))
  prepareGroupKnowledge(state, session.date, history, session.memoryStates)
  const retries = [...retryById.values()].filter(q => !isCloze(q)).sort((a,b) => a.position - b.position)
  const memoryBaselines = await loadWordMemoryBaselines(state, [...new Set(questions.map(q => q.wordId))], session.memoryStates, session.memoryBaselines)
  checkUser()
  const hydrated = { ...session, practiceState: state,
    memoryBaselines,
    historicalQuestions: history.filter(isCloze),
    nextQuestionPosition: Math.max(session.nextQuestionPosition || 0, ...history.map(q => (q.position ?? -1) + 1)),
    questions: [...questions, ...retries].map(q => ({ ...q,
    word: { ...q.word, ...state.wordExamples?.[q.wordId] }, ...day.wordChoices?.[q.id], ...day.wordAnswers?.[q.id] })) }
  const upgraded = refreshPendingRecognitionOptions(hydrated)
  const next = session.id ? appendGroupRetries(upgraded, day) : upgraded
  checkUser()
  await cacheWordGroup(next)
  return next
}

// Wait only for durable local persistence; cloud synchronization stays in the background.
export async function answerTwoPassWord(session, question, answer, date, mode, wordIds) {
  if (date !== toStudyKey()) throw new Error('请回到今天的单词计划继续学习。')
  if (!Number.isInteger(answer) || answer < 0 || answer >= question.options.length) throw new Error(isCloze(question) ? '请选择一个英文选项。' : '请选择一个中文选项。')
  const state = session.practiceState
  if (!state) throw new Error('请重新进入这一组以加载本地进度。')
  const first = session.questions.find(q => q.wordId === question.wordId && !isCloze(q))
  const previousQuestions = [...(session.historicalQuestions || []), ...session.questions].filter(q => q.wordId === question.wordId).map(q => ({ id: q.id, wordId: q.wordId,
    position: q.position, selectedIndex: q.selectedIndex, isCorrect: q.isCorrect, answeredAt: q.answeredAt }))
  const pendingRetryQuestions = session.questions.filter(q => isGroupRetry(q) && q.selectedIndex == null)
  const plan = state.days[date]?.wordPlan
  const groupIndex = plan?.groups?.indexOf(session.id) ?? -1
  // Keep the original group on the durable command if a plan changes before sync.
  const sparkGroupWordIds = groupIndex >= 0 ? plan.ids.slice(groupIndex * WORD_GROUP_SIZE, (groupIndex + 1) * WORD_GROUP_SIZE) : undefined
  const result = await saveLocalWordAnswer(state, { practiceVersion: WORD_KNOWLEDGE_VERSION, previousQuestions, pendingRetryQuestions,
    sparkGroupWordIds,
    memoryVersion: WORD_FSRS_VERSION, memoryBaseline: session.memoryBaselines?.[question.wordId],
    knowledgeParameters: state.days[date]?.wordProgress?.[question.wordId]?.parameters,
    user: requireCurrentUser(), date, mode, selectedIndex: answer,
    answeredAt: new Date().toISOString(), question, firstQuestionId: first?.id, firstAnswer: first,
    legacy: session.memoryStates?.[question.wordId] || null })
  let next = { ...session, practiceState: result.state,
    questions: session.questions.map(q => q.id === question.id ? { ...q, ...result.answer } : q) }
  // Round-end retries follow the student's sketch plan; LEGACY keeps the original recognition choice.
  next = appendGroupRetries(next, result.state.days[date], wordIds, { mode: state.wordStudyMode, sketchMap: session.sketchMap })
  await cacheWordGroup(next).catch(() => {})
  return { ...result.answer, progress: result.progress || result.state.days[date].wordProgress?.[question.wordId], session: next }
}

export const syncWordEvent = projectWordEvent

export async function saveWordExample(id, example, exampleMeaning, spelling, exampleTranslation = '') {
  if (example?.trim() && !clozeContext({ spelling, chinese: exampleMeaning, example })) throw new Error('例句必须包含完整的目标单词或短语。请使用词表中的原形。')
  if (exampleTranslation.trim() && (!exampleMeaning?.trim() || exampleTranslation.split(exampleMeaning.trim()).length !== 2)) throw new Error('中文译文中须恰好包含一次填写的目标词义，才能准确挖空。')
  return updateGrowth(state => {
    state.wordExamples ||= {}
    state.wordExamples[id] = { example: String(example || '').trim(), exampleMeaning: String(exampleMeaning || '').trim(), exampleTranslation: exampleTranslation.trim() }
  })
}
