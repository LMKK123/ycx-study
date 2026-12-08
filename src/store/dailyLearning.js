import { database } from '../lib/cloudbase'
import { requireCurrentUser, getCurrentUser } from '../lib/auth'
import { makeWordPlan, reconcileGroupedWordPlan, normalizeWordPlanSettings, wordPlanTarget, needsWordPlanRefresh, supplementCompletedWordPlan, planProgress, WORD_GROUP_SIZE, DAILY_WORD_TARGET, reconcileExercisePlan, orderExerciseItems } from '../lib/learningPlan'
import { getGrowth, updateGrowth } from './growth'
import { toStudyKey } from '../utils/date'
import { getWordPlanCandidates, getWordSession, getAllActiveWords, resetWordProgressBatch } from './words'
import { getExerciseQueue, getDailyReviewPlan, loadExerciseAttempts } from './exercises'
import { exerciseDayProgress } from '../lib/exerciseKnowledge'
import { isExerciseDeferred, pendingExerciseDeferrals } from '../lib/exerciseSchedule'
import { addDays, fromKey, toKey } from '../utils/date'
import { getCoursePlan } from './courseWords'
import { hydrateTwoPassSession } from './twoPassWords'
import { buildRecognitionChoice, RECOGNITION_NONE_OPTION } from '../lib/twoPassWords'
import { passedWordIds } from '../lib/dailyWordPractice'
import { normalizeWordStudyMode, WORD_STUDY_MODES } from '../lib/sketchPlanStrategy'
import { getSketchedWordIds } from './wordSketchOutbox'
import { wordGrowth, localWordGrowth, cachedWordDay, cacheWordDay, cachedWordGroup, kickWordSync } from './wordAnswerOutbox'
import { createDailyWordGroup, assertWordUser, canPrefetchWordGroups } from './wordLoading'

const dailyRequests = new Map()
const backgroundReads = new Map()
const groupRequests = new Map()

// Older database functions may return every due word instead of a capped
// candidate queue. The daily budget is the hard ceiling for new plan members;
// already attempted words stay required through requiredIds, not the queues.
function clampCandidateQueues(candidates, target) {
  const budget = Math.max(WORD_GROUP_SIZE, Number(target) || DAILY_WORD_TARGET)
  if (candidates?.reviewQueue?.length > budget) candidates.reviewQueue = candidates.reviewQueue.slice(0, budget)
  if (candidates?.newQueue?.length > budget) candidates.newQueue = candidates.newQueue.slice(0, budget)
  return candidates
}

function attemptedWordIds(day, answeredIds = []) {
  return [...new Set([
    ...answeredIds,
    ...Object.entries(day?.wordProgress || {})
      .filter(([, progress]) => Number(progress?.attempts) > 0)
      .map(([id]) => id)
  ])]
}

function cachedDaily(saved, cached, date) {
  const day = saved?.days[date], plan = day?.wordPlan
  if (Object.values(saved?.translationReviewWords || {}).some(due => due <= date)) return null
  if (!cached || !plan?.ids?.length || !Array.isArray(cached.words)) return null
  const answered = passedWordIds(day, cached.answered)
  if (needsWordPlanRefresh(plan, [...answered, ...Object.keys(day.wordProgress || {})], saved.wordPlanSettings)) return null
  const known = new Set(cached.words.map(word => word.id))
  if (plan.ids.some(id => !known.has(id))) return null
  return { ...cached, plan, answered, progress: planProgress(plan, answered), newCount: plan.newIds?.length || 0 }
}

export function getCachedDailyWords(date) {
  try {
    const local = localWordGrowth()
    return local ? cachedDaily(local, cachedWordDay(date), date) : null
  } catch { return null } // Let the normal load path surface an unreadable profile.
}

