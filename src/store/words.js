// Supabase data layer for the vocabulary module.
import { supabase } from '../lib/supabase'
import { parseCard, validateCard } from '../utils/wordParse'
import { startDateTimestamp } from '../utils/wordSchedule'

function genId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

export function parseWordImport(text) {
  const blocks = text.split(/^\s*-{3,}\s*$/m)
  const cards = []
  const errors = []

  for (let index = 0; index < blocks.length; index++) {
    const block = blocks[index].trim()
    if (!block) continue
    const enMatch = block.match(/^\s*EN\s*[:：]\s*(.+)\s*$/im)
    const cnMatch = block.match(/^\s*CN\s*[:：]\s*(.+)\s*$/im)
    if (!enMatch || !cnMatch) {
      errors.push(`第 ${index + 1} 张卡片缺少 EN: 或 CN: 行`)
      continue
    }
    const en = enMatch[1].trim()
    const cn = cnMatch[1].trim()
    const validation = validateCard(en, cn)
    if (!validation.valid) {
      errors.push(`第 ${index + 1} 张卡片：${validation.errors.join('；')}`)
      continue
    }
    const parsed = parseCard(en, cn)
    cards.push({ en, cn, word: parsed.enAnswer })
  }

  return { cards, errors }
}

// Bulk import from pasted text. The import is intentionally all-or-nothing so a
// malformed card never becomes a broken exercise.
export async function importWords(text, startDate) {
  const { cards, errors } = parseWordImport(text)
  if (errors.length > 0) throw new Error(errors.slice(0, 3).join('\n'))
  if (cards.length === 0) throw new Error('没有识别到有效卡片，请检查固定格式')
  const createdAt = startDateTimestamp(startDate)
  const rows = cards.map((card) => ({ id: genId(), ...card, created_at: createdAt }))
  const { error } = await supabase.from('words').insert(rows)
  if (error) throw error
  return rows.length
}

export async function getWords() {
  const { data, error } = await supabase
    .from('words')
    .select('*')
    .order('created_at', { ascending: true })
  if (error) throw error
  return data || []
}

export async function getWordCount() {
  const { count, error } = await supabase
    .from('words')
    .select('*', { count: 'exact', head: true })
  if (error) throw error
  return count || 0
}

export async function deleteWord(id) {
  await supabase.from('word_exam').delete().eq('word_id', id)
  const { error } = await supabase.from('words').delete().eq('id', id)
  if (error) throw error
}

// Map of word_id -> the latest scheduled exam result plus cumulative errors.
export async function getExamStats() {
  const { data, error } = await supabase.from('word_exam').select('*')
  if (error) throw error
  const map = {}
  for (const r of data || []) {
    map[r.word_id] = {
      attempted: !!r.attempted,
      passed: !!r.passed,
      errorCount: r.error_count || 0,
      updatedAt: r.updated_at
    }
  }
  return map
}

// Record one exam result. errorDelta is 0, 1 or 2 (one point per wrong side).
export async function recordExam(wordId, { passed, errorDelta }) {
  const { data } = await supabase
    .from('word_exam')
    .select('error_count')
    .eq('word_id', wordId)
    .maybeSingle()
  const prev = data ? data.error_count || 0 : 0
  const row = {
    word_id: wordId,
    attempted: true,
    passed: !!passed,
    error_count: prev + Math.max(0, Number(errorDelta) || 0),
    updated_at: new Date().toISOString()
  }
  const { error } = await supabase.from('word_exam').upsert(row)
  if (error) throw error
}

// Reset all exam progress (optional maintenance from ranking view).
export async function resetExam() {
  const { error } = await supabase.from('word_exam').delete().neq('word_id', '')
  if (error) throw error
}
