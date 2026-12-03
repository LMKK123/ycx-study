import { browserStorage } from '../lib/browserStorage.js'
import { growthChanges, markWordEventSynced } from '../lib/wordAnswerSync'
import { requireCurrentUser, getCurrentUser, isAdminActing } from '../lib/auth'
import { getGrowth, updateGrowth, emptyGrowth } from './growth'
import { applyDailyWordAnswer, isGroupRetry, passedWordIds } from '../lib/dailyWordPractice'
import { invalidateQueueCache } from './words'
import { toStudyKey } from '../utils/date'
import { cachedGrowthRecord } from '../lib/growthStorage'

const prefix = 'study-word-answer-v2:'
const recallPrefix = 'study-word-recall-v1:'
const dailyPrefix = 'study-word-day-v2:'
const sessionPrefix = 'study-word-group-v2:'
let running = null
let timer = null
let retryMs = 2000
let syncError = ''
let activeUser = null
function notify() { window.dispatchEvent(new Event('study-word-sync-changed')) }
function entries(user) {
  const result = []
  for (const key of browserStorage.keys(`${prefix}${user}:`)) {
    const value = JSON.parse(browserStorage.getItem(key))
    result.push({ key, ...value })
  }
  return result.sort((a, b) => a.command.answeredAt.localeCompare(b.command.answeredAt) || a.key.localeCompare(b.key))
}
function recallEntries(user) {
  return browserStorage.keys(`${recallPrefix}${user}:`).map(key => ({ key, record: JSON.parse(browserStorage.getItem(key)) }))
}
export function localWordRecalls(user = requireCurrentUser()) {
  return isAdminActing() ? [] : recallEntries(user).map(item => item.record)
}
export async function recordWordRecall(word, seconds) {
  if (isAdminActing()) return
  const user = requireCurrentUser()
  const at = new Date().toISOString()
  const id = crypto.randomUUID()
  const record = { id, wordId: word.id, spelling: word.spelling, seconds, at, date: toStudyKey() }
  await browserStorage.setItem(`${recallPrefix}${user}:${id}`, JSON.stringify(record))
  kickWordSync()
}
export function overlayWordAnswers(state, user = requireCurrentUser()) {
  const next = structuredClone(state)
  for (const item of entries(user)) applyDailyWordAnswer(next, item.command)
  return next
}
export function localWordGrowth() {
  if (isAdminActing()) return null
  const user = requireCurrentUser()
  const row = cachedGrowthRecord(user)
  return row ? overlayWordAnswers({ ...emptyGrowth(), ...row.data }, user) : null
}
export async function wordGrowth(fresh = false) {
  const user = requireCurrentUser()
  const local = localWordGrowth()
  if (local && !fresh) return local
  const saved = await getGrowth()
  if (getCurrentUser() !== user) throw new Error('账号已切换，请重新进入学习。')
  return overlayWordAnswers(saved, user)
}
export async function cacheWordDay(date, daily) {
  if (isAdminActing()) return
  await browserStorage.setItem(`${dailyPrefix}${requireCurrentUser()}:${date}`, JSON.stringify(daily))
}
export function cachedWordDay(date) {
  return JSON.parse(browserStorage.getItem(`${dailyPrefix}${requireCurrentUser()}:${date}`) || 'null')
}
export async function cacheWordGroup(session) {
  if (isAdminActing()) return
  // practiceState is rebuilt from growth; sketchMap is reloaded from the sketch outbox.
  const { practiceState, sketchMap, ...definition } = session
  await browserStorage.setItem(`${sessionPrefix}${requireCurrentUser()}:${session.date}:${session.id}`, JSON.stringify(definition))
}
export function cachedWordGroup(date, id) {
  if (isAdminActing()) return null
  return JSON.parse(browserStorage.getItem(`${sessionPrefix}${requireCurrentUser()}:${date}:${id}`) || 'null')
}
async function persistWordAnswer(state, command) {
  if (command.user !== requireCurrentUser() || isAdminActing()) throw new Error('请使用学生账号学习。')
  await browserStorage.refresh(`${prefix}${command.user}:`)
  if (command.user !== requireCurrentUser()) throw new Error('账号已切换，请重新进入学习。')
  const key = `${prefix}${command.user}:${command.question.id}`
  const existing = JSON.parse(browserStorage.getItem(key) || 'null')
  const next = structuredClone(state)
  // Include answers from another tab before calculating the next local score.
  const current = overlayWordAnswers(next, command.user)
  let result = applyDailyWordAnswer(current, existing?.command || command)
  // Validate on a copy, then commit before returning any answer feedback.
  const committed = JSON.parse(await browserStorage.updateItem(key, value => value ?? JSON.stringify({ command, synced: false })))
  if (command.user !== requireCurrentUser() || isAdminActing()) throw new Error('账号已切换，原账号的答案已保存在本机。')
  if (!existing && JSON.stringify(committed.command) !== JSON.stringify(command)) {
    // IDB still deduplicates concurrent submissions on browsers without locks.
    const canonical = overlayWordAnswers(state, command.user)
    result = applyDailyWordAnswer(canonical, committed.command)
    Object.assign(current, canonical)
  }
  invalidateQueueCache()
  const day = cachedWordDay(command.date)
  if (day) {
    const answered = passedWordIds(current.days[command.date], day.answered)
    await cacheWordDay(command.date, { ...day, answered }).catch(() => {})
  }
  kickWordSync()
  return { state: current, ...result }
}
export function wordSyncStatus() {
  const user = getCurrentUser()
  if (user !== activeUser) { syncError = ''; activeUser = user }
  const ids = new Set(user ? entries(user).filter(item => !item.synced).map(item => item.command.question.id) : [])
  // Counting pending receipts must not clone/replay the whole study history on
  // every progress notification. Unsent commands are already counted above.
  const local = user && !isAdminActing() ? cachedGrowthRecord(user)?.data : null
  for (const day of Object.values(local?.days || {})) {
    for (const event of [...Object.values(day.wordEvents || day.wordResults || {}), ...Object.values(day.wordMemoryEvents || {})]) if (!event.synced) ids.add(event.log.question_id)
  }
  const pending = ids.size + (user && !isAdminActing() ? recallEntries(user).length : 0)
  return { pending, error: syncError, syncing: !!running && pending > 0 }
}

