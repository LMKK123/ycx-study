import { translationAnswerText } from '../lib/translation.js'
import { pendingTranslationAttempts } from './translationOutbox.js'
import { database, MEDIA_BUCKET } from '../lib/cloudbase'
import { trackCloudOperation } from './cloudSync'
import { requireCurrentUser } from '../lib/auth'
import { summarizeExerciseAttempts, newExerciseIds } from '../lib/exerciseProgress'
import { exerciseDayProgress } from '../lib/exerciseKnowledge'
import { addDays, fromKey, toKey, toStudyKey } from '../utils/date'
import { CLASSROOM_SET_PREFIX, CLASSROOM_NAME_PREFIX, matchesExerciseScope } from '../lib/exerciseScope'
import { decodeExerciseContent, encodeExerciseContent, evaluateExerciseAnswer, isTextExercise, exerciseCorrectText, RECORDING_PREFIX } from '../lib/exerciseTypes'
import { validateDailyExercisePackage, validateExerciseRows } from '../lib/exerciseImport'
import { hasReadAloudMetadata } from '../lib/readAloudConfig.js'
import { getGrowth, updateGrowth } from './growth'
import { isExerciseDeferred, pendingExerciseDeferrals } from '../lib/exerciseSchedule'
import { buildExerciseDailyReport } from '../lib/exerciseDailyReport'
import { buildClassroomModules } from '../lib/classroomModules'

const pendingExerciseAnswers = new Map()
const STUDY_CARD_CONTENT_PREFIX = '@study-card-content/v1:'

function encodeStudyCardCaption(card) {
  const caption = String(card?.caption || '').trim()
  if (!hasReadAloudMetadata(card)) return caption
  const payload = { caption }
  if (card.readAloud !== undefined) payload.readAloud = card.readAloud
  if (card.autoPlay !== undefined) payload.autoPlay = card.autoPlay
  return STUDY_CARD_CONTENT_PREFIX + JSON.stringify(payload)
}

function genId(prefix) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

function throwIf(error) {
  if (!error) return
  if (error.code === '42P01' || /Could not find the table/i.test(error.message || '')) {
    throw new Error('习题数据表还未创建，请在 CloudBase 初始化习题数据表')
  }
  if (error.code === 'PGRST204' || /Could not find the '(word_pairs|question_type|text_answer)' column/i.test(error.message || '')) {
    throw new Error('习题数据库还是旧版本，请在 CloudBase 升级习题数据表')
  }
  throw error
}

function fromSet(row) {
  return {
    id: row.id,
    name: matchesExerciseScope(row, 'classroom') && row.name.startsWith(CLASSROOM_NAME_PREFIX) ? row.name.slice(CLASSROOM_NAME_PREFIX.length) : row.name,
    description: row.description || '',
    active: row.active !== false,
    createdAt: row.created_at
  }
}

function fromQuestion(row, setById = new Map()) {
  return {
    itemType: 'question',
    id: row.id,
    setId: row.set_id,
    setName: setById.get(row.set_id)?.name || '',
    ...decodeExerciseContent(row),
    stem: row.stem,
    explanation: row.explanation || '',
    active: row.active !== false,
    sourceOrder: row.source_order || 0,
    createdAt: row.created_at
  }
}

function fromStudyCard(row, setById = new Map()) {
  const storedCaption = String(row.caption || '')
  let cardContent = { caption: storedCaption }
  const cardPrefix = STUDY_CARD_CONTENT_PREFIX
  if (storedCaption.startsWith(cardPrefix)) {
    try { cardContent = JSON.parse(storedCaption.slice(cardPrefix.length)) }
    catch { cardContent = { caption: storedCaption } }
  }
  return {
    id: row.id,
    itemType: 'study_card',
    setId: row.set_id,
    setName: setById.get(row.set_id)?.name || '',
    imageUrl: row.image_url || '',
    wordPairs: Array.isArray(row.word_pairs)
      ? row.word_pairs.slice(0, 5).map((pair) => ({
          ...pair,
          left: String(pair?.left || '').trim(),
          right: String(pair?.right || '').trim(),
          chinese: String(pair?.chinese || '').trim()
        })).filter((pair) => pair.left && pair.right)
      : [],
    caption: cardContent.caption || '',
    ...(cardContent.readAloud !== undefined ? { readAloud: cardContent.readAloud } : {}),
    ...(cardContent.autoPlay !== undefined ? { autoPlay: cardContent.autoPlay } : {}),
    targetQuestionId: row.target_question_id || null,
    active: row.active !== false,
    sourceOrder: row.source_order || 0,
    createdAt: row.created_at
  }
}

function mergeItems(questions, studyCards) {
  return [...questions, ...studyCards].sort((a, b) => (
    (a.setOrder || 0) - (b.setOrder || 0) ||
    a.sourceOrder - b.sourceOrder ||
    String(a.createdAt || '').localeCompare(String(b.createdAt || ''))
  ))
}

