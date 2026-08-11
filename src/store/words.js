import { supabase } from '../lib/supabase'
import { requireCurrentUser } from '../lib/auth'
import { updateWordMemory } from '../lib/sspScheduler'
import { buildQuestionOptions } from '../lib/wordQuiz'

const learnerId = () => requireCurrentUser()
const MAX_REVIEW_SESSION = 50

function genId(prefix) {
  const random = globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
  return `${prefix}-${random}`
}

function schemaError(error) {
  if (!error) return error
  if (error.code === '42P01' || error.code === 'PGRST205' || /does not exist|schema cache/i.test(error.message || '')) {
    return new Error('单词模块数据库还没有初始化，请先运行最新版 supabase_setup.sql')
  }
  return error
}

function throwIf(error) {
  if (error) throw schemaError(error)
}

function fromBook(row, wordCount = 0) {
  return {
    id: row.id,
    name: row.name,
    dailyNewLimit: row.daily_new_limit ?? 10,
    active: row.active !== false,
    wordCount,
    createdAt: row.created_at
  }
}

function fromWord(row) {
  return {
    id: row.id,
    bookId: row.book_id,
    spelling: row.spelling,
    normalizedSpelling: row.normalized_spelling,
    chinese: row.chinese,
    partOfSpeech: row.part_of_speech || '',
    phonetic: row.phonetic || '',
    audioUrl: row.audio_url || '',
    tags: row.tags || '',
    active: row.active !== false,
    sourceOrder: row.source_order || 0,
    createdAt: row.created_at
  }
}

function toState(row, wordId = null) {
  if (!row) return null
  return {
    learner_id: row.learner_id || learnerId(),
    word_id: row.word_id || wordId,
    status: row.status || 'new',
    difficulty: Number(row.difficulty ?? 5),
    halflife_days: Number(row.halflife_days || 0),
    last_review_at: row.last_review_at,
    next_review_date: row.next_review_date,
    review_count: Number(row.review_count || 0),
    lapse_count: Number(row.lapse_count || 0),
    first_learned_at: row.first_learned_at,
    algorithm_version: row.algorithm_version
  }
}

