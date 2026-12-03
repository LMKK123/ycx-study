import { browserStorage } from '../lib/browserStorage.js'
import { getCurrentUser, requireCurrentUser } from '../lib/auth.js'
import { parseTranslation } from '../lib/translation.js'

const prefix = 'study-translation-outbox:'
const running = new Map(), failures = new Map()
export const TRANSLATION_SYNC_EVENT = 'study-translation-sync'
const notify = () => window.dispatchEvent(new Event(TRANSLATION_SYNC_EVENT))
export function pendingTranslations(user = getCurrentUser()) {
  if (!user) return []
  return browserStorage.keys(prefix + encodeURIComponent(user) + ':').map(key => {
    const entry = JSON.parse(browserStorage.getItem(key))
    return { ...entry, key, error: failures.get(key) || '', saving: running.has(key) }
  })
}
export function pendingTranslationAttempts(user = getCurrentUser()) {
  return pendingTranslations(user).map(entry => ({
    id: entry.id, learner_id: entry.user, question_id: entry.question.id, set_id: entry.question.setId,
    mode: entry.mode === 'daily_review' ? 'mistakes' : entry.mode, attempt_date: entry.dateKey,
    answered_at: entry.answeredAt, text_answer: entry.answer, is_correct: parseTranslation(entry.answer).passed, selected_option: null
  }))
}
function send(entry) {
  if (running.has(entry.key)) return running.get(entry.key)
  if (getCurrentUser() !== entry.user) return Promise.resolve()
  failures.delete(entry.key)
  const work = Promise.resolve().then(async () => {
    const { answerExercise } = await import('./exercises.js')
    await answerExercise(entry.question, entry.answer, entry.dateKey, entry.mode, { answeredAt: entry.answeredAt })
    await browserStorage.removeItem(entry.key)
  }).catch(error => failures.set(entry.key, error.message || String(error)))
    .finally(() => { running.delete(entry.key); notify() })
  running.set(entry.key, work); notify()
  return work
}
export async function queueTranslation(question, answer, dateKey, mode) {
  const user = requireCurrentUser()
  if (!parseTranslation(answer)) throw new Error('翻译评分结果无效，请重试')
  const attemptId = question.attemptId || crypto.randomUUID()
  const normalizedMode = mode === 'daily_review' ? 'mistakes' : mode
  const id = 'attempt-' + JSON.stringify([user, dateKey, normalizedMode, question.id, attemptId])
  const entry = { id, user, question: { ...question, attemptId }, answer, dateKey, mode, answeredAt: new Date().toISOString() }
  const key = prefix + encodeURIComponent(user) + ':' + attemptId
  await browserStorage.setItem(key, JSON.stringify(entry))
  if (getCurrentUser() !== user) throw new Error('账号已切换，请重新进入练习')
  void send({ ...entry, key })
  return entry
}
export const retryTranslations = () => Promise.all(pendingTranslations().map(send))