export async function getDailyWords(date, { fresh = false } = {}) {
  const user = requireCurrentUser(), key = `${user}:${date}`
  if (date === toStudyKey()) kickWordSync()
  if (!fresh) {
    const cached = getCachedDailyWords(date)
    if (cached) {
      if (Date.now() - (backgroundReads.get(key) || 0) > 15000) {
        backgroundReads.set(key, Date.now())
        void getDailyWords(date, { fresh: true }).then(daily => {
          if (getCurrentUser() === user) window.dispatchEvent(new CustomEvent('study-word-day-changed', { detail: { user, date, daily } }))
        }).catch(() => { backgroundReads.delete(key) })
      }
      return cached
    }
  }
  if (!dailyRequests.has(key)) {
    const pending = loadDailyWords(date, user).then(daily => {
      backgroundReads.set(key, Date.now())
      return daily
    }).finally(() => dailyRequests.delete(key))
    dailyRequests.set(key, pending)
  }
  return dailyRequests.get(key)
}

async function loadDailyWords(date, user) {
  const saved = await wordGrowth(true)
  assertWordUser(user)
  const translationIds = Object.entries(saved.translationReviewWords || {}).filter(([, due]) => due <= date).map(([id]) => id)
  const requiredIds = [...new Set([...(saved.days[date]?.wordPlan?.ids || []), ...Object.keys(saved.days[date]?.wordProgress || {}), ...translationIds])]
  const candidates = await getWordPlanCandidates(date, requiredIds, saved.wordPlanSettings ? wordPlanTarget(saved.wordPlanSettings) : 55)
  clampCandidateQueues(candidates, saved.wordPlanSettings ? wordPlanTarget(saved.wordPlanSettings) : DAILY_WORD_TARGET)
  assertWordUser(user)
  let plan = saved.days[date]?.wordPlan
  const answered = passedWordIds(saved.days[date], candidates.logs.map(log => log.word_id))
  const attempted = attemptedWordIds(saved.days[date], answered)
  if (needsWordPlanRefresh(plan, attempted, saved.wordPlanSettings) && date === toStudyKey() && (candidates.words.length || saved.wordPlanSettings)) {
    const target = plan?.light ? WORD_GROUP_SIZE : 55
    const known = new Set(candidates.words.map(word => word.id))
    const earlierIds = attempted.filter(id => known.has(id)).slice(0, target)
    const earlier = new Set(earlierIds)
    let proposed = earlierIds.length === target
      ? { ids: [], newIds: [], target: 55, groups: [], createdAt: new Date().toISOString() }
      : makeWordPlan(candidates.newQueue.filter(w => !earlier.has(w.id)), candidates.reviewQueue.filter(w => !earlier.has(w.id)), target - earlierIds.length)
    proposed.ids = [...earlierIds, ...proposed.ids]
    proposed.newIds = [...new Set([...candidates.logs.filter(log => log.mode === 'learn' && earlier.has(log.word_id)).map(log => log.word_id), ...proposed.newIds])]
    proposed.target = 55
    if (plan?.light) proposed.light = true
    const response = await updateGrowth(state => {
      const day = state.days[date] ||= {}
      if (needsWordPlanRefresh(day.wordPlan, [...attempted, ...Object.keys(day.wordResults || {})], state.wordPlanSettings)) {
        day.wordPlan = state.wordPlanSettings
          ? reconcileGroupedWordPlan(day.wordPlan || { ids: earlierIds, newIds: earlierIds.filter(id => proposed.newIds.includes(id)) }, candidates.newQueue, candidates.reviewQueue, state.wordPlanSettings,
            attemptedWordIds(day, [...attempted, ...passedWordIds(day, answered)]), !!day.wordPlan?.light)
          : proposed
      }
      return day.wordPlan
    })
    plan = response.result
  }
  if (date === toStudyKey() && supplementCompletedWordPlan(plan, candidates.newQueue, answered, candidates.reviewQueue) !== plan) {
    const response = await updateGrowth(state => {
      const day = state.days[date] ||= {}
      const currentAnswered = passedWordIds(day, answered)
      day.wordPlan = supplementCompletedWordPlan(day.wordPlan, candidates.newQueue, currentAnswered, candidates.reviewQueue)
      return day.wordPlan
    })
    plan = response.result
  }
  if (date === toStudyKey() && translationIds.length) {
    const known = new Set(candidates.words.filter(word => word.active !== false).map(word => word.id))
    const response = await updateGrowth(state => {
      const day = state.days[date] ||= {}
      const current = day.wordPlan ||= { ids: [], newIds: [], groups: [], target: 55 }
      const budget = state.wordPlanSettings ? wordPlanTarget(state.wordPlanSettings) : Math.max(current.target || 0, DAILY_WORD_TARGET)
      for (const id of translationIds) {
        if (!known.has(id) || !state.translationReviewWords?.[id] || state.translationReviewWords[id] > date) continue
        const partialStarted = current.ids.length % WORD_GROUP_SIZE && current.groups?.[Math.floor(current.ids.length / WORD_GROUP_SIZE)]
        // Translation reviews share the daily budget; overflow waits for tomorrow
        // instead of inflating today's plan beyond the configured total.
        if (answered.includes(id) || (!current.ids.includes(id) && (partialStarted || current.ids.length >= budget))) { state.translationReviewWords[id] = toKey(addDays(fromKey(date), 1)); continue }
        if (!current.ids.includes(id)) {
          current.ids.push(id)
          if (candidates.newQueue.some(word => word.id === id)) current.newIds.push(id)
        }
        delete state.translationReviewWords[id]
      }
      return current
    })
    plan = response.result
  }
  assertWordUser(user)
  // Answers and light-day changes can happen while a background read is pending.
  const latest = localWordGrowth() || saved
  plan = localWordGrowth()?.days[date]?.wordPlan || plan
  const currentAnswered = passedWordIds(latest.days[date], answered)
  const progress = planProgress(plan, currentAnswered)
  const daily = { plan, progress, answered: currentAnswered, words: candidates.words.map(word => ({ ...word, ...latest.wordExamples?.[word.id] })), newCount: plan?.newIds.length || 0, backlog: Math.max(0, (candidates.reviewTotal ?? candidates.reviewQueue.length) - (plan?.ids.filter(id => !plan.newIds.includes(id)).length || 0)), required: !!progress.total }
  if (plan?.ids.some(id => !daily.words.some(word => word.id === id))) throw new Error('单词计划已更新，请重新读取。')
  await cacheWordDay(date, daily).catch(() => {})
  return daily
}