async function loadActiveContent(scope = 'daily', setId = null, { includeArchived = false } = {}) {
  const userId = requireCurrentUser()
  const { data: setRows, error: setError } = await database
    .from('exercise_sets')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: true })
  throwIf(setError)
  const sets = (setRows || []).filter(row => (includeArchived || row.active !== false) && matchesExerciseScope(row, scope) && (!setId || row.id === setId)).map(fromSet)
  sets.forEach((set, index) => { set.sortOrder = index })
  if (!sets.length) return { sets, questions: [], studyCards: [], items: [] }

  const setById = new Map(sets.map((set) => [set.id, set]))
  const [questionResult, cardResult] = await Promise.all([
    database
      .from('exercise_questions')
      .select('*')
      .eq('user_id', userId)
      .in('set_id', sets.map((set) => set.id))
      .order('source_order', { ascending: true })
      .order('created_at', { ascending: true }),
    database
      .from('exercise_study_cards')
      .select('*')
      .eq('user_id', userId)
      .eq('active', true)
      .in('set_id', sets.map((set) => set.id))
      .order('source_order', { ascending: true })
      .order('created_at', { ascending: true })
  ])
  throwIf(questionResult.error)
  throwIf(cardResult.error)
  const questions = (questionResult.data || []).filter(row => includeArchived || row.active !== false).map((row) => ({ ...fromQuestion(row, setById), archived: row.active === false || setById.get(row.set_id)?.active === false, setOrder: setById.get(row.set_id)?.sortOrder || 0 }))
  const studyCards = (cardResult.data || []).map((row) => ({ ...fromStudyCard(row, setById), setOrder: setById.get(row.set_id)?.sortOrder || 0 }))
  const items = mergeItems(questions, studyCards)
  const questionCountBySet = new Map()
  items.forEach((item) => {
    if (item.itemType !== 'question') return
    const nextNumber = (questionCountBySet.get(item.setId) || 0) + 1
    questionCountBySet.set(item.setId, nextNumber)
    item.setQuestionNumber = nextNumber
  })
  return { sets, questions, studyCards, items }
}

export async function loadExerciseAttempts(questionIds, dateKey = null) {
  if (!questionIds.length) return []
  const attempts = []
  for (let offset = 0; ; offset += 500) {
    let query = database
      .from('exercise_attempts')
      .select('*')
      .eq('learner_id', requireCurrentUser())
      .in('question_id', questionIds)
      .order('answered_at', { ascending: true })
      .order('id', { ascending: true })
    if (dateKey) query = query.eq('attempt_date', dateKey)
    const { data, error } = await query.range(offset, offset + 499)
    throwIf(error)
    attempts.push(...(data || []))
    if (!data || data.length < 500) {
      const merged = new Map(attempts.map(a => [a.id, a]))
      for (const a of pendingTranslationAttempts()) if (questionIds.includes(a.question_id) && (!dateKey || a.attempt_date === dateKey)) merged.set(a.id, a)
      return [...merged.values()].sort((a, b) => String(a.answered_at).localeCompare(String(b.answered_at)) || String(a.id).localeCompare(String(b.id)))
    }
  }
}
const loadAttempts = loadExerciseAttempts

/** 最近七个学习日的作答量。 */
export async function getRecentExerciseActivity(todayKey = toStudyKey(), scope = 'daily') {
  const dailySets = new Set((await getExerciseSets(scope)).map(set => set.id))
  const dates = Array.from({ length: 7 }, (_, index) =>
    toKey(addDays(fromKey(todayKey), index - 6)))
  const attempts = []
  // CloudBase limits a single response; page through the seven-day window so
  // the chart includes every answer on busy days.
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await database.from('exercise_attempts')
      .select('id,set_id,question_id,attempt_date,answered_at,is_correct')
      .eq('learner_id', requireCurrentUser())
      .gte('attempt_date', dates[0]).lte('attempt_date', todayKey)
      .order('answered_at', { ascending: true })
      .order('id', { ascending: true })
      .range(offset, offset + 499)
    throwIf(error)
    attempts.push(...(data || []).filter(attempt => dailySets.has(attempt.set_id)))
    if (!data || data.length < 500) break
  }

  const counts = new Map(dates.map(date => [date, { date, correct: 0, wrong: 0 }]))
  attempts.forEach(attempt => {
    const day = counts.get(attempt.attempt_date)
    if (day) day[attempt.is_correct ? 'correct' : 'wrong']++
  })

  return { days: dates.map(date => counts.get(date)) }
}

export async function getClassroomModules(dateKey) {
  const { sets, questions } = await loadActiveContent('classroom')
  const attempts = await loadAttempts(questions.map(q => q.id))
  return buildClassroomModules(sets, questions, attempts, dateKey)
}

export async function getExerciseSets(scope = 'daily') {
  const { data, error } = await database
    .from('exercise_sets')
    .select('*')
    .eq('user_id', requireCurrentUser())
    .order('created_at', { ascending: true })
  throwIf(error)
  return (data || []).filter(row => matchesExerciseScope(row, scope)).map(fromSet)
}

// Archive only the selected row. Set restoration must preserve individually
// archived questions, attached cards, attempts and scheduling history.
async function setExerciseArchived(table, id, archived) {
  const user = requireCurrentUser()
  const { data, error } = await database.from(table).update({ active: !archived })
    .eq('user_id', user).eq('id', id).select('id,active').maybeSingle()
  throwIf(error)
  if (requireCurrentUser() !== user) throw new Error('账号已切换，请重新进入习题管理')
  if (!data) throw new Error('内容已删除或不可用，请刷新列表')
  return data.active !== false
}

export const setExerciseQuestionArchived = (id, archived = true) => setExerciseArchived('exercise_questions', id, archived)
export const setExerciseSetArchived = (id, archived = true) => setExerciseArchived('exercise_sets', id, archived)

export async function createExerciseSet(name, description = '', scope = 'daily', { active = true } = {}) {
  const trimmed = String(name || '').trim()
  if (!trimmed) throw new Error('请输入习题集名称')
  const row = {
    id: genId(scope === 'classroom' ? CLASSROOM_SET_PREFIX.slice(0, -1) : 'set'),
    user_id: requireCurrentUser(),
    // The existing schema has a unique (user_id, name) constraint. Reserve a
    // stored name as well, so daily and classroom libraries can share a title.
    name: scope === 'classroom' ? `${CLASSROOM_NAME_PREFIX}${trimmed}` : trimmed,
    description: String(description || '').trim() || null,
    active
  }
  const { error } = await database.from('exercise_sets').insert(row)
  throwIf(error)
  return row.id
}