export async function projectWordEvent(event) {
  if (!event || event.synced) return
  const user = requireCurrentUser()
  if (event.log.learner_id !== user) throw new Error('账号已切换，请重新进入学习。')
  await updateGrowth(state => {
    markWordEventSynced(state, event)
    return { answers: [{ event }], completed: [] }
  }, { commit: batchCommit })
  invalidateQueueCache()
}

function batchCommit(before, after, result, changes) {
  return { name: 'commit_word_answer_batch', args: {
    p_changes: changes || growthChanges(before, after), p_answers: result.answers, p_completed: result.completed
  } }
}

async function saveAnswerBatch(user, batch) {
  return updateGrowth(state => {
    const answers = [], completed = new Map()
    for (const { command } of batch) {
      if (command.user !== user) throw new Error('答题账号不匹配。')
      const q = command.question
      const result = applyDailyWordAnswer(state, command)
      markWordEventSynced(state, result.event)
      answers.push({ event: result.event, question: {
        id: q.id, session_id: q.sessionId, word_id: q.wordId, position: q.position,
        options: q.options, correct_option: q.correctIndex, retry: isGroupRetry(q),
        selected_option: result.answer.selectedIndex, is_correct: result.answer.isCorrect, answered_at: result.answer.answeredAt
      } })
      const group = cachedWordGroup(command.date, q.sessionId)
      if (group?.questions.length && group.questions.every(question => passedWordIds(state.days[command.date]).includes(question.wordId))) {
        completed.set(q.sessionId, { id: q.sessionId, at: command.answeredAt })
      }
    }
    return { answers, completed: [...completed.values()] }
  }, { commit: batchCommit })
}

