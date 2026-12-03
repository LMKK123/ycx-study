import { getGrowth, updateGrowth } from './growth'
import { spellingMatches } from '../lib/learningPlan'
import { selectCourseUnit } from '../lib/coursePlan'
import { toStudyKey, addDays, fromKey, toKey } from '../utils/date'

function planForUnit(unit, answers = {}) {
  const ids = new Set(unit.words.map(word => word.id))
  return {
    unitId: unit.id,
    unitName: unit.name,
    words: unit.words.map(word => ({ ...word, unitId: unit.id, unitName: unit.name })),
    answers: Object.fromEntries(Object.entries(answers).filter(([id]) => ids.has(id)))
  }
}

export async function getCoursePlan(date) {
  let state = await getGrowth()
  let plan = state.days[date]?.coursePlan
  // Earlier versions could freeze a ten-word plan across several units.
  // Upgrade today's round to a full unit without losing its saved answers.
  if (plan?.words?.length && !plan.unitId && date === toStudyKey()) {
    const pending = plan.words.find(word => !plan.answers[word.id]) || plan.words[0]
    const unit = state.units.find(item => item.words.some(word => word.id === pending.id))
    if (unit) {
      const saved = await updateGrowth(next => {
        const day = next.days[date]
        if (!day.coursePlan.unitId) day.coursePlan = planForUnit(next.units.find(item => item.id === unit.id), day.coursePlan.answers)
        return day.coursePlan
      })
      plan = saved.result
    }
  }
  if (!plan && date === toStudyKey()) {
    const unit = selectCourseUnit(state.units, state.spelling, date)
    if (unit) {
      const saved = await updateGrowth(next => {
        const day = next.days[date] ||= {}
        day.coursePlan ||= planForUnit(next.units.find(item => item.id === unit.id) || unit)
        return day.coursePlan
      })
      plan = saved.result
    }
  }
  const total = plan?.words.length || 0
  const completed = plan ? plan.words.filter(w => plan.answers[w.id]).length : 0
  return { plan, units: state.units, progress: { total, completed, complete: total > 0 && completed === total }, required: total > 0 }
}
export async function answerCourseWord(date, wordId, text, hinted = false) {
  if (date !== toStudyKey()) throw new Error('请回到今天进行默写')
  return updateGrowth(state => {
    const plan = state.days[date]?.coursePlan
    const word = plan?.words.find(w => w.id === wordId)
    if (!word) throw new Error('单词已不在今日计划中')
    if (plan.answers[wordId]) return plan.answers[wordId]
    const correct = spellingMatches(text, word.spelling) && !hinted
    const result = { text, correct, hinted, at: new Date().toISOString() }
    plan.answers[wordId] = result
    const old = state.spelling[wordId] || { streak: 0, wrong: 0 }
    const streak = correct ? old.streak + 1 : 0
    state.spelling[wordId] = { streak, wrong: old.wrong + (correct ? 0 : 1), nextDate: toKey(addDays(fromKey(date), correct ? [1, 2, 4, 7, 14][Math.min(4, streak - 1)] : 1)) }
    return result
  })
}