export async function deleteExerciseSet(id) {
  const userId = requireCurrentUser()
  return trackCloudOperation(userId, `exercise-delete-set:${id}`, async () => {
    const { error } = await database
      .from('exercise_sets')
      .delete()
      .eq('user_id', userId)
      .eq('id', id)
    throwIf(error)
    try { await removeDeletedExerciseSnapshots({ setId: id }, userId) }
    catch (error) {
      // The table delete already committed. Keep it hidden and offer a cleanup
      // retry rather than bringing back a set whose questions no longer exist.
      throw Object.assign(new Error(`习题集已删除，学习安排同步失败：${error?.message || String(error)}`), { exerciseSetDeleted: true })
    }
  })
}

async function removeDeletedExerciseSnapshots({ setId, questionId, cardId }, userId) {
  return updateGrowth(state => {
    if (requireCurrentUser() !== userId) throw new Error('账号已切换，请重新进入习题管理')
    const matches = item => item && ((setId && item.setId === setId) ||
      (questionId && (item.id === questionId || item.targetQuestionId === questionId)) ||
      (cardId && item.id === cardId))
    for (const day of Object.values(state.days || {})) {
      const plan = day.exercisePlan
      if (!plan) continue
      const removedIds = new Set((plan.items || []).filter(matches).map(item => item.id))
      if (questionId) removedIds.add(questionId)
      plan.ids = (plan.ids || []).filter(id => !removedIds.has(id))
      plan.items = (plan.items || []).filter(item => !matches(item))
    }
    for (const [id, entry] of Object.entries(state.exerciseDeferrals || {})) {
      if (id === questionId || (setId && entry.question?.setId === setId)) delete state.exerciseDeferrals[id]
    }
  })
}

export async function getSetQuestions(setId) {
  if (!setId) return []
  const { data, error } = await database
    .from('exercise_questions')
    .select('*')
    .eq('user_id', requireCurrentUser())
    .eq('set_id', setId)
    .order('source_order', { ascending: true })
    .order('created_at', { ascending: true })
  throwIf(error)
  return (data || []).map((row) => fromQuestion(row))
}

export async function getSetStudyCards(setId) {
  if (!setId) return []
  const { data, error } = await database
    .from('exercise_study_cards')
    .select('*')
    .eq('user_id', requireCurrentUser())
    .eq('set_id', setId)
    .order('source_order', { ascending: true })
    .order('created_at', { ascending: true })
  throwIf(error)
  return (data || []).map((row) => fromStudyCard(row))
}

export async function getSetExerciseItems(setId) {
  const [questions, studyCards] = await Promise.all([
    getSetQuestions(setId),
    getSetStudyCards(setId)
  ])
  return mergeItems(questions, studyCards)
}

export async function getStudyCardLibrary() {
  const [sets, result] = await Promise.all([
    getExerciseSets(),
    database.from('exercise_study_cards').select('*').eq('user_id', requireCurrentUser()).order('created_at', { ascending: false })
  ])
  throwIf(result.error)
  const setById = new Map(sets.map(set => [set.id, set]))
  return (result.data || []).filter(row => setById.has(row.set_id)).map(row => fromStudyCard(row, setById))
}

export async function addStudyCardToQuestion(questionId, { sourceCardId, ...content }) {
  const { data: question, error } = await database.from('exercise_questions').select('*')
    .eq('user_id', requireCurrentUser()).eq('id', questionId).eq('active', true).maybeSingle()
  throwIf(error)
  if (!question) throw new Error('这道题已删除或停用，请刷新列表')
  if (sourceCardId) {
    const library = await getStudyCardLibrary()
    const source = library.find(card => card.id === sourceCardId)
    if (!source) throw new Error('原预学卡已删除，请重新选择')
    content = { imageUrl: source.imageUrl, wordPairs: source.wordPairs, caption: source.caption, readAloud: source.readAloud, autoPlay: source.autoPlay }
  }
  const items = await getSetExerciseItems(question.set_id)
  const insertIndex = items.findIndex(item => item.id === questionId)
  if (insertIndex < 0) throw new Error('题目位置已变化，请刷新后重试')
  return createExerciseStudyCard(question.set_id, { ...content, insertIndex })
}

async function updateItemOrder(item, sourceOrder) {
  const table = item.itemType === 'study_card' ? 'exercise_study_cards' : 'exercise_questions'
  const { error } = await database
    .from(table)
    .update({ source_order: sourceOrder })
    .eq('user_id', requireCurrentUser())
    .eq('id', item.id)
  throwIf(error)
}

async function makeRoom(items, insertIndex, count) {
  const safeIndex = Math.max(0, Math.min(Number(insertIndex), items.length))
  await Promise.all(items.map((item, index) => updateItemOrder(
    item,
    index >= safeIndex ? index + count + 1 : index + 1
  )))
  return safeIndex
}

async function retargetStudyCards(setId) {
  const items = await getSetExerciseItems(setId)
  const updates = items.map((item, index) => {
    if (item.itemType !== 'study_card') return null
    const nextQuestion = items.slice(index + 1).find((candidate) => candidate.itemType === 'question')
    return database
      .from('exercise_study_cards')
      .update({ target_question_id: nextQuestion?.id || null })
      .eq('user_id', requireCurrentUser())
      .eq('id', item.id)
  }).filter(Boolean)
  const results = await Promise.all(updates)
  results.forEach((result) => throwIf(result.error))
}

