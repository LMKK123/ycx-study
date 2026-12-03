import { database } from '../lib/cloudbase.js'
import { getCurrentUser, requireCurrentUser } from '../lib/auth.js'
import { decodeExerciseContent } from '../lib/exerciseTypes.js'
import { translationSummary, vocabularyKey } from '../lib/translation.js'
import { loadExerciseAttempts } from './exercises.js'
import { updateGrowth, getGrowth } from './growth.js'
import { toStudyKey, addDays, fromKey, toKey } from '../utils/date.js'

async function readAll(table, columns, user) {
  const rows = []
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await database.from(table).select(columns).eq('user_id', user).order('id').range(offset, offset + 499)
    if (error) throw error
    rows.push(...(data || []))
    if (!data || data.length < 500) return rows
  }
}
export async function getTranslationAdminData() {
  const user = requireCurrentUser()
  const [words, questionRows] = await Promise.all([
    readAll('words', 'id,spelling,chinese,book_id,active', user),
    readAll('exercise_questions', '*', user)
  ])
  const questions = questionRows.map(row => ({ ...decodeExerciseContent(row), id: row.id, stem: row.stem, active: row.active, setId: row.set_id })).filter(q => q.questionType === 'translation')
  const attempts = await loadExerciseAttempts(questions.map(q => q.id))
  if (getCurrentUser() !== user) throw new Error('账号已切换，请重新读取')
  const byId = new Map(words.map(word => [word.id, word]))
  const bySpelling = new Map()
  for (const word of words) { const key = vocabularyKey(word.spelling); bySpelling.set(key, [...(bySpelling.get(key) || []), word]) }
  const resolve = ref => ref.id ? (byId.has(ref.id) ? [byId.get(ref.id)] : []) : bySpelling.get(vocabularyKey(ref.spelling)) || []
  const used = new Set(questions.flatMap(q => q.translation.keywords.flatMap(unit => unit.words.flatMap(resolve))).map(word => word.id))
  const summary = translationSummary(attempts)
  const missing = summary.missing.map(ref => ({ ...ref, matches: resolve(ref) }))
  return { words, questions, attempts, first: summary.first, missing, unused: words.filter(word => !used.has(word.id)) }
}

export async function planTranslationWords(ids) {
  const user = requireCurrentUser(), today = toStudyKey()
  const state = await getGrowth()
  const nextDate = toKey(addDays(fromKey(today), 1))
  await updateGrowth(current => {
    if (getCurrentUser() !== user) throw new Error('账号已切换')
    const pending = current.translationReviewWords ||= {}
    for (const id of ids) pending[id] = state.days[today]?.wordProgress?.[id] || state.days[today]?.wordResults?.[id] ? nextDate : today
  })
}
