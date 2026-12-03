import { database } from '../lib/cloudbase'
import { requireCurrentUser } from '../lib/auth'
import { isCurrentWordMemory, memoryAnswerTime, scheduleWordMemory } from '../lib/wordMemory'
import { loadWordMemoryBaselines } from './wordMemory'
import { selectDueWords } from '../lib/wordScheduling'
import { buildQuestionOptions } from '../lib/wordQuiz'
import {
  createWordReinforcementQuestion,
  getWordPracticeProgress,
  isWordReinforcementQuestion
} from '../lib/wordPractice'

import { getStudyDate, toKey, toStudyKey } from '../utils/date'
import { getGrowth, updateGrowth } from './growth'
import { clozeContext } from '../lib/twoPassWords'
import { getDailyWordCandidates } from './wordLoading'
import { WORD_DAY_PASS_RULE, WORD_KNOWLEDGE_PARAMETERS, WORD_KNOWLEDGE_VERSION } from '../lib/wordKnowledge'
import { WORD_GROUP_SIZE } from '../lib/learningPlan'

const learnerId = () => requireCurrentUser()

// Queue/session views only need display + quiz fields; skip tags etc.
const QUEUE_WORD_COLUMNS = 'id, book_id, spelling, chinese, part_of_speech, phonetic, audio_url, source_order'

// Same-day queue data is reused between the dashboard and session start so a
// single click no longer runs the heaviest query multiple times.
let queueCache = null

export function invalidateQueueCache() {
  queueCache = null
}

function genId(prefix) {
  const random = globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
  return `${prefix}-${random}`
}