export async function importExercises(setId, rows, insertIndex = null, { sourceOrders = null, expectedUser = requireCurrentUser() } = {}) {
  if (!setId) throw new Error('请先选择习题集')
  const assertUser = () => {
    if (requireCurrentUser() !== expectedUser) throw new Error('账号已切换，请重新进入习题管理')
  }
  assertUser()
  const existingItems = await getSetExerciseItems(setId)
  assertUser()
  const validRows = validateExerciseRows(rows, existingItems.filter(item => item.itemType === 'question'))
  if (!validRows.length) throw new Error('没有可以导入的习题')
  if (validRows.some(row => !row.valid)) throw new Error(validRows.filter(row => !row.valid).map(row => `第 ${row.sourceRow || 1} 题：${row.errors.join('；')}`).join('\n'))
  if (sourceOrders && (existingItems.length || sourceOrders.length !== validRows.length || sourceOrders.some(order => !Number.isInteger(order) || order < 1))) throw new Error('练习包排序信息无效')
  const requestedIndex = insertIndex == null ? existingItems.length : insertIndex
  const safeIndex = await makeRoom(existingItems, requestedIndex, validRows.length)
  assertUser()
  const inserts = validRows.map((item, index) => ({
    id: genId('exercise'),
    user_id: expectedUser,
    set_id: setId,
    ...encodeExerciseContent(item),
    stem: item.stem,
    explanation: item.explanation || null,
    source_order: sourceOrders?.[index] ?? safeIndex + index + 1,
    active: true
  }))

  for (let index = 0; index < inserts.length; index += 200) {
    assertUser()
    const { error } = await database.from('exercise_questions').insert(inserts.slice(index, index + 200))
    throwIf(error)
  }
  assertUser()
  await retargetStudyCards(setId)
  return { imported: inserts.length, questionIds: inserts.map(item => item.id) }
}

export async function importDailyExercisePackage(packageData, scope = 'daily') {
  // Revalidate at the write boundary as well as in the preview UI.
  const validated = validateDailyExercisePackage(packageData)
  if (!validated.valid) throw new Error(validated.errors.join('\n'))
  const { title, description, items, questions, studyCards } = validated
  const userId = requireCurrentUser()
  const assertUser = () => {
    if (requireCurrentUser() !== userId) throw new Error('账号已切换，请重新进入习题管理')
  }

  const existingNames = new Set((await getExerciseSets(scope)).map((set) => set.name.toLocaleLowerCase()))
  assertUser()
  const baseName = title.slice(0, 80)
  let setName = baseName
  for (let suffix = 2; existingNames.has(setName.toLocaleLowerCase()); suffix += 1) {
    setName = `${baseName.slice(0, 72)}（${suffix}）`
  }

  let setId = ''
  try {
    // Publish the module only once its questions and cards have all saved.
    setId = await createExerciseSet(setName, description, scope, { active: false })
    assertUser()
    const imported = await importExercises(setId, questions, null, { sourceOrders: questions.map(item => item.sourceRow), expectedUser: userId })
    assertUser()
    const idsByPosition = new Map(questions.map((question, index) => [question.sourceRow, imported.questionIds[index]]))
    const cardRows = studyCards.map((item) => ({
      id: genId('study-card'),
      user_id: userId,
      set_id: setId,
      image_url: null,
      word_pairs: item.wordPairs,
      caption: encodeStudyCardCaption(item) || null,
      target_question_id: idsByPosition.get(items.find(next => next.itemType === 'question' && next.sourceRow > item.sourceRow).sourceRow),
      source_order: item.sourceRow,
      active: true
    }))
    for (let index = 0; index < cardRows.length; index += 200) {
      assertUser()
      const { error } = await database.from('exercise_study_cards').insert(cardRows.slice(index, index + 200))
      throwIf(error)
    }
    assertUser()
    const { error } = await database.from('exercise_sets').update({ active: true }).eq('user_id', userId).eq('id', setId)
    throwIf(error)
    return { setId, setName, imported: imported.imported, studyCards: cardRows.length }
  } catch (error) {
    if (setId) {
      try {
        // Delete only rows created by this failed package, using the original
        // account even if the user switched accounts during the request.
        for (const table of ['exercise_study_cards', 'exercise_questions', 'exercise_sets']) {
          const result = await database.from(table).delete().eq('user_id', userId).eq(table === 'exercise_sets' ? 'id' : 'set_id', setId)
          throwIf(result.error)
        }
      } catch {
        throw new Error(`导入未完成：${error.message || error}。临时模块“${setName}”未能清理，请联网后在题库编排中检查。`)
      }
    }
    throw error
  }
}

export async function createExerciseStudyCard(setId, { imageUrl = '', wordPairs = [], caption = '', readAloud, autoPlay, insertIndex = null }) {
  if (!setId) throw new Error('请先选择习题集')
  const cleanedPairs = (wordPairs || []).slice(0, 5).map((pair) => ({
    ...pair,
    left: String(pair?.left || '').trim(),
    right: String(pair?.right || '').trim(),
    chinese: String(pair?.chinese || '').trim()
  })).filter((pair) => pair.left && pair.right)
  if (!String(imageUrl || '').trim() && !cleanedPairs.length) throw new Error('请添加图片或至少一组预学单词')
  if (cleanedPairs.some((pair) => !pair.chinese)) throw new Error('请为每组预学单词填写中文释义')
  const existingItems = await getSetExerciseItems(setId)
  const requestedIndex = insertIndex == null ? existingItems.length : insertIndex
  const safeIndex = await makeRoom(existingItems, requestedIndex, 1)
  const target = existingItems.slice(safeIndex).find((item) => item.itemType === 'question')
  const row = {
    id: genId('study-card'),
    user_id: requireCurrentUser(),
    set_id: setId,
    image_url: String(imageUrl || '').trim() || null,
    word_pairs: cleanedPairs,
    caption: encodeStudyCardCaption({ caption, readAloud, autoPlay }) || null,
    target_question_id: target?.id || null,
    source_order: safeIndex + 1,
    active: true
  }
  const { error } = await database.from('exercise_study_cards').insert(row)
  throwIf(error)
  return row.id
}