export async function saveWordPlanSettings(settings) {
  for (const value of [settings.newGroups, settings.reviewGroups]) {
    const groups = typeof value === 'number' || (typeof value === 'string' && value.trim()) ? Number(value) : NaN
    if (!Number.isSafeInteger(groups) || groups < 0) throw new Error('请输入大于或等于 0 的整数组数。')
  }
  const normalized = normalizeWordPlanSettings(settings)
  const target = wordPlanTarget(normalized)
  if (!Number.isSafeInteger(target)) throw new Error('每日单词总量过大，请减小组数。')
  const user = requireCurrentUser(), date = toStudyKey()
  const saved = await wordGrowth(true)
  assertWordUser(user)
  const day = saved.days[date]
  const candidates = await getWordPlanCandidates(date, [...(day?.wordPlan?.ids || []), ...Object.keys(day?.wordProgress || {})], target)
  clampCandidateQueues(candidates, target)
  assertWordUser(user)
  const { result } = await updateGrowth(state => {
    state.wordPlanSettings = normalized
    const today = state.days[date] ||= {}
    const attempted = attemptedWordIds(today, [
      ...attemptedWordIds(day),
      ...passedWordIds(today, candidates.logs.map(log => log.word_id))
    ])
    const previous = today.wordPlan || { ids: attempted, newIds: candidates.logs.filter(log => log.mode === 'learn').map(log => log.word_id) }
    today.wordPlan = reconcileGroupedWordPlan(previous, candidates.newQueue, candidates.reviewQueue, normalized, attempted)
    const known = new Set(candidates.words.map(word => word.id))
    if (today.wordPlan.ids.some(id => !known.has(id))) throw new Error('今天的单词计划刚刚更新，请重新保存设置。')
    return normalized
  })
  backgroundReads.delete(`${user}:${date}`)
  return result
}