export async function flushWordAnswers() {
  if (running) return running
  if (!getCurrentUser() || isAdminActing() || navigator.onLine === false) return
  const user = requireCurrentUser()
  activeUser = user
  clearTimeout(timer)
  running = (async () => {
    // navigator.locks also prevents two tabs from projecting the same outbox
    // concurrently. Cloud growth still uses its existing revision/CAS guard.
    const work = async () => {
      await browserStorage.refresh(`${prefix}${user}:`)
      let saved
      // Drain answers arriving during a request immediately, without the old
      // retry delay. Bound each transaction so an offline backlog stays small.
      for (;;) {
        if (getCurrentUser() !== user) return
        const batch = entries(user).filter(item => !item.synced).slice(0, 32)
        if (!batch.length) break
        saved = (await saveAnswerBatch(user, batch)).state
        if (getCurrentUser() !== user) return
        for (const item of batch) await browserStorage.setItem(item.key, JSON.stringify({ command: item.command, synced: true }))
        invalidateQueueCache()
        notify()
      }
      await browserStorage.refresh(`${recallPrefix}${user}:`)
      for (;;) {
        if (getCurrentUser() !== user) return
        const batch = recallEntries(user).slice(0, 32)
        if (!batch.length) break
        await updateGrowth(state => {
          for (const { record } of batch) {
            const day = state.days[record.date] ||= {}
            ;(day.wordRecalls ||= {})[record.id] = record
          }
        })
        if (getCurrentUser() !== user) return
        for (const item of batch) await browserStorage.removeItem(item.key)
        notify()
      }
      // Recover projections saved by the previous version, including past days.
      saved ||= await getGrowth()
      const recovery = []
      for (const [, day] of Object.entries(saved.days).sort(([a], [b]) => a.localeCompare(b))) {
        const events = new Map([...Object.values(day.wordResults || {}), ...Object.values(day.wordEvents || {}), ...Object.values(day.wordMemoryEvents || {})].map(event => [event.log.id, event]))
        for (const event of events.values()) {
          if (getCurrentUser() !== user) return
          if (!event.synced) recovery.push(event)
        }
      }
      for (let offset = 0; offset < recovery.length; offset += 32) {
        if (getCurrentUser() !== user) return
        const events = recovery.slice(offset, offset + 32)
        saved = (await updateGrowth(state => {
          events.forEach(event => markWordEventSynced(state, event))
          return { answers: events.map(event => ({ event })), completed: [] }
        }, { commit: batchCommit })).state
      }
      // Past-day commands already committed to growth are redundant; keep all
      // unsynced commands and the current day's refresh recovery records.
      if (getCurrentUser() === user) {
        for (const item of entries(user)) {
          if (item.synced && item.command.date < toStudyKey() && saved.days[item.command.date]?.wordAnswers?.[item.command.question.id]) await browserStorage.removeItem(item.key)
        }
      }
    }
    if (navigator.locks) await navigator.locks.request(`${prefix}${user}`, work)
    else await work()
    syncError = ''; retryMs = 2000
  })().catch(error => {
    if (getCurrentUser() === user) syncError = error?.message || '同步暂时失败'
    retryMs = Math.min(30000, retryMs * 2)
  }).finally(() => {
    running = null
    notify()
    if (getCurrentUser() && getCurrentUser() !== user && !isAdminActing()) { kickWordSync(); return }
    if (getCurrentUser() && !isAdminActing() && (syncError || wordSyncStatus().pending)) timer = setTimeout(kickWordSync, retryMs)
  })
  notify()
  return running
}
export function kickWordSync() { void flushWordAnswers() }
window.addEventListener('online', kickWordSync)
window.addEventListener('study-storage-changed', event => {
  if (event.detail?.keys?.some(key => (key.startsWith(prefix) || key.startsWith(recallPrefix)))) { notify(); kickWordSync() }
})

export async function saveLocalWordAnswer(state, command) {
  const run = () => persistWordAnswer(state, command)
  // Local commits must never wait behind the uploader's network transaction.
  return globalThis.navigator?.locks ? navigator.locks.request(prefix + command.user + ':local', run) : run()
}