export async function deleteExerciseStudyCard(id) {
  const userId = requireCurrentUser()
  const { error } = await database
    .from('exercise_study_cards')
    .delete()
    .eq('user_id', userId)
    .eq('id', id)
  throwIf(error)
  await removeDeletedExerciseSnapshots({ cardId: id }, userId)
}

export async function deleteExerciseStudyWordPair(id, pairIndex, expectedPair) {
  const userId = requireCurrentUser()
  const { data, error } = await database.from('exercise_study_cards').select('*')
    .eq('user_id', userId).eq('id', id).maybeSingle()
  throwIf(error)
  if (requireCurrentUser() !== userId) throw new Error('账号已切换，请重新进入习题管理')
  if (!data) throw new Error('这张预学卡已删除，请刷新列表')
  const card = fromStudyCard(data)
  const pair = card.wordPairs[pairIndex]
  if (!Number.isInteger(pairIndex) || !pair || !expectedPair ||
      ['left', 'right', 'chinese'].some(key => pair[key] !== expectedPair[key])) {
    throw new Error('单词内容已变化，请刷新列表后重试')
  }
  const remaining = card.wordPairs.filter((_, index) => index !== pairIndex)
  // Remove an empty card; keep any image or explanation still on the card.
  if (!remaining.length && !card.imageUrl && !card.caption) {
    await deleteExerciseStudyCard(id)
    return
  }
  const result = await database.from('exercise_study_cards').update({ word_pairs: remaining, caption: encodeStudyCardCaption(card) || null })
    .eq('user_id', userId).eq('id', id)
  throwIf(result.error)
}

export async function moveExerciseItem(setId, itemId, direction) {
  const items = await getSetExerciseItems(setId)
  const fromIndex = items.findIndex((item) => item.id === itemId)
  const toIndex = fromIndex + Number(direction)
  if (fromIndex < 0 || toIndex < 0 || toIndex >= items.length) return items
  const reordered = [...items]
  const [moving] = reordered.splice(fromIndex, 1)
  reordered.splice(toIndex, 0, moving)
  await Promise.all(reordered.map((item, index) => updateItemOrder(item, index + 1)))

  await retargetStudyCards(setId)
  return reordered
}

export async function deleteExerciseQuestion(id) {
  const userId = requireCurrentUser()
  const { data: existing, error: readError } = await database
    .from('exercise_questions')
    .select('set_id')
    .eq('user_id', userId)
    .eq('id', id)
    .maybeSingle()
  throwIf(readError)
  if (requireCurrentUser() !== userId) throw new Error('账号已切换，请重新进入习题管理')
  const { error } = await database
    .from('exercise_questions')
    .delete()
    .eq('user_id', userId)
    .eq('id', id)
  throwIf(error)
  await removeDeletedExerciseSnapshots({ questionId: id }, userId)
  if (existing?.set_id) await retargetStudyCards(existing.set_id)
}

export async function getExerciseDashboard(dateKey, scope = 'daily') {
  const { sets, questions } = await loadActiveContent(scope)
  const questionIds = questions.map((question) => question.id)
  const [allAttempts, todayAttempts] = await Promise.all([
    loadAttempts(questionIds),
    loadAttempts(questionIds, dateKey)
  ])
  const {
    latestByQuestion,
    mistakeQuestionIds,
    dueMistakeQuestionIds,
    mistakeProgressByQuestion
  } = summarizeExerciseAttempts(allAttempts, dateKey, questions)
  const nextMistakeReviewDate = [...mistakeProgressByQuestion.values()]
    .map((progress) => progress.nextReviewDate)
    .filter(Boolean)
    .sort()[0] || null
  const correctToday = todayAttempts.filter((attempt) => attempt.is_correct).length
  const progress = exerciseDayProgress(allAttempts, dateKey, questions)
  return {
    available: true,
    hasQuestions: questions.length > 0,
    totalCount: questions.length,
    remainingCount: questions.filter((question) => latestByQuestion.get(question.id)?.is_correct !== true).length,
    mistakeCount: questions.filter((question) => dueMistakeQuestionIds.has(question.id)).length,
    scheduledMistakeCount: questions.filter((question) => mistakeQuestionIds.has(question.id)).length,
    nextMistakeReviewDate,
    completedToday: todayAttempts.length,
    correctToday,
    accuracy: todayAttempts.length ? Math.round(correctToday / todayAttempts.length * 100) : null,
    setCount: sets.length,
    modules: sets.map(set => {
      const list = questions.filter(q => q.setId === set.id)
      return { ...set, total: list.length, completed: list.filter(q => progress.get(q.id)?.passed).length }
    })
  }
}