// 背词记忆方案按学生独立保存（LEGACY / PLAN_A / PLAN_B），保存在学习档案顶层，不影响每日计划。
export async function saveWordStudyMode(mode) {
  if (!Object.values(WORD_STUDY_MODES).includes(mode)) throw new Error('请选择有效的背词方案。')
  const user = requireCurrentUser()
  const { result } = await updateGrowth(state => { state.wordStudyMode = normalizeWordStudyMode(mode) })
  assertWordUser(user)
  return result
}

export async function prepareWordStudyForCurrentAccount() {
  const user = requireCurrentUser()
  const growth = await getGrowth()
  assertWordUser(user)
  const activeWords = await getAllActiveWords(toStudyKey())
  assertWordUser(user)
  const sketchedIds = await getSketchedWordIds(user)
  assertWordUser(user)
  const resetIds = activeWords
    .filter(word => !sketchedIds.has(word.id))
    .map(word => word.id)

  if (normalizeWordStudyMode(growth.wordStudyMode) === WORD_STUDY_MODES.LEGACY) {
    await saveWordStudyMode(WORD_STUDY_MODES.PLAN_A)
  }
  await resetWordProgressBatch(resetIds)
  assertWordUser(user)
  return resetIds.length
}

export async function setLightWordDay(date) {
  if (date !== toStudyKey()) throw new Error('只能调整今天的学习计划')
  return updateGrowth(state => {
    const plan = state.days[date]?.wordPlan
    if (!plan) return
    if (plan.groups?.some(Boolean)) throw new Error('今天已经开始学习，请完成当前小组后休息，进度会保留。')
    plan.ids = plan.ids.slice(0, 11)
    plan.newIds = plan.newIds.filter(id => plan.ids.includes(id))
    plan.light = true
  })
}

export async function startWordGroup(date, groupIndex) {
  const user = requireCurrentUser(), key = `${user}:${date}:${groupIndex}`
  if (groupRequests.has(key)) return groupRequests.get(key)
  const pending = loadWordGroup(date, groupIndex, user).catch(async error => {
    if (error?.code !== '40001') throw error
    assertWordUser(user)
    await getDailyWords(date, { fresh: true })
    return loadWordGroup(date, groupIndex, user)
  }).finally(() => groupRequests.delete(key))
  groupRequests.set(key, pending)
  return pending
}

export async function prefetchWordGroup(date, groupIndex) {
  if (!canPrefetchWordGroups()) return
  const daily = getCachedDailyWords(date)
  if (!daily || groupIndex < 0 || groupIndex * WORD_GROUP_SIZE >= daily.plan.ids.length) return
  const ids = daily.plan.ids.slice(groupIndex * WORD_GROUP_SIZE, (groupIndex + 1) * WORD_GROUP_SIZE)
  if (ids.every(id => daily.answered.includes(id))) return
  try { await startWordGroup(date, groupIndex) } catch { /* Retry when the student starts this group. */ }
}

