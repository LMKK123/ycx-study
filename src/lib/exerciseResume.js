import { browserStorage } from './browserStorage.js'
// Cloud answer history is authoritative; this checkpoint keeps unfinished UI.
export function exerciseResumeKey(user, date, scope, mode, setId) {
  return `study-exercise-resume-v1:${JSON.stringify([user, date, scope, mode, setId || null])}`
}

export function exerciseContentKey(item) {
  const { exerciseProgress, attemptId, optionOrder, ...content } = item
  if (optionOrder?.length && ['choice', 'phrase_meaning'].includes(item.questionType)) {
    content.options = optionOrder.map((_, i) => item.options[optionOrder.indexOf(i)])
    content.correctIndex = optionOrder[item.correctIndex]
  }
  return JSON.stringify(content)
}

export function readExerciseResume(key) {
  try {
    const saved = JSON.parse(browserStorage.getItem(key))
    return saved?.version === 1 && Array.isArray(saved.remaining) ? saved : null
  } catch { return null }
}

export function resumeExerciseQueue(queue, saved) {
  const pendingQuestions = new Set(queue.filter(item => item.itemType === 'question' && !item.exerciseProgress?.passed).map(item => item.id))
  const pending = queue.filter(item => item.itemType === 'question' ? pendingQuestions.has(item.id)
    : !item.targetQuestionId || pendingQuestions.has(item.targetQuestionId))
  if (!saved) return { queue: pending, draft: null, viewedCards: {} }
  const viewedCards = saved.viewedCards || {}
  const available = new Map(pending.filter(item => item.itemType !== 'study_card' || viewedCards[item.id] !== exerciseContentKey(item)).map(item => [item.id, item]))
  const ordered = []
  for (const id of saved.remaining) {
    if (available.has(id)) { ordered.push(available.get(id)); available.delete(id) }
  }
  ordered.push(...available.values())
  const current = ordered[0]
  const same = current && saved.current?.id === current.id &&
    saved.contentKey === exerciseContentKey(current) &&
    (saved.current.exerciseProgress?.attempts || 0) === (current.exerciseProgress?.attempts || 0)
  if (same && !saved.answered) ordered[0] = { ...saved.current, exerciseProgress: current.exerciseProgress }
  return { queue: ordered, draft: same && !saved.answered ? saved.draft : null, viewedCards }
}