export async function getExerciseQueue(mode = 'practice', dateKey = null, { includeScheduled = false, scope = 'daily', setId = null, includeCompleted = false, includeArchivedForPlan = false } = {}) {
  // Only the daily planner requests archived rows, to invalidate saved snapshots.
  const { questions, studyCards } = await loadActiveContent(scope, setId, { includeArchived: mode === 'daily_new' && includeArchivedForPlan })
  const schedule = scope === 'daily' && dateKey && mode !== 'daily_new' ? (await getGrowth()).exerciseDeferrals || {} : {}
  const attempts = await loadAttempts(questions.map((question) => question.id))
  const {
    latestByQuestion,
    mistakeQuestionIds,
    dueMistakeQuestionIds,
    mistakeProgressByQuestion
  } = summarizeExerciseAttempts(attempts, dateKey, questions)
  const progressByQuestion = exerciseDayProgress(attempts, dateKey, questions)
  const reviewIds = includeScheduled ? mistakeQuestionIds : dueMistakeQuestionIds
  const freshIds = mode === 'daily_new' ? newExerciseIds(questions, attempts, dateKey) : null
  const dueQuestions = mode === 'daily_new'
    ? questions.map(question => ({ ...question, dailyEligible: !question.archived && freshIds.has(question.id) }))
    : mode === 'mistakes'
    ? questions
        .filter((question) => reviewIds.has(question.id))
        .map((question) => ({
          ...question,
          exerciseProgress: progressByQuestion.get(question.id),
          mistakeProgress: mistakeProgressByQuestion.get(question.id)
        }))
    : questions.filter((question) => includeCompleted || latestByQuestion.get(question.id)?.is_correct !== true || (progressByQuestion.get(question.id)?.attempts && !progressByQuestion.get(question.id)?.passed))
        .map(question => ({ ...question, exerciseProgress: progressByQuestion.get(question.id) }))
  const scheduledQuestions = dueQuestions.filter(question => !isExerciseDeferred(schedule[question.id], dateKey))
  const dueIds = new Set(scheduledQuestions.map((question) => question.id))
  const questionById = new Map(questions.map((question) => [question.id, question]))
  const relevantCards = studyCards
    .filter((card) => card.targetQuestionId && dueIds.has(card.targetQuestionId))
    .map((card) => ({ ...card, targetQuestionNumber: questionById.get(card.targetQuestionId)?.setQuestionNumber || null }))
  return mergeItems(scheduledQuestions, relevantCards)
}

export async function answerExercise(question, answer, dateKey, mode = 'practice', { answeredAt, onUploaded } = {}) {
  const user = requireCurrentUser()
  const key = JSON.stringify([user, dateKey, mode, question.attemptId || genId('response')])
  let submission = pendingExerciseAnswers.get(key)
  if (!submission || (question.questionType === 'recording' && submission.clip !== answer)) {
    submission = { answer, clip: question.questionType === 'recording' ? answer : null, answeredAt: answeredAt || new Date().toISOString() }
  }
  pendingExerciseAnswers.set(key, submission)
  return trackCloudOperation(user, `exercise:${dateKey}:${mode}:${question.id}`, async () => {
    if (question.questionType === 'recording' && typeof submission.answer !== 'string') {
      const { blob, duration } = submission.answer || {}
      if (!(blob instanceof Blob) || !blob.size || blob.size > 12 * 1024 * 1024 || !blob.type.startsWith('audio/') || !Number.isFinite(duration) || duration <= 0 || duration > 180) throw new Error('录音无效，请重新录制（最多 3 分钟 / 12 MB）。')
      const extension = blob.type.includes('mp4') ? 'm4a' : blob.type.includes('ogg') ? 'ogg' : 'webm'
      // Storage bucket checks container MIME types, without codec parameters.
      const contentType = blob.type.split(';')[0]
      const file = new Blob([blob], { type: contentType })
      const path = `${user}/exercise-recordings/${encodeURIComponent(question.attemptId || question.id)}.${extension}`
      const { error } = await database.storage.from(MEDIA_BUCKET).upload(path, file, { upsert: true, contentType })
      throwIf(error)
      if (requireCurrentUser() !== user) throw new Error('账号已切换，请重新进入习题。')
      const { data } = database.storage.from(MEDIA_BUCKET).getPublicUrl(path)
      submission.answer = RECORDING_PREFIX + JSON.stringify({ url: data.publicUrl, duration })
    }
    if (question.questionType === 'recording') await onUploaded?.(submission.answer)
    const result = await saveExerciseAnswer(question, submission.answer, dateKey, mode, submission.answeredAt, user)
    pendingExerciseAnswers.delete(key)
    return result
  })
}
async function saveExerciseAnswer(question, answer, dateKey, mode, answeredAt, user) {
  if (requireCurrentUser() !== user) throw new Error('账号已切换，请重新进入习题。')
  if (dateKey !== toStudyKey(answeredAt)) throw new Error('请回到今天的习题继续练习。')
  // Use the existing database mode and advance the memory curve for daily reviews.
  if (mode === 'daily_review') mode = 'mistakes'
  const isFill = isTextExercise(question)
  const evaluated = evaluateExerciseAnswer(question, answer)
  const submittedText = evaluated.text
  const correct = evaluated.correct
  if (question.questionType === 'recording' && !correct) throw new Error('录音尚未保存，请重新录制。')
  
  // 同步保存到每日记录表（用于第二天查看）
  const key = JSON.stringify([user, dateKey, mode, question.id, question.attemptId || genId('response')])
  const canonicalIndex = isFill ? null : (question.optionOrder?.[Number(answer)] ?? Number(answer))
  const recordId = `daily-record-${key}`
  const { error: recordError } = await database.from('exercise_daily_records').upsert({
    id: recordId,
    learner_id: user,
    question_id: question.id,
    set_id: question.setId,
    mode,
    attempt_date: dateKey,
    selected_option: canonicalIndex,
    text_answer: isFill ? submittedText : null,
    is_correct: correct,
    answered_at: answeredAt
  }, { onConflict: 'id', ignoreDuplicates: question.questionType !== 'recording' })
  throwIf(recordError)
  
  const { error } = await database.from('exercise_attempts').upsert({
    id: `attempt-${key}`,
    learner_id: user,
    question_id: question.id,
    set_id: question.setId,
    mode,
    attempt_date: dateKey,
    selected_option: canonicalIndex,
    text_answer: isFill ? submittedText : null,
    is_correct: correct,
    answered_at: answeredAt
  }, { onConflict: 'id', ignoreDuplicates: question.questionType !== 'recording' })
  throwIf(error)
  const { data: persisted, error: readError } = await database.from('exercise_attempts')
    .select('is_correct,selected_option,text_answer').eq('id', `attempt-${key}`).eq('learner_id', user).single()
  throwIf(readError)
  if (requireCurrentUser() !== user) throw new Error('账号已切换，请重新进入习题。')
  const history = await loadAttempts([question.id])
  const canonicalQuestion = question.optionOrder ? { ...question, options: question.optionOrder.map((_, i) => question.options[question.optionOrder.indexOf(i)]) } : question
  const progress = exerciseDayProgress(history, dateKey, [canonicalQuestion]).get(question.id)
  return { correct: persisted.is_correct, selectedIndex: isFill ? null : question.optionOrder ? question.optionOrder.indexOf(persisted.selected_option) : persisted.selected_option,
    textAnswer: persisted.text_answer, progress }
}