async function loadWordGroup(date, groupIndex, user) {
  if (date !== toStudyKey()) throw new Error('历史记录仅供查看，请回到今天开始学习。')
  const daily = await getDailyWords(date)
  assertWordUser(user)
  const plan = daily.plan
  const ids = plan?.ids.slice(groupIndex * WORD_GROUP_SIZE, (groupIndex + 1) * WORD_GROUP_SIZE) || []
  if (!ids.length) throw new Error('这一组没有单词')
  const existing = plan.groups?.[groupIndex]
  if (existing) {
    const cached = cachedWordGroup(date, existing)
    if (cached) return hydrateTwoPassSession(cached)
    const remote = await createDailyWordGroup(date, groupIndex, ids, [])
    assertWordUser(user)
    if (remote) return hydrateTwoPassSession(remote)
    const loaded = await getWordSession(existing)
    assertWordUser(user)
    const { data: memories, error: memoryError } = await database.from('learner_word_states').select('*').eq('learner_id', user).in('word_id', ids)
    if (memoryError) throw memoryError
    assertWordUser(user)
    loaded.memoryStates = Object.fromEntries((memories || []).map(state => [state.word_id, state]))
    return hydrateTwoPassSession(loaded)
  }
  if (ids.every(id => daily.answered.includes(id))) return { id: null, status: 'completed', questions: ids.map(id => ({wordId:id,word:daily.words.find(w=>w.id===id),selectedIndex:0,isCorrect:null})) }
  const pendingIds = ids.filter(id => !daily.answered.includes(id))
  const words = pendingIds.map(id => daily.words.find(word => word.id === id)).filter(Boolean)
  if (words.length !== pendingIds.length) throw new Error('计划中的词已被删除或停用，请在管理台恢复后继续。')
  const sessionId = `daily-${crypto.randomUUID()}`
  const groupWords = ids.map(id => daily.words.find(word => word.id === id)).filter(Boolean)
  let questions = words.map((word, index) => {
    const id = `question-${crypto.randomUUID()}`
    const choice = buildRecognitionChoice(word, groupWords, id)
    return { id, session_id: sessionId, word_id: word.id, position: index, options: choice.options, correct_option: choice.correctIndex }
  })
  let atomic
  try {
    atomic = await createDailyWordGroup(date, groupIndex, ids, questions)
  } catch (error) {
    // Older start_daily_word_group functions require the correct option to be
    // the word's Chinese meaning. Retry with that option when they reject the
    // newer "none is correct" question; other validation failures still surface.
    if (error?.code !== '22023' || error.message !== 'Word missing, inactive or not owned by learner'
      || !questions.some(q => q.options[q.correct_option] === RECOGNITION_NONE_OPTION)) throw error
    questions = questions.map(q => {
      if (q.options[q.correct_option] !== RECOGNITION_NONE_OPTION) return q
      const word = words.find(item => item.id === q.word_id)
      return { ...q, options: q.options.map((option, index) => index === q.correct_option ? word.chinese.trim() : option) }
    })
    atomic = await createDailyWordGroup(date, groupIndex, ids, questions)
  }
  assertWordUser(user)
  if (atomic) return hydrateTwoPassSession(atomic)
  // Compatibility path for databases without the optimization migration.
  const { error } = await database.from('word_quiz_sessions').insert({ id: sessionId, learner_id: user, mode: 'review', session_date: date, status: 'open' })
  if (error) throw error
  const inserted = await database.from('word_quiz_questions').insert(questions.map(({ choice, ...row }) => row))
  assertWordUser(user)
  if (inserted.error) {
    await database.from('word_quiz_sessions').delete().eq('id', sessionId).eq('learner_id', requireCurrentUser())
    throw inserted.error
  }
  const saved = await updateGrowth(state => {
    const current = state.days[date]?.wordPlan
    if (!current || current.ids.slice(groupIndex * WORD_GROUP_SIZE, (groupIndex + 1) * WORD_GROUP_SIZE).join('\0') !== ids.join('\0')) return null
    current.groups ||= []
    current.groups[groupIndex] ||= sessionId
    return current.groups[groupIndex]
  })
  if (saved.result !== sessionId) await database.from('word_quiz_sessions').delete().eq('id', sessionId).eq('learner_id', requireCurrentUser())
  if (!saved.result) throw Object.assign(new Error('单词计划已调整，正在重新读取。'), { code: '40001' })
  const { data: memories, error: memoryError } = await database.from('learner_word_states').select('*').eq('learner_id', requireCurrentUser()).in('word_id', pendingIds)
  if (memoryError) throw memoryError
  const session = await getWordSession(saved.result)
  session.memoryStates = Object.fromEntries((memories || []).map(state => [state.word_id, state]))
  return hydrateTwoPassSession(session)
}

