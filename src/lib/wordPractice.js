const RETRY_PREFIX = 'retry-'

function randomId() {
  return globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

function shuffleEntries(entries, random) {
  const copy = [...entries]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}

export function isWordReinforcementQuestion(question) {
  return question?.isReinforcement === true || String(question?.id || '').startsWith(RETRY_PREFIX)
}

// Reinforcement deliberately puts the real definition in A-D, even when the
// formal question's answer was "none of the above". This tests the word again
// instead of teaching the learner to remember an option position.
export function createWordReinforcementQuestion(question, {
  id = `${RETRY_PREFIX}${randomId()}`,
  position,
  retryNumber = Number(question?.retryNumber || 0) + 1,
  random = Math.random
} = {}) {
  const sourceOptions = Array.isArray(question?.options) ? question.options : []
  const noneOption = sourceOptions[sourceOptions.length - 1] || '以上都没有'
  const correctText = String(question?.word?.chinese || '').trim()
  const ordinary = sourceOptions.slice(0, Math.max(0, sourceOptions.length - 1))
  const choices = ordinary.filter((option) => option !== correctText).slice(0, 3)
  choices.push(correctText)

  const shuffled = shuffleEntries(choices, random)
  return {
    ...question,
    id,
    attemptId: id,
    originQuestionId: question?.originQuestionId || question?.id,
    isReinforcement: true,
    retryNumber,
    position: Number.isFinite(position) ? position : Number(question?.position || 0) + 1,
    options: [...shuffled, noneOption],
    correctIndex: shuffled.indexOf(correctText),
    selectedIndex: null,
    isCorrect: null,
    answeredAt: null
  }
}

export function getWordPracticeProgress(questions) {
  const wordIds = new Set()
  const completedWordIds = new Set()

  for (const question of questions || []) {
    if (!question?.wordId) continue
    wordIds.add(question.wordId)
    if (question.isCorrect === true) completedWordIds.add(question.wordId)
  }

  const completed = [...completedWordIds].filter((wordId) => wordIds.has(wordId)).length
  return {
    completed,
    total: wordIds.size,
    remaining: Math.max(0, wordIds.size - completed)
  }
}

export function getFirstPendingPracticeIndex(questions) {
  return (questions || []).findIndex((question) => question.selectedIndex == null)
}

// 一个词在当场会话里连续答对两次才算过关；中途答错清零重新计数。
export const CONSECUTIVE_CORRECT_TO_PASS = 2

export function trailingCorrectCount(questions, wordId) {
  let count = 0
  for (const question of questions || []) {
    if (question?.wordId !== wordId || question.selectedIndex == null) continue
    count = question.isCorrect ? count + 1 : 0
  }
  return count
}

// 这个词是否还需要再考：曾经答错过，且最近连续答对还不到两次。
// 首次见面就答对的词不重考；刚答错（连续计数归零）必然返回 true。
export function sessionRetryNeeded(questions, wordId) {
  const answered = (questions || []).filter(
    (question) => question?.wordId === wordId && question.selectedIndex != null
  )
  if (!answered.some((question) => question.isCorrect === false)) return false
  return trailingCorrectCount(answered, wordId) < CONSECUTIVE_CORRECT_TO_PASS
}