export async function getExerciseAdminReport(dateKey) {
  const user = requireCurrentUser()
  const { sets, questions } = await loadActiveContent('daily', null, { includeArchived: true })
  const [allAttempts, growth, reviews] = await Promise.all([
    loadAttempts(questions.map((question) => question.id)), getGrowth(),
    getDailyReviewPlan(dateKey, { includeCompleted: true, includeArchived: true })
  ])
  if (requireCurrentUser() !== user) throw new Error('账号已切换，请重新查看报告。')
  const attempts = allAttempts.filter(attempt => attempt.attempt_date <= dateKey)
  const daily = buildExerciseDailyReport({ date: dateKey, questions, attempts,
    plan: growth.days[dateKey]?.exercisePlan, reviews, deferrals: growth.exerciseDeferrals })
  const {
    mistakeQuestionIds,
    dueMistakeQuestionIds,
    mistakeProgressByQuestion
  } = summarizeExerciseAttempts(attempts, dateKey, questions)
  const questionById = new Map(questions.map((question) => [question.id, question]))
  const attemptsByQuestion = new Map()
  attempts.forEach((attempt) => {
    if (!attemptsByQuestion.has(attempt.question_id)) attemptsByQuestion.set(attempt.question_id, [])
    attemptsByQuestion.get(attempt.question_id).push(attempt)
  })

  const questionTracking = questions.map((question) => {
    const history = attemptsByQuestion.get(question.id) || []
    const latest = history[history.length - 1] || null
    const correctCount = history.filter((attempt) => attempt.is_correct).length
    return {
      ...question,
      attemptCount: history.length,
      correctCount,
      accuracy: question.questionType !== 'recording' && history.length ? Math.round(correctCount / history.length * 100) : null,
      latestSelectedIndex: latest?.selected_option ?? null,
      latestSelectedText: latest
        ? isTextExercise(question)
          ? translationAnswerText(latest.text_answer) || ''
          : question.options[latest.selected_option] || ''
        : '',
      latestIsCorrect: latest?.is_correct ?? null,
      latestAnsweredAt: latest?.answered_at || null,
      inMistakeSet: mistakeQuestionIds.has(question.id),
      mistakeDue: dueMistakeQuestionIds.has(question.id),
      mistakeProgress: mistakeProgressByQuestion.get(question.id) || null
    }
  })

  const dateAttempts = attempts.filter((attempt) => attempt.attempt_date === dateKey)
  const recentAttempts = [...dateAttempts].reverse().map((attempt) => {
    const question = questionById.get(attempt.question_id)
    return {
      id: attempt.id,
      questionId: attempt.question_id,
      setName: question?.setName || '',
      stem: question?.stem || '题目已删除',
      selectedIndex: attempt.selected_option,
      questionType: question?.questionType || 'choice',
      selectedText: isTextExercise(question)
        ? translationAnswerText(attempt.text_answer) || ''
        : question?.options?.[attempt.selected_option] || '',
      correctIndex: question?.correctIndex ?? null,
      correctText: question ? exerciseCorrectText(question) : '',
      isCorrect: attempt.is_correct,
      mode: attempt.mode,
      answeredAt: attempt.answered_at,
      inMistakeSet: questionTracking.find((item) => item.id === attempt.question_id)?.inMistakeSet || false
    }
  })
  const gradedOnDate = dateAttempts.filter(attempt => questionById.get(attempt.question_id)?.questionType !== 'recording')
  const correctOnDate = gradedOnDate.filter((attempt) => attempt.is_correct).length

  return {
    daily,
    setCount: sets.length,
    totalQuestions: questions.length,
    totalAttempts: attempts.length,
    answeredOnDate: dateAttempts.length,
    correctOnDate,
    accuracyOnDate: gradedOnDate.length ? Math.round(correctOnDate / gradedOnDate.length * 100) : null,
    mistakeCount: questionTracking.filter((item) => item.inMistakeSet).length,
    dueMistakeCount: questionTracking.filter((item) => item.mistakeDue).length,
    unansweredCount: questionTracking.filter((item) => item.attemptCount === 0).length,
    questionTracking,
    recentAttempts
  }
}

/**
 * 获取错题排行榜（按错误次数排序）
 */
export async function getMistakeLeaderboard(limit = 20) {
  const { questions } = await loadActiveContent()
  const attempts = await loadAttempts(questions.map(question => question.id))
  const stats = new Map()
  for (const attempt of attempts) {
    if (attempt.is_correct !== false) continue
    const previous = stats.get(attempt.question_id)
    stats.set(attempt.question_id, {
      mistakeCount: (previous?.mistakeCount || 0) + 1,
      lastMistakeDate: attempt.attempt_date,
      lastMistakeTime: attempt.answered_at
    })
  }
  return questions.filter(question => stats.has(question.id))
    .map(question => ({ ...question, ...stats.get(question.id) }))
    .sort((a, b) => b.mistakeCount - a.mistakeCount || String(b.lastMistakeTime).localeCompare(String(a.lastMistakeTime)))
    .slice(0, limit)
}