export async function getDailyExercises(date) {
  const state = await getGrowth()
  let plan = state.days[date]?.exercisePlan
  let availableIds = null
  if (date === toStudyKey()) {
    const queue = await getExerciseQueue('daily_new', date, { includeArchivedForPlan: true })
    availableIds = new Set(queue.filter(item => item.itemType === 'question' && !item.archived).map(item => item.id))
    const allAttempts = Object.values(state.exerciseDeferrals || {}).some(entry => entry.kind === 'new' && entry.toDate <= date)
      ? await loadExerciseAttempts(queue.filter(item => item.itemType === 'question').map(item => item.id)) : []
    const carried = pendingExerciseDeferrals(state.exerciseDeferrals, date, allAttempts, queue, true).filter(entry => entry.kind === 'new').map(entry => entry.questionId)
    const updated = reconcileExercisePlan(plan, queue, date, state.exerciseDeferrals, carried)
    if (JSON.stringify(updated) !== JSON.stringify(plan)) {
      const saved = await updateGrowth(state => {
        const day = state.days[date] ||= {}
        // Reconcile against the latest saved state when another device won a write.
        day.exercisePlan = reconcileExercisePlan(day.exercisePlan, queue, date, state.exerciseDeferrals, carried)
        return day.exercisePlan
      })
      plan = saved.result
    }
  }
  const attempts = await loadExerciseAttempts(plan?.ids || [])
  const progressByQuestion = exerciseDayProgress(attempts, date, (plan?.items || []).filter(item => item.itemType === 'question'))
  const answered = [...progressByQuestion].filter(([, p]) => p.passed).map(([id]) => id)
  const progress = planProgress(plan, answered)
  const deferred = Object.entries(state.exerciseDeferrals || {}).filter(([id, entry]) => (!availableIds || availableIds.has(id)) && entry.fromDate === date && isExerciseDeferred(entry, date))
    .map(([questionId, entry]) => ({ ...entry, questionId }))
  return { plan, progress, answered, progressByQuestion: Object.fromEntries(progressByQuestion), deferred, required: !!progress.total }
}

export async function getExerciseDayAdmin(date) {
  const [daily, reviews] = await Promise.all([getDailyExercises(date), getDailyReviewPlan(date, { includeCompleted: true })])
  const questions = new Map((daily.plan?.items || []).filter(item => item.itemType === 'question')
    .map(question => [question.id, { ...question, kind: 'new', exerciseProgress: daily.progressByQuestion[question.id] }]))
  for (const review of reviews) {
    if (!questions.has(review.question_id)) questions.set(review.question_id, { ...review.question, kind: 'review', reviewReason: review.reason })
  }
  for (const entry of daily.deferred) {
    questions.set(entry.questionId, { ...entry.question, kind: entry.kind, deferredTo: entry.toDate })
  }
  return { ...daily, questions: [...questions.values()] }
}

export async function postponeDailyExercise(date, questionId, { question: knownQuestion } = {}) {
  if (date !== toStudyKey()) throw new Error('只能推延今天的习题')
  const user = requireCurrentUser()
  // The admin already has this question. Avoid reloading the entire day for
  // every click; updateGrowth still serializes and retries the cloud writes.
  const daily = knownQuestion ? null : await getExerciseDayAdmin(date)
  if (requireCurrentUser() !== user) throw new Error('账号已切换，请重新进入习题管理')
  const question = knownQuestion?.id === questionId ? knownQuestion : daily?.questions.find(item => item.id === questionId)
  if (!question) throw new Error('题目已不在今日安排中，请刷新')
  if (question.deferredTo) return
  if (question.exerciseProgress?.passed) throw new Error('这道题今天已完成，无需推延')
  const toDate = toKey(addDays(fromKey(date), 1))
  return updateGrowth(state => {
    if (requireCurrentUser() !== user) throw new Error('账号已切换，请重新进入习题管理')
    state.exerciseDeferrals ||= {}
    if (isExerciseDeferred(state.exerciseDeferrals[questionId], date)) return
    const plan = state.days[date]?.exercisePlan
    const index = plan?.ids.indexOf(questionId) ?? -1
    if (plan && index >= 0) plan.deferredOrder ||= [...plan.ids]
    state.exerciseDeferrals[questionId] = {
      fromDate: date, toDate, kind: question.kind, question, index,
      items: (plan?.items || []).filter(item => item.id === questionId || item.targetQuestionId === questionId),
      previous: state.exerciseDeferrals[questionId] ? { ...state.exerciseDeferrals[questionId], previous: null } : null
    }
    if (plan && index >= 0) {
      plan.selectionFrozen = true
      plan.ids = plan.ids.filter(id => id !== questionId)
      plan.items = orderExerciseItems(plan.ids, plan.items)
    }
  })
}