function schemaError(error) {
  if (!error) return error
  if (error.code === '42P01' || error.code === 'PGRST205' || /does not exist|schema cache/i.test(error.message || '')) {
    return new Error('单词模块数据库还没有初始化，请在 CloudBase 初始化最新版单词数据表')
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
  return toKey(date)
}

export async function getWordBooks() {
  const userId = learnerId()
  const { data: bookRows, error } = await database
    .from('word_books')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
  throwIf(error)
  if (!bookRows?.length) return []

  const { data: wordRows, error: wordError } = await database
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
  invalidateQueueCache()
  const cleanName = String(name || '').trim()
  if (!cleanName) throw new Error('请输入单词本名称')
  const row = {
    id: genId('book'),
    user_id: userId,
    name: cleanName,
    daily_new_limit: Math.min(100, Math.max(1, Number(dailyNewLimit) || 10)),
    active: true
  }
  const { data, error } = await database.from('word_books').insert(row).select().single()
  throwIf(error)
  return fromBook(data)
}

export async function updateWordBook(id, patch) {
  const userId = learnerId()
  invalidateQueueCache()
  const row = {}
  if (typeof patch.name === 'string') row.name = patch.name.trim()
  if ('dailyNewLimit' in patch) row.daily_new_limit = Math.min(100, Math.max(1, Number(patch.dailyNewLimit) || 10))
  if ('active' in patch) row.active = !!patch.active
  const { error } = await database.from('word_books').update(row).eq('user_id', userId).eq('id', id)
  throwIf(error)
}

export async function deleteWordBook(id) {
  const userId = learnerId()
  invalidateQueueCache()
  const { error } = await database.from('word_books').delete().eq('user_id', userId).eq('id', id)
  throwIf(error)
}

export async function getBookWords(bookId) {
  if (!bookId) return []
  const userId = learnerId()
  const { data, error } = await database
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
  invalidateQueueCache()
  const validRows = (rows || []).filter((row) => row.valid !== false)
  if (!bookId) throw new Error('请先选择单词本')
  if (!validRows.length) throw new Error('没有可以导入的单词')

  const existing = await getBookWords(bookId)
  const keys = new Set(existing.map((word) => `${word.normalizedSpelling}|${word.chinese}`))
  let order = existing.reduce((max, word) => Math.max(max, word.sourceOrder || 0), 0)
  const skipped = []
  const inserts = []
  const examples = {}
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
    if (item.example?.trim()) {
      if (!clozeContext({ spelling, chinese, example: item.example })) throw new Error(`“${spelling}”的例句没有包含完整目标词，请修改后再导入。`)
      const exampleMeaning = item.exampleMeaning?.trim() || chinese
      const exampleTranslation = item.exampleTranslation?.trim() || ''
      if (exampleTranslation && exampleTranslation.split(exampleMeaning).length !== 2) throw new Error(`“${spelling}”的中文译文须恰好包含一次例句词义。`)
      examples[inserts.at(-1).id] = { example: item.example.trim(), exampleMeaning, exampleTranslation }
    }
  }

  const jobId = genId('import')
  const { error: jobError } = await database.from('word_import_jobs').insert({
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
      const { error } = await database.from('words').insert(inserts.slice(i, i + 200))
      throwIf(error)
    }
    if (Object.keys(examples).length) await updateGrowth(state => { state.wordExamples = { ...state.wordExamples, ...examples } })
    await database.from('word_import_jobs').update({
      success_count: inserts.length,
      status: 'completed',
      completed_at: new Date().toISOString()
    }).eq('user_id', userId).eq('id', jobId)
  } catch (error) {
    await database.from('word_import_jobs').update({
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
  invalidateQueueCache()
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
  const { error } = await database.from('words').update(row).eq('user_id', userId).eq('id', id)
  throwIf(error)
}

export async function deleteWord(id) {
  const userId = learnerId()
  invalidateQueueCache()
  const { error } = await database.from('words').delete().eq('user_id', userId).eq('id', id)
  throwIf(error)
}

export async function resetWordProgress(wordId) {
  return resetWordProgressBatch([wordId])
}

export async function resetWordProgressBatch(wordIds) {
  const ids = [...new Set((wordIds || []).filter(Boolean))]
  if (!ids.length) return
  invalidateQueueCache()
  const resetAt = new Date().toISOString()
  const user = learnerId()
  await updateGrowth(state => {
    const reset = new Set(ids)
    const dayKey = toStudyKey()
    const day = state.days[dayKey] ||= {}
    day.wordProgress ||= {}
    for (const wordId of ids) {
      if (state.wordMemory) delete state.wordMemory[wordId]
      if (state.wordKnowledge) delete state.wordKnowledge[wordId]
      ;(state.wordKnowledgeResetAt ||= {})[wordId] = resetAt
      day.wordProgress[wordId] = {
        version: WORD_KNOWLEDGE_VERSION, passRule: WORD_DAY_PASS_RULE,
        parameters: { ...WORD_KNOWLEDGE_PARAMETERS },
        initialPrior: WORD_KNOWLEDGE_PARAMETERS.initial, posterior: WORD_KNOWLEDGE_PARAMETERS.initial,
        prior: WORD_KNOWLEDGE_PARAMETERS.initial, score: WORD_KNOWLEDGE_PARAMETERS.initial * 100, errors: 0, attempts: 0,
        firstSeen: false, secondSeen: false, passed: false
      }
    }
    for (const day of Object.values(state.days)) {
      for (const wordId of ids) if (day.wordResults?.[wordId]) day.wordResults[wordId].synced = true
    }
    const plan = day.wordPlan
    if (plan?.groups?.length) {
      plan.groups = plan.groups.map((sessionId, groupIndex) => {
        if (!sessionId) return sessionId
        const groupIds = plan.ids.slice(groupIndex * WORD_GROUP_SIZE, (groupIndex + 1) * WORD_GROUP_SIZE)
        return groupIds.some(wordId => reset.has(wordId)) ? null : sessionId
      })
    }
  })
  for (let offset = 0; offset < ids.length; offset += 100) {
    const { error } = await database.from('learner_word_states').delete()
      .eq('learner_id', user).in('word_id', ids.slice(offset, offset + 100))
    throwIf(error)
  }
}

export async function getAllActiveWords(dateKey = toStudyKey()) {
  invalidateQueueCache()
  return (await loadQueueData(dateKey)).words
}

async function fetchQueueData(dateKey) {
  const userId = learnerId()
  // One parallel round trip: books + active words (needed columns only) +
  // this learner's states (indexed by learner_id, no giant .in() URL) + today's logs.
  const [bookResult, wordResult, stateResult, logResult, sessionResult] = await Promise.all([
    database
      .from('word_books')
      .select('*')
      .eq('user_id', userId)
      .eq('active', true)
      .order('created_at', { ascending: true }),
    database
      .from('words')
      .select(QUEUE_WORD_COLUMNS)
      .eq('user_id', userId)
      .eq('active', true)
      .order('source_order', { ascending: true }),
    database
      .from('learner_word_states')
      .select('word_id, status, next_review_date, last_review_at, halflife_days, difficulty, review_count, lapse_count')
      .eq('learner_id', userId),
    database
      .from('word_review_logs')
      .select('word_id, mode, is_correct')
      .eq('learner_id', userId)
      .eq('review_date', dateKey),
    database
      .from('word_quiz_sessions')
      .select('id, mode, status, word_quiz_questions(id, word_id, selected_option, is_correct)')
      .eq('learner_id', userId)
      .eq('session_date', dateKey)
  ])
  throwIf(bookResult.error)
  throwIf(wordResult.error)
  throwIf(stateResult.error)
  throwIf(logResult.error)
  throwIf(sessionResult.error)

  const books = (bookResult.data || []).map((book) => fromBook(book))
  const bookIds = new Set(books.map((book) => book.id))
  const words = (wordResult.data || []).map(fromWord).filter((word) => bookIds.has(word.bookId))
  if (!words.length) return { books, words, states: [], logs: [], sessions: sessionResult.data || [], newQueue: [], reviewQueue: [] }

  const states = stateResult.data || []
  const logs = logResult.data || []
  const sessions = sessionResult.data || []
  const wordById = new Map(words.map((word) => [word.id, word]))
  // States come back for the whole learner; keep only active words so the
  // queue and admin counts stay scoped to enabled books.
  const scopedStates = states.filter((state) => wordById.has(state.word_id))
  const stateByWord = new Map(scopedStates.map((state) => [state.word_id, state]))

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

  const reviewQueue = selectDueWords(words, scopedStates, dateKey)

  return { books, words, states: scopedStates, logs, sessions, newQueue, reviewQueue }
}

async function loadQueueData(dateKey) {
  const key = `${learnerId()}|${dateKey}`
  if (queueCache?.key === key) return queueCache.promise
  const promise = fetchQueueData(dateKey)
  queueCache = { key, promise }
  promise.catch(() => {
    if (queueCache?.promise === promise) queueCache = null
  })
  return promise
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

export async function getWordPlanCandidates(dateKey, requiredIds = [], target = 55) {
  const compact = requiredIds.length <= 110 ? await getDailyWordCandidates(dateKey, requiredIds) : null
  // The compact RPC is capped at 55 candidates per queue. Larger configured
  // totals require the existing read-only full queue; never infer a new-word
  // gap from a truncated review queue.
  if (compact && target <= 55) {
    const words = compact.words.map(fromWord)
    const byId = new Map(words.map(word => [word.id, word]))
    return {
      words, states: [], logs: compact.logs || [],
      newQueue: (compact.new_ids || []).map(id => byId.get(id)).filter(Boolean),
      reviewQueue: (compact.review_ids || []).map(id => byId.get(id)).filter(Boolean),
      reviewTotal: compact.review_total || 0
    }
  }
  invalidateQueueCache()
  const data = await loadQueueData(dateKey)
  const states = new Map(data.states.map(state => [state.word_id, state]))
  // The redesigned daily plan has one global new-word budget, not one per book.
  return { ...data, newQueue: data.words.filter(word => !states.has(word.id) || states.get(word.id).status === 'new') }
}

async function getOpenSession(mode, dateKey) {
  const { data, error } = await database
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
  // Session + questions + words come back in a single nested query.
  const { data: session, error: sessionError } = await database
    .from('word_quiz_sessions')
    .select(`*, word_quiz_questions(*, word:words(${QUEUE_WORD_COLUMNS}))`)
    .eq('learner_id', userId)
    .eq('id', sessionId)
    .single()
  throwIf(sessionError)
  const questionRows = [...(session.word_quiz_questions || [])]
    .sort((a, b) => a.position - b.position)
  return {
    id: session.id,
    mode: session.mode,
    date: session.session_date,
    status: session.status,
    questions: questionRows.map((question) => ({
      id: question.id,
      sessionId: question.session_id,
      wordId: question.word_id,
      position: question.position,
      options: Array.isArray(question.options) ? question.options : [],
      correctIndex: question.correct_option,
      selectedIndex: question.selected_option,
      isCorrect: question.is_correct,
      answeredAt: question.answered_at,
      word: question.word ? fromWord(question.word) : undefined
    }))
  }
}

function buildSessionQuestions(words, allWords, sessionId, startPosition = 0) {
  return words.map((word, index) => {
    const generated = buildQuestionOptions(word, allWords)
    return {
      id: genId('question'),
      session_id: sessionId,
      word_id: word.id,
      position: startPosition + index,
      options: generated.options,
      correct_option: generated.correctIndex
    }
  })
}

// Fallback when the queue data cannot be refreshed: reshuffle the original
// options so the retry does not look identical at a glance.
function reshuffleOptions(question) {
  const correctText = question.options[question.correctIndex]
  const options = [...question.options]
  for (let i = options.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[options[i], options[j]] = [options[j], options[i]]
  }
  return { options, correctIndex: options.indexOf(correctText) }
}

// 错词重新排队：重考题写入库后刷新页面也能继续考；在当次会话里的展示位置
// 由前端穿插决定（隔几道题再考），position 只保证落库顺序不冲突。
export async function createRetryQuestion(session, failedQuestion, dateKey, position = null) {
  let generated
  generated = reshuffleOptions(failedQuestion)
  const nextPosition = Number.isInteger(position) && position >= 0
    ? position
    : session.questions.reduce(
      (maximum, item) => Math.max(maximum, item.position),
      -1
    ) + 1
  const row = {
    id: genId('question'),
    session_id: session.id,
    word_id: failedQuestion.wordId,
    position: nextPosition,
    options: generated.options,
    correct_option: generated.correctIndex
  }
  const { error } = await database.from('word_quiz_questions').insert(row)
  throwIf(error)
  return {
    id: row.id,
    sessionId: session.id,
    wordId: failedQuestion.wordId,
    position: nextPosition,
    options: generated.options,
    correctIndex: generated.correctIndex,
    selectedIndex: null,
    isCorrect: null,
    answeredAt: null,
    word: failedQuestion.word
  }
}

// 单个单词的今日进度：今天被考察了几次、答对了几次。
export async function getWordTodayAttempts(wordId, dateKey) {
  const { data, error } = await database
    .from('word_review_logs')
    .select('is_correct')
    .eq('learner_id', learnerId())
    .eq('word_id', wordId)
    .eq('review_date', dateKey)
  throwIf(error)
  const rows = data || []
  return { answered: rows.length, correct: rows.filter((row) => row.is_correct).length }
}

async function fillOpenReviewSession(sessionId, dateKey, preloadedQueues = null) {
  const [session, queues] = await Promise.all([
    getWordSession(sessionId),
    preloadedQueues || loadQueueData(dateKey)
  ])
  const existingWordIds = new Set(session.questions.map((question) => question.wordId))
  const missingWords = queues.reviewQueue.filter((word) => !existingWordIds.has(word.id))
  if (!missingWords.length) return session

  const nextPosition = session.questions.reduce(
    (maximum, question) => Math.max(maximum, question.position),
    -1
  ) + 1
  const questions = buildSessionQuestions(
    missingWords,
    queues.words,
    sessionId,
    nextPosition
  )
  const { error } = await database.from('word_quiz_questions').insert(questions)
  throwIf(error)
  return getWordSession(sessionId)
}

export async function getOrCreateWordSession(mode, dateKey) {
  // The queue data is needed for the dashboard afterwards anyway (cached),
  // so fetching it alongside the open-session lookup costs nothing extra.
  const [existing, queues] = await Promise.all([
    getOpenSession(mode, dateKey),
    loadQueueData(dateKey)
  ])
  if (existing) {
    return mode === 'review'
      ? fillOpenReviewSession(existing.id, dateKey, queues)
      : getWordSession(existing.id)
  }

  const selected = mode === 'review'
    ? queues.reviewQueue
    : queues.newQueue
  if (!selected.length) return null

  const sessionId = genId('session')
  const questions = buildSessionQuestions(selected, queues.words, sessionId)

  const { error: sessionError } = await database.from('word_quiz_sessions').insert({
    id: sessionId,
    learner_id: learnerId(),
    mode,
    session_date: dateKey,
    status: 'open'
  })
  throwIf(sessionError)
  const { error: questionError } = await database.from('word_quiz_questions').insert(questions)
  if (questionError) {
    await database.from('word_quiz_sessions').delete().eq('learner_id', learnerId()).eq('id', sessionId)
    throw schemaError(questionError)
  }
  return getWordSession(sessionId)
}

export async function answerWordQuestion(question, mode, selectedIndex, dateKey, assisted = false) {
  if (question.answeredAt) return { correct: question.isCorrect }
  const user = learnerId()
  const checkUser = () => { if (learnerId() !== user) throw new Error('账号已切换，请重新进入学习。') }
  invalidateQueueCache()
  const correct = selectedIndex === question.correctIndex && !assisted
  const answeredAt = new Date()

  const { data: stateRow, error: stateError } = await database
    .from('learner_word_states')
    .select('*')
    .eq('learner_id', learnerId())
    .eq('word_id', question.wordId)
    .maybeSingle()
  throwIf(stateError)
  checkUser()
  const previous = toState(stateRow, question.wordId) || {
    learner_id: learnerId(),
    word_id: question.wordId,
    difficulty: 5,
    review_count: 0,
    lapse_count: 0
  }
  const profile = await getGrowth()
  checkUser()
  const baseline = (await loadWordMemoryBaselines(profile, [question.wordId], { [question.wordId]: previous }))[question.wordId]
  checkUser()
  const saved = await updateGrowth(state => {
    checkUser()
    const day = state.days[dateKey] ||= {}
    if (day.wordMemoryEvents?.[question.id]) return day.wordMemoryEvents[question.id]
    const recent = Object.values(state.days).flatMap(d => [...Object.values(d.wordMemoryEvents || {}), ...Object.values(d.wordEvents || {})])
      .filter(e => e.log.word_id === question.wordId && Date.parse(e.log.answered_at) <= +answeredAt)
      .sort((a,b) => Date.parse(b.log.answered_at) - Date.parse(a.log.answered_at))[0]
    const before = recent?.state?.last_review_at > (previous.last_review_at || '') ? recent.state : previous
    const stored = state.wordMemory?.[question.wordId]
    const card = [stored, baseline?.card].filter(c => isCurrentWordMemory(c) && (!memoryAnswerTime(c) || Date.parse(memoryAnswerTime(c)) <= +answeredAt))
      .sort((a,b) => (Date.parse(memoryAnswerTime(b)) || 0) - (Date.parse(memoryAnswerTime(a)) || 0))[0] || stored
    const errors = new Set([...Object.values(day.wordMemoryEvents || {}), ...Object.values(day.wordEvents || {})]
      .filter(e => e.log.word_id === question.wordId && !e.log.is_correct).map(e => e.log.question_id)).size + (correct ? 0 : 1)
    const memory = scheduleWordMemory(card, before, correct, errors, answeredAt)
    if (stored && !isCurrentWordMemory(stored)) (state.wordMemoryArchive ||= {})[question.wordId] ||= { card: structuredClone(stored), archivedAt: answeredAt.toISOString() }
    if (!memoryAnswerTime(stored) || Date.parse(memoryAnswerTime(stored)) <= +answeredAt) (state.wordMemory ||= {})[question.wordId] = memory.card
    const event = { standalone: true, state: memory.state, log: {
      id: `answer-${question.id}`, question_id: question.id, session_id: question.sessionId,
      learner_id: user, word_id: question.wordId, mode, review_date: dateKey,
      options: question.options, correct_option: question.correctIndex, selected_option: selectedIndex,
      is_correct: correct, state_before: { ...before, fsrs: memory.observation.card_before },
      state_after: { ...memory.state, fsrs: memory.card, rating: memory.rating, memory_observation: memory.observation },
      algorithm_version: memory.state.algorithm_version, answered_at: answeredAt.toISOString()
    } }
    ;(day.wordMemoryEvents ||= {})[question.id] = event
    return event
  })
  const next = saved.result.state

  const logRow = saved.result.log
  const { projectWordEvent } = await import('./wordAnswerOutbox')
  await projectWordEvent(saved.result)

  return { correct: logRow.is_correct, nextState: next }
}

export async function completeWordSession(sessionId) {
  const { error } = await database
    .from('word_quiz_sessions')
    .update({ status: 'completed', completed_at: new Date().toISOString() })
    .eq('learner_id', learnerId())
    .eq('id', sessionId)
  throwIf(error)
}

export async function getWordAdminSummary(dateKey) {
  const queues = await loadQueueData(dateKey)
  const correct = queues.logs.filter((log) => log.is_correct).length
  const { data: recentRows, error } = await database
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
    const { data: wordRows, error: wordError } = await database.from('words').select('*').eq('user_id', learnerId()).in('id', recentIds)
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

function dateKeyDaysAgo(days) {
  const date = getStudyDate()
  date.setDate(date.getDate() - days)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

// Derive a coarse mastery level from the SSP state without touching the
// algorithm: weak words are surfaced first, then progress by review depth.
// dhp-web-v2 把目标保持率提到 0.9，半衰期对应的间隔整体变短，
// "已掌握"的半衰期阈值随之从 14 天提高到 30 天（约对应 4~5 天间隔）。
export function wordMasteryLevel(state) {
  if (!state || !Number(state.review_count)) return 'untouched'
  const reviews = Number(state.review_count || 0)
  const lapses = Number(state.lapse_count || 0)
  if (lapses >= 2 || lapses / reviews > 0.4) return 'weak'
  if (reviews < 3) return 'learning'
  if (Number(state.halflife_days || 0) >= 30) return 'mastered'
  return 'consolidating'
}

export const MASTERY_LEVELS = [
  { key: 'weak', label: '重新学习', emoji: '↻' },
  { key: 'learning', label: '学习中', emoji: '🌱' },
  { key: 'consolidating', label: '复习中', emoji: '🌿' },
  { key: 'mastered', label: '稳定性较高', emoji: '🌳' },
  { key: 'untouched', label: '未开始', emoji: '🪴' }
]

export async function getWordMasteryOverview(trendDays = 7) {
  const userId = learnerId()
  const sinceKey = dateKeyDaysAgo(trendDays - 1)
  const [bookResult, wordResult, stateResult, logResult] = await Promise.all([
    database
      .from('word_books')
      .select('id, name, active')
      .eq('user_id', userId)
      .order('created_at', { ascending: true }),
    database
      .from('words')
      .select(QUEUE_WORD_COLUMNS)
      .eq('user_id', userId)
      .eq('active', true)
      .order('source_order', { ascending: true }),
    database
      .from('learner_word_states')
      .select('word_id, status, difficulty, halflife_days, last_review_at, next_review_date, review_count, lapse_count')
      .eq('learner_id', userId),
    database
      .from('word_review_logs')
      .select('word_id, review_date, mode, is_correct')
      .eq('learner_id', userId)
      .gte('review_date', sinceKey)
  ])
  throwIf(bookResult.error)
  throwIf(wordResult.error)
  throwIf(stateResult.error)
  throwIf(logResult.error)

  const stateByWord = new Map((stateResult.data || []).map((state) => [state.word_id, state]))
  const memoryData = await (await import('./wordInsights')).getWordInsights()
  const memoryByWord = new Map(memoryData.entries.map(entry => [entry.word.id, entry.memory]))

  const entries = (wordResult.data || []).map(fromWord).map((word) => {
    const state = stateByWord.get(word.id) || null
    const memory = memoryByWord.get(word.id)
    const level = memory?.phase === 'Relearning' ? 'weak' : memory?.phase === 'Learning' ? 'learning'
      : memory?.phase === 'Review' ? memory.stabilityDays >= 30 ? 'mastered' : 'consolidating' : 'untouched'
    const retention = memory?.recall == null ? null : Math.round(memory.recall * 100)
    return {
      word,
      level,
      retention,
      memory,
      reviewCount: Number(state?.review_count || 0),
      lapseCount: Number(state?.lapse_count || 0),
      nextReviewDate: state?.next_review_date || null,
      lastReviewAt: state?.last_review_at || null
    }
  })

  const emptyCounts = () => ({ weak: 0, learning: 0, consolidating: 0, mastered: 0, untouched: 0 })
  const levelCounts = emptyCounts()
  const bookMap = new Map((bookResult.data || []).map((book) => [
    book.id,
    { id: book.id, name: book.name, active: book.active !== false, total: 0, counts: emptyCounts() }
  ]))
  for (const entry of entries) {
    levelCounts[entry.level] += 1
    const book = bookMap.get(entry.word.bookId)
    if (!book) continue
    book.total += 1
    book.counts[entry.level] += 1
  }

  const trendByDate = new Map()
  for (let i = trendDays - 1; i >= 0; i--) {
    const key = dateKeyDaysAgo(i)
    trendByDate.set(key, { date: key, learnedIds: new Set(), reviewedIds: new Set(), answered: 0, correct: 0 })
  }
  for (const log of logResult.data || []) {
    const day = trendByDate.get(log.review_date)
    if (!day) continue
    day.answered += 1
    if (log.is_correct) day.correct += 1
    if (log.mode === 'learn') day.learnedIds.add(log.word_id)
    else day.reviewedIds.add(log.word_id)
  }
  const trend = [...trendByDate.values()].map((day) => ({
    date: day.date,
    learned: day.learnedIds.size,
    reviewed: day.reviewedIds.size,
    answered: day.answered,
    accuracy: day.answered ? Math.round(day.correct / day.answered * 100) : null
  }))

  return {
    entries,
    levelCounts,
    books: [...bookMap.values()].filter((book) => book.total > 0),
    recalls: memoryData.recalls,
    trend
  }
}
