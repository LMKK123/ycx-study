import { isChoiceExercise } from './exerciseTypes.js'

export function buildClassroomModules(sets, questions, attempts, dateKey) {
  const byQuestion = new Map()
  for (const attempt of [...attempts].filter(a => !a.attempt_date || a.attempt_date <= dateKey)
    .sort((a, b) => String(a.answered_at || '').localeCompare(String(b.answered_at || '')) || String(a.id).localeCompare(String(b.id)))) {
    if (!byQuestion.has(attempt.question_id)) byQuestion.set(attempt.question_id, [])
    byQuestion.get(attempt.question_id).push(attempt)
  }
  return sets.map(set => {
    const rows = questions.filter(q => q.setId === set.id).map((question, index) => {
      const history = byQuestion.get(question.id) || []
      return { ...question, number: index + 1, first: history[0], latest: history.at(-1), wrongCount: history.filter(a => a.is_correct === false).length }
    })
    const graded = rows.filter(q => q.questionType !== 'recording' && q.first)
    const firstCorrect = graded.filter(q => q.first.is_correct === true).length
    return { ...set, questions: rows, total: rows.length, answered: rows.filter(q => q.first).length,
      graded: graded.length, firstCorrect, accuracy: graded.length ? Math.round(firstCorrect / graded.length * 100) : null,
      mistakes: rows.filter(q => q.wrongCount > 0) }
  })
}

export function exportClassroomMistakes(modules, selectedIds, dateKey) {
  const selected = modules.filter(module => selectedIds.includes(module.id))
  const questions = selected.flatMap(module => module.mistakes.map(q => {
    const content = { type: q.questionType, stem: q.stem, explanation: q.explanation || '', moduleId: module.id, moduleTitle: module.name, questionNumber: q.number }
    if (isChoiceExercise(q)) Object.assign(content, { options: [...q.options], answer: String.fromCharCode(65 + q.correctIndex) })
    if (q.questionType === 'translation') content.translation = q.translation
    if (q.questionType === 'fill') content.answer = q.textAnswer
    if (q.questionType === 'sentence_order') Object.assign(content, { tokens: [...q.tokens], answerTokens: [...q.answerTokens] })
    if (q.questionType === 'preposition_match') content.pairs = q.pairs.map(pair => ({ ...pair }))
    for (const key of ['context', 'instruction', 'readAloud', 'autoPlay', 'pronunciationWord']) if (q[key] !== undefined) content[key] = q[key]
    return content
  }))
  return { version: 1, kind: 'classroom-mistakes', date: dateKey,
    accuracyBasis: '每题首次作答，录音题不计入正确率；错题包含曾经做错后已订正的题目',
    modules: selected.map(m => ({ id: m.id, title: m.name, total: m.total, answered: m.answered, firstCorrect: m.firstCorrect, graded: m.graded, accuracy: m.accuracy, mistakeCount: m.mistakes.length })), questions }
}