export async function undoExercisePostponement(date, questionId) {
  if (date !== toStudyKey()) throw new Error('只能撤回今天的推延')
  const user = requireCurrentUser()
  return updateGrowth(state => {
    if (requireCurrentUser() !== user) throw new Error('账号已切换，请重新进入习题管理')
    const entry = state.exerciseDeferrals?.[questionId]
    if (!entry || entry.fromDate !== date) throw new Error('推延记录已改变，请刷新后重试')
    if (entry.previous) state.exerciseDeferrals[questionId] = entry.previous
    else delete state.exerciseDeferrals[questionId]
    if (entry.kind === 'new') {
      const day = state.days[date] ||= {}
      const plan = day.exercisePlan ||= { ids: [], items: [], selectionFrozen: true }
      if (!plan.ids.includes(questionId)) {
        const order = plan.deferredOrder || []
        const position = order.indexOf(questionId)
        const next = position >= 0 ? order.slice(position + 1).find(id => plan.ids.includes(id)) : null
        const previous = position >= 0 ? order.slice(0, position).reverse().find(id => plan.ids.includes(id)) : null
        const index = next ? plan.ids.indexOf(next) : previous ? plan.ids.indexOf(previous) + 1 : Math.max(0, Math.min(entry.index, plan.ids.length))
        plan.ids.splice(index, 0, questionId)
      }
      const items = new Map([...plan.items, ...entry.items].map(item => [item.id, item]))
      plan.items = orderExerciseItems(plan.ids, [...items.values()])
      if (!Object.values(state.exerciseDeferrals).some(item => item.fromDate === date && item.kind === 'new')) delete plan.deferredOrder
    }
  })
}

export async function getLearningStatus(date) {
  const results = await Promise.allSettled([getDailyWords(date), getDailyExercises(date), getCoursePlan(date)])
  return {
    words: results[0].status === 'fulfilled' ? results[0].value : { error: results[0].reason?.message, progress: {} },
    exercises: results[1].status === 'fulfilled' ? await withExerciseReviews(results[1].value, date) : { error: results[1].reason?.message, progress: {} },
    course: results[2].status === 'fulfilled' ? results[2].value : { error: results[2].reason?.message, progress: {} }
  }
}

async function withExerciseReviews(daily, date) {
  try {
    const reviews = await getDailyReviewPlan(date, { includeCompleted: true })
    const ids = new Set(daily.plan?.ids || [])
    const additional = reviews.filter(review => !ids.has(review.question_id))
    const total = daily.progress.total + additional.length
    const completed = daily.progress.completed + additional.filter(review => review.completed).length
    return { ...daily, required: total > 0, progress: { total, completed, remaining: total - completed, complete: total > 0 && total === completed } }
  } catch (e) { return { ...daily, error: e.message, progress: { ...daily.progress, complete: false } } }
}

export async function moveDailyExercise(date, questionId, direction) {
  if (date !== toStudyKey()) throw new Error('只能调整今天的习题顺序')
  if (![-1, 1].includes(direction)) throw new Error('无效的移动方向')
  await getDailyExercises(date)
  return updateGrowth(state => {
    const plan = state.days[date]?.exercisePlan
    if (!plan) throw new Error('今日暂无习题')
    const from = plan.ids.indexOf(questionId)
    const to = from + direction
    if (from < 0) throw new Error('题目已不在今日计划中，请刷新')
    if (to < 0 || to >= plan.ids.length) return
    ;[plan.ids[from], plan.ids[to]] = [plan.ids[to], plan.ids[from]]
    if (plan.deferredOrder) {
      const ordered = [...plan.ids]
      plan.deferredOrder = plan.deferredOrder.map(id => plan.ids.includes(id) ? ordered.shift() : id)
    }
    plan.items = orderExerciseItems(plan.ids, plan.items)
  })
}