// Manual assignments and memory-curve reviews share one normalized queue.
export async function getDailyReviewPlan(dateKey, { includeCompleted = false, includeArchived = false } = {}) {
  const [{ questions }, { data, error }, growth] = await Promise.all([
    loadActiveContent('daily', null, { includeArchived }),
    database.from('exercise_daily_reviews').select('*')
      .eq('learner_id', requireCurrentUser()).eq('review_date', dateKey)
      .order('created_at', { ascending: true }),
    getGrowth()
  ])
  // Older installations still support automatic reviews without the optional table.
  const missingTable = error && (['42P01', 'PGRST205'].includes(error.code) || /Could not find the table/i.test(error.message || ''))
  if (!missingTable) throwIf(error)
  const questionById = new Map(questions.map(question => [question.id, question]))
  const attempts = (await loadAttempts(questions.map(question => question.id))).filter(attempt => attempt.attempt_date <= dateKey)
  const { dueMistakeQuestionIds, mistakeProgressByQuestion, reviewedToday } = summarizeExerciseAttempts(attempts, dateKey, questions)
  const progressByQuestion = exerciseDayProgress(attempts, dateKey, questions)
  const manual = (data || []).filter(review => questionById.has(review.question_id))
  const manualIds = new Set(manual.map(review => review.question_id))
  const reviewed = new Set([...progressByQuestion].filter(([, p]) => p.passed).map(([id]) => id))
  const planned = manual.filter(review => includeCompleted || !reviewed.has(review.question_id))
    .map(review => ({ ...review, completed: reviewed.has(review.question_id), question: { ...questionById.get(review.question_id), exerciseProgress: progressByQuestion.get(review.question_id) } }))
  const automatic = questions.filter(question => (dueMistakeQuestionIds.has(question.id) || (includeCompleted && reviewedToday.has(question.id))) && !manualIds.has(question.id))
    .map(question => ({
      id: 'scheduled-' + question.id, question_id: question.id,
      reason: 'scheduled', completed: reviewed.has(question.id), automatic: true,
      question: { ...question, exerciseProgress: progressByQuestion.get(question.id), mistakeProgress: mistakeProgressByQuestion.get(question.id) }
    }))
  const entries = new Map([...planned, ...automatic].map(entry => [entry.question_id, entry]))
  for (const entry of pendingExerciseDeferrals(growth.exerciseDeferrals, dateKey, attempts, questions, includeCompleted)) {
    if (entry.kind !== 'review' || !questionById.has(entry.questionId) || entries.has(entry.questionId)) continue
    const progress = progressByQuestion.get(entry.questionId)
    if (!includeCompleted && progress?.passed) continue
    entries.set(entry.questionId, {
      id: `postponed-${entry.questionId}`, question_id: entry.questionId, reason: 'postponed', completed: !!progress?.passed,
      question: { ...questionById.get(entry.questionId), exerciseProgress: progress }
    })
  }
  return [...entries.values()].filter(entry => !isExerciseDeferred(growth.exerciseDeferrals?.[entry.question_id], dateKey))
}

// Use persisted attempts so returning to the overview never loses earlier mistakes.
export async function getTodayExerciseMistakes(dateKey, mode = 'practice', scope = 'daily', setId = null) {
  const { questions } = await loadActiveContent(scope, setId, { includeArchived: mode === 'all' })
  const attempts = await loadAttempts(questions.map(q => q.id), dateKey)
  const review = mode === 'mistakes' || mode === 'daily_review'
  const wrong = new Map(attempts.filter(a => a.is_correct === false &&
    (mode === 'all' || (review ? ['mistakes', 'daily_review'].includes(a.mode) : a.mode === 'practice')))
    .map(a => [a.question_id, a]))
  // Correction reflects the latest actual answer on the selected learning day,
  // across practice/review modes. Reading an explanation never corrects a mistake.
  const latest = new Map(attempts.map(a => [a.question_id, a]))
  const counts = new Map()
  for (const attempt of attempts) {
    if (typeof attempt.is_correct !== 'boolean') continue
    const count = counts.get(attempt.question_id) || { attemptCount: 0, correctCount: 0 }
    count.attemptCount++
    if (attempt.is_correct) count.correctCount++
    counts.set(attempt.question_id, count)
  }
  return questions.filter(q => q.questionType !== 'recording' && wrong.has(q.id)).map(q => ({
    ...q, attempt: wrong.get(q.id), corrected: latest.get(q.id)?.is_correct === true, ...counts.get(q.id)
  }))
}

/**
 * 批量设置当天的复习计划
 */
export async function setDailyReviewPlan(dateKey, questionIds, reason = 'teacher_selected') {
  // 先删除已有的记录
  const { error: deleteError } = await database
    .from('exercise_daily_reviews')
    .delete()
    .eq('learner_id', requireCurrentUser())
    .eq('review_date', dateKey)
  
  throwIf(deleteError)

  // 插入新计划
  const plan = [...new Set(questionIds)].map(questionId => ({
    id: genId('review'),
    learner_id: requireCurrentUser(),
    review_date: dateKey,
    question_id: questionId,
    reason
  }))
  
  if (!plan.length) return 0
  const { error } = await database.from('exercise_daily_reviews').insert(plan)
  throwIf(error)
  
  return plan.length
}

/**
 * 标记某道题为当天已完成复习
 */
export async function markReviewCompleted(dateKey, questionId) {
  const { error } = await database
    .from('exercise_daily_reviews')
    .update({ completed: true })
    .eq('learner_id', requireCurrentUser())
    .eq('review_date', dateKey)
    .eq('question_id', questionId)
  throwIf(error)
}

/**
 * 获取前一天的答题情况
 */
export async function getPreviousDaySummary(dateKey) {
  // 计算前一天
  const [year, month, day] = dateKey.split('-').map(Number)
  const yesterday = new Date(Date.UTC(year, month - 1, day - 1))
  const yesterdayKey = yesterday.toISOString().slice(0, 10)
  
  return getExerciseAdminReport(yesterdayKey)
}
