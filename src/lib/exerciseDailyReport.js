import { translationAnswerText } from './translation.js'
import { exerciseDayProgress } from './exerciseKnowledge.js'
import { exerciseCorrectText, isTextExercise } from './exerciseTypes.js'

export function buildExerciseDailyReport({ date, questions, attempts, plan, reviews = [], deferrals = {} }) {
  const history = attempts.filter(a => a.attempt_date <= date)
  const dayAttempts = history.filter(a => a.attempt_date === date)
  const progress = exerciseDayProgress(history, date, questions)
  const planned = new Set(plan?.ids || [])
  const reviewIds = new Set(reviews.map(r => r.question_id))
  const deferred = new Map(Object.entries(deferrals).filter(([, entry]) => entry.fromDate === date && entry.toDate > date))
  const relevant = new Set([...planned, ...reviewIds, ...deferred.keys(), ...dayAttempts.map(a => a.question_id)])
  const byQuestion = new Map()
  for (const answer of dayAttempts) {
    if (!byQuestion.has(answer.question_id)) byQuestion.set(answer.question_id, [])
    byQuestion.get(answer.question_id).push(answer)
  }
  const rows = questions.filter(q => relevant.has(q.id)).map(question => {
    const answers = (byQuestion.get(question.id) || []).map(a => ({
      ...a, selectedText: question.questionType === 'recording' ? '已提交录音（待老师回听）' : isTextExercise(question) ? translationAnswerText(a.text_answer) || '（空白）'
        : `${String.fromCharCode(65 + a.selected_option)}. ${question.options?.[a.selected_option] || '（选项已删除）'}`
    }))
    const state = progress.get(question.id)
    return { ...question, answers, correctText: exerciseCorrectText(question), progress: state,
      kind: planned.has(question.id) ? '今日新题' : reviewIds.has(question.id) ? '错题复习' : deferred.has(question.id) ? '推延题' : '自主练习',
      deferredTo: deferred.get(question.id)?.toDate,
      status: state?.passed ? '已过关' : deferred.has(question.id) ? '已推延' : answers.length ? '巩固中' : '未开始',
      firstCorrect: answers.length ? answers[0].is_correct : null,
      correctCount: answers.filter(a => a.is_correct).length }
  })
  const modules = [...new Set(rows.map(q => q.setId))].map(id => {
    const list = rows.filter(q => q.setId === id)
    return { id, name: list[0].setName, total: list.length,
      completed: list.filter(q => q.progress?.passed).length,
      pending: list.filter(q => !q.progress?.passed && !q.deferredTo).length,
      deferred: list.filter(q => q.deferredTo && !q.progress?.passed).length,
      attempts: list.reduce((sum, q) => sum + q.answers.length, 0),
      errors: list.reduce((sum, q) => sum + q.answers.length - q.correctCount, 0) }
  })
  const answered = rows.filter(q => q.answers.length)
  const graded = answered.filter(q => q.questionType !== 'recording')
  const required = rows.filter(q => (planned.has(q.id) || reviewIds.has(q.id)) && !q.deferredTo)
  return { rows, modules, uniqueAnswered: answered.length,
    firstAccuracy: graded.length ? Math.round(graded.filter(q => q.firstCorrect).length / graded.length * 100) : null,
    completed: required.filter(q => q.progress?.passed).length, required: required.length,
    pending: required.filter(q => !q.progress?.passed).length,
    consolidating: rows.filter(q => q.status === '巩固中').length,
    deferred: rows.filter(q => q.status === '已推延').length,
    wrongQuestions: answered.filter(q => q.answers.some(a => !a.is_correct)).length,
    firstAnsweredAt: dayAttempts[0]?.answered_at, lastAnsweredAt: dayAttempts.at(-1)?.answered_at }
}