function startOfNextDateKey(dateKey) {
  const [y, m, d] = dateKey.split('-').map(Number)
  const date = new Date(y, m - 1, d + 1)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

export async function getWordBooks() {
  const userId = learnerId()
  const { data: bookRows, error } = await supabase
    .from('word_books')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
  throwIf(error)
  if (!bookRows?.length) return []

  const { data: wordRows, error: wordError } = await supabase
    .from('words')
    .select('book_id, active')
    .eq('user_id', userId)
    .in('book_id', bookRows.map((book) => book.id))
  throwIf(wordError)
  const counts = new Map()
  for (const word of wordRows || []) {
    if (word.active !== false) counts.set(word.book_id, (counts.get(word.book_id) || 0) + 1)
  }
  return bookRows.map((book) => fromBook(book, counts.get(book.id) || 0))
}

export async function createWordBook(name, dailyNewLimit = 10) {
  const userId = learnerId()
  const cleanName = String(name || '').trim()
  if (!cleanName) throw new Error('请输入单词本名称')
  const row = {
    id: genId('book'),
    user_id: userId,
    name: cleanName,
    daily_new_limit: Math.min(100, Math.max(1, Number(dailyNewLimit) || 10)),
    active: true
  }
  const { data, error } = await supabase.from('word_books').insert(row).select().single()
  throwIf(error)
  return fromBook(data)
}

export async function updateWordBook(id, patch) {
  const userId = learnerId()
  const row = {}
  if (typeof patch.name === 'string') row.name = patch.name.trim()
  if ('dailyNewLimit' in patch) row.daily_new_limit = Math.min(100, Math.max(1, Number(patch.dailyNewLimit) || 10))
  if ('active' in patch) row.active = !!patch.active
  const { error } = await supabase.from('word_books').update(row).eq('user_id', userId).eq('id', id)
  throwIf(error)
}

export async function deleteWordBook(id) {
  const userId = learnerId()
  const { error } = await supabase.from('word_books').delete().eq('user_id', userId).eq('id', id)
  throwIf(error)
}

export async function getBookWords(bookId) {
  if (!bookId) return []
  const userId = learnerId()
  const { data, error } = await supabase
    .from('words')
    .select('*')
    .eq('user_id', userId)
    .eq('book_id', bookId)
    .order('source_order', { ascending: true })
    .order('created_at', { ascending: true })
  throwIf(error)
  return (data || []).map(fromWord)
}

export async function importWords(bookId, rows, fileName = '粘贴导入') {
  const userId = learnerId()
  const validRows = (rows || []).filter((row) => row.valid !== false)
  if (!bookId) throw new Error('请先选择单词本')
  if (!validRows.length) throw new Error('没有可以导入的单词')

  const existing = await getBookWords(bookId)
  const keys = new Set(existing.map((word) => `${word.normalizedSpelling}|${word.chinese}`))
  let order = existing.reduce((max, word) => Math.max(max, word.sourceOrder || 0), 0)
  const skipped = []
  const inserts = []
  for (const item of validRows) {
    const spelling = String(item.spelling || '').trim()
    const chinese = String(item.chinese || '').trim()
    const normalized = spelling.toLowerCase()
    const key = `${normalized}|${chinese}`
    if (!spelling || !chinese || keys.has(key)) {
      skipped.push(item)
      continue
    }
    keys.add(key)
    order += 1
    inserts.push({
      id: genId('word'),
      user_id: userId,
      book_id: bookId,
      spelling,
      normalized_spelling: normalized,
      chinese,
      part_of_speech: String(item.partOfSpeech || '').trim() || null,
      phonetic: String(item.phonetic || '').trim() || null,
      audio_url: String(item.audioUrl || '').trim() || null,
      tags: String(item.tags || '').trim() || null,
      active: true,
      source_order: order
    })
  }

  const jobId = genId('import')
  const { error: jobError } = await supabase.from('word_import_jobs').insert({
    id: jobId,
    user_id: userId,
    book_id: bookId,
    file_name: fileName,
    total_count: rows.length,
    success_count: 0,
    skipped_count: skipped.length,
    status: 'processing'
  })
  throwIf(jobError)

  try {
    for (let i = 0; i < inserts.length; i += 200) {
      const { error } = await supabase.from('words').insert(inserts.slice(i, i + 200))
      throwIf(error)
    }
    await supabase.from('word_import_jobs').update({
      success_count: inserts.length,
      status: 'completed',
      completed_at: new Date().toISOString()
    }).eq('user_id', userId).eq('id', jobId)
  } catch (error) {
    await supabase.from('word_import_jobs').update({
      status: 'failed',
      error_detail: error?.message || String(error),
      completed_at: new Date().toISOString()
    }).eq('user_id', userId).eq('id', jobId)
    throw error
  }

  return { imported: inserts.length, skipped: skipped.length }
}

export async function updateWord(id, patch) {
  const userId = learnerId()
  const row = {}
  if (typeof patch.spelling === 'string') {
    row.spelling = patch.spelling.trim()
    row.normalized_spelling = patch.spelling.trim().toLowerCase()
  }
  if (typeof patch.chinese === 'string') row.chinese = patch.chinese.trim()
  if (typeof patch.partOfSpeech === 'string') row.part_of_speech = patch.partOfSpeech.trim() || null
  if (typeof patch.phonetic === 'string') row.phonetic = patch.phonetic.trim() || null
  if (typeof patch.audioUrl === 'string') row.audio_url = patch.audioUrl.trim() || null
  if (typeof patch.tags === 'string') row.tags = patch.tags.trim() || null
  if ('active' in patch) row.active = !!patch.active
  const { error } = await supabase.from('words').update(row).eq('user_id', userId).eq('id', id)
  throwIf(error)
}

export async function deleteWord(id) {
  const userId = learnerId()
  const { error } = await supabase.from('words').delete().eq('user_id', userId).eq('id', id)
  throwIf(error)
}

export async function resetWordProgress(wordId) {
  const { error } = await supabase
    .from('learner_word_states')
    .delete()
    .eq('learner_id', learnerId())
    .eq('word_id', wordId)
  throwIf(error)
}

async function loadQueueData(dateKey) {
  const userId = learnerId()
  const { data: bookRows, error: bookError } = await supabase
    .from('word_books')
    .select('*')
    .eq('user_id', userId)
    .eq('active', true)
    .order('created_at', { ascending: true })
  throwIf(bookError)
  const books = (bookRows || []).map((book) => fromBook(book))
  if (!books.length) return { books, words: [], states: [], logs: [], newQueue: [], reviewQueue: [] }

  const { data: wordRows, error: wordError } = await supabase
    .from('words')
    .select('*')
    .eq('user_id', userId)
    .eq('active', true)
    .in('book_id', books.map((book) => book.id))
    .order('source_order', { ascending: true })
  throwIf(wordError)
  const words = (wordRows || []).map(fromWord)
  if (!words.length) return { books, words, states: [], logs: [], newQueue: [], reviewQueue: [] }

  const wordIds = words.map((word) => word.id)
  const [stateResult, logResult] = await Promise.all([
    supabase
      .from('learner_word_states')
      .select('*')
      .eq('learner_id', learnerId())
      .in('word_id', wordIds),
    supabase
      .from('word_review_logs')
      .select('word_id, mode, is_correct')
      .eq('learner_id', learnerId())
      .eq('review_date', dateKey)
  ])
  throwIf(stateResult.error)
  throwIf(logResult.error)
  const states = stateResult.data || []
  const logs = logResult.data || []
  const stateByWord = new Map(states.map((state) => [state.word_id, state]))
  const wordById = new Map(words.map((word) => [word.id, word]))

  const learnedTodayByBook = new Map()
  for (const log of logs) {
    if (log.mode !== 'learn') continue
    const word = wordById.get(log.word_id)
    if (!word) continue
    if (!learnedTodayByBook.has(word.bookId)) learnedTodayByBook.set(word.bookId, new Set())
    learnedTodayByBook.get(word.bookId).add(word.id)
  }

  const newQueue = []
  for (const book of books) {
    const learnedToday = learnedTodayByBook.get(book.id)?.size || 0
    const allowance = Math.max(0, book.dailyNewLimit - learnedToday)
    const candidates = words.filter((word) => {
      if (word.bookId !== book.id) return false
      const state = stateByWord.get(word.id)
      return !state || state.status === 'new'
    })
    newQueue.push(...candidates.slice(0, allowance))
  }

  const reviewQueue = words
    .filter((word) => {
      const state = stateByWord.get(word.id)
      return state && state.status === 'review' && state.next_review_date && state.next_review_date <= dateKey
    })
    .sort((a, b) => {
      const aDate = stateByWord.get(a.id)?.next_review_date || ''
      const bDate = stateByWord.get(b.id)?.next_review_date || ''
      return aDate.localeCompare(bDate) || a.sourceOrder - b.sourceOrder
    })

  return { books, words, states, logs, newQueue, reviewQueue }
}

export async function getWordDashboard(dateKey) {
  const data = await loadQueueData(dateKey)
  const learnedToday = new Set(data.logs.filter((log) => log.mode === 'learn').map((log) => log.word_id)).size
  const reviewedToday = new Set(data.logs.filter((log) => log.mode === 'review').map((log) => log.word_id)).size
  const correct = data.logs.filter((log) => log.is_correct).length
  return {
    available: true,
    hasWords: data.words.length > 0,
    newCount: data.newQueue.length,
    reviewCount: data.reviewQueue.length,
    learnedToday,
    reviewedToday,
    answeredToday: data.logs.length,
    correctToday: correct,
    accuracy: data.logs.length ? Math.round(correct / data.logs.length * 100) : null
  }
}

async function getOpenSession(mode, dateKey) {
  const { data, error } = await supabase
    .from('word_quiz_sessions')
    .select('*')
    .eq('learner_id', learnerId())
    .eq('mode', mode)
    .eq('session_date', dateKey)
    .eq('status', 'open')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  throwIf(error)
  return data
}

export async function getWordSession(sessionId) {
  const userId = learnerId()
  const { data: session, error: sessionError } = await supabase
    .from('word_quiz_sessions')
    .select('*')
    .eq('learner_id', userId)
    .eq('id', sessionId)
    .single()
  throwIf(sessionError)
  const { data: questionRows, error: questionError } = await supabase
    .from('word_quiz_questions')
    .select('*')
    .eq('session_id', sessionId)
    .order('position', { ascending: true })
  throwIf(questionError)
  const wordIds = [...new Set((questionRows || []).map((question) => question.word_id))]
  const { data: wordRows, error: wordError } = await supabase
    .from('words')
    .select('*')
    .eq('user_id', userId)
    .in('id', wordIds)
  throwIf(wordError)
  const wordById = new Map((wordRows || []).map((word) => [word.id, fromWord(word)]))
  return {
    id: session.id,
    mode: session.mode,
    date: session.session_date,
    status: session.status,
    questions: (questionRows || []).map((question) => ({
      id: question.id,
      sessionId: question.session_id,
      wordId: question.word_id,
      position: question.position,
      options: Array.isArray(question.options) ? question.options : [],
      correctIndex: question.correct_option,
      selectedIndex: question.selected_option,
      isCorrect: question.is_correct,
      answeredAt: question.answered_at,
      word: wordById.get(question.word_id)
    }))
  }
}

export async function getOrCreateWordSession(mode, dateKey) {
  const existing = await getOpenSession(mode, dateKey)
  if (existing) return getWordSession(existing.id)

  const queues = await loadQueueData(dateKey)
  const selected = mode === 'review'
    ? queues.reviewQueue.slice(0, MAX_REVIEW_SESSION)
    : queues.newQueue
  if (!selected.length) return null

  const sessionId = genId('session')
  const questions = selected.map((word, position) => {
    const generated = buildQuestionOptions(word, queues.words)
    return {
      id: genId('question'),
      session_id: sessionId,
      word_id: word.id,
      position,
      options: generated.options,
      correct_option: generated.correctIndex
    }
  })

  const { error: sessionError } = await supabase.from('word_quiz_sessions').insert({
    id: sessionId,
    learner_id: learnerId(),
    mode,
    session_date: dateKey,
    status: 'open'
  })
  throwIf(sessionError)
  const { error: questionError } = await supabase.from('word_quiz_questions').insert(questions)
  if (questionError) {
    await supabase.from('word_quiz_sessions').delete().eq('learner_id', learnerId()).eq('id', sessionId)
    throw schemaError(questionError)
  }
  return getWordSession(sessionId)
}

export async function answerWordQuestion(question, mode, selectedIndex, dateKey) {
  if (question.answeredAt) return { correct: question.isCorrect }
  const correct = selectedIndex === question.correctIndex
  const answeredAt = new Date()

  const { data: stateRow, error: stateError } = await supabase
    .from('learner_word_states')
    .select('*')
    .eq('learner_id', learnerId())
    .eq('word_id', question.wordId)
    .maybeSingle()
  throwIf(stateError)
  const previous = toState(stateRow, question.wordId) || {
    learner_id: learnerId(),
    word_id: question.wordId,
    difficulty: 5,
    review_count: 0,
    lapse_count: 0
  }
  const next = updateWordMemory(previous, correct, answeredAt)

  const { error: stateUpsertError } = await supabase
    .from('learner_word_states')
    .upsert(next, { onConflict: 'learner_id,word_id' })
  throwIf(stateUpsertError)

  const logRow = {
    id: genId('answer'),
    question_id: question.id,
    session_id: question.sessionId,
    learner_id: learnerId(),
    word_id: question.wordId,
    mode,
    review_date: dateKey,
    options: question.options,
    correct_option: question.correctIndex,
    selected_option: selectedIndex,
    is_correct: correct,
    state_before: stateRow || null,
    state_after: next,
    algorithm_version: next.algorithm_version,
    answered_at: answeredAt.toISOString()
  }
  const { error: logError } = await supabase.from('word_review_logs').insert(logRow)
  if (logError?.code !== '23505') throwIf(logError)

  const { error: questionError } = await supabase
    .from('word_quiz_questions')
    .update({
      selected_option: selectedIndex,
      is_correct: correct,
      answered_at: answeredAt.toISOString()
    })
    .eq('id', question.id)
    .is('selected_option', null)
  throwIf(questionError)

  return { correct, nextState: next }
}

export async function completeWordSession(sessionId) {
  const { error } = await supabase
    .from('word_quiz_sessions')
    .update({ status: 'completed', completed_at: new Date().toISOString() })
    .eq('learner_id', learnerId())
    .eq('id', sessionId)
  throwIf(error)
}

export async function getWordAdminSummary(dateKey) {
  const queues = await loadQueueData(dateKey)
  const correct = queues.logs.filter((log) => log.is_correct).length
  const { data: recentRows, error } = await supabase
    .from('word_review_logs')
    .select('word_id, review_date, mode, is_correct, answered_at')
    .eq('learner_id', learnerId())
    .eq('is_correct', false)
    .order('answered_at', { ascending: false })
    .limit(12)
  throwIf(error)
  const recentIds = [...new Set((recentRows || []).map((row) => row.word_id))]
  let wordById = new Map()
  if (recentIds.length) {
    const { data: wordRows, error: wordError } = await supabase.from('words').select('*').eq('user_id', learnerId()).in('id', recentIds)
    throwIf(wordError)
    wordById = new Map((wordRows || []).map((row) => [row.id, fromWord(row)]))
  }
  return {
    totalWords: queues.words.length,
    learnedWords: queues.states.filter((state) => state.status === 'review').length,
    dueToday: queues.reviewQueue.length,
    answeredToday: queues.logs.length,
    accuracyToday: queues.logs.length ? Math.round(correct / queues.logs.length * 100) : null,
    recentMistakes: (recentRows || []).map((row) => ({ ...row, word: wordById.get(row.word_id) })).filter((row) => row.word)
  }
}

export { startOfNextDateKey }
