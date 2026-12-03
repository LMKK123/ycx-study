import { createRequire } from 'node:module'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { readFileSync, mkdirSync } from 'node:fs'
import { toStudyKey, toKey, fromKey, addDays } from '../src/utils/date.js'
const require = createRequire(import.meta.url)
const { chromium } = require(process.env.STUDY_PLAYWRIGHT_PATH || 'C:/Users/15899/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright')
const server = await createServer({ cacheDir: '.tmp/vite-exercise-archive', optimizeDeps: { include: ['react', 'react-dom/client'] }, server: { host: '127.0.0.1', port: 5195, strictPort: true } })
await server.listen()
const base = 'http://127.0.0.1:5195'
const date = toStudyKey()
const tomorrow = toKey(addDays(fromKey(date), 1))
const now = new Date().toISOString()
const oldDate = '2020-01-01T12:00:00Z'
const q = (id, stem, set, order, created_at = now) => ({ id, stem, user_id: 'today-test', set_id: set, source_order: order, created_at, active: true, question_type: 'choice', options: ['正确选项', '错误选项'], correct_option: 0 })
const db = {
  exercise_sets: [{ id: 's1', user_id: 'today-test', name: '今日英语', active: true, created_at: oldDate }, { id: 's2', user_id: 'today-test', name: '往日词卡', active: true, created_at: now }, { id: 's3', user_id: 'today-test', name: '暂无安排的模块', active: true, created_at: oldDate }],
  exercise_questions: [q('done', '已经完成的新题', 's1', 1), q('q1', '第一道待完成题', 's1', 2), q('q2', '第二道待完成题', 's1', 3), q('wrong', '到期的错题复习', 's2', 2, oldDate), q('manual', '老师安排的复习题', 's2', 3, oldDate)],
  exercise_study_cards: [{ id: 'old-card', user_id: 'today-test', set_id: 's2', caption: '过去式卡片', word_pairs: [{ left: 'go', right: 'went', chinese: '去' }], target_question_id: 'wrong', source_order: 1, active: true, created_at: oldDate }],
  exercise_attempts: [{ question_id: 'done', learner_id: 'today-test', is_correct: true, mode: 'practice', attempt_date: date, answered_at: now }, { question_id: 'wrong', learner_id: 'today-test', is_correct: false, mode: 'practice', attempt_date: '2020-01-01', answered_at: oldDate }, { question_id: 'manual', learner_id: 'today-test', is_correct: true, mode: 'practice', attempt_date: '2020-01-01', answered_at: oldDate }],
  exercise_daily_records: [], exercise_daily_reviews: [{ id: 'manual-review', learner_id: 'today-test', question_id: 'manual', review_date: date, reason: 'teacher_selected', created_at: now }]
}
let profile = null
let failSave = false
let heldSave = null
let failSaveForId = null
let failDeletion = false
let heldSetDeletion = null
let failDeleteSetId = null
let failPackageCards = false
let observedStagedPackage = false
let switchAccountOnQuestions = false
const browser = await chromium.launch({ channel: process.env.STUDY_BROWSER_CHANNEL || 'msedge', headless: true })
const context = await browser.newContext({ viewport: { width: 1120, height: 960 }, timezoneId: 'Asia/Shanghai' })
await context.addInitScript(() => {window.__vite_plugin_react_preamble_installed__=true;window.$RefreshReg$=()=>{};window.$RefreshSig$=()=>type=>type;localStorage.setItem('study-helper-session', 'today-test');localStorage.setItem('study-growth-session:today-test',JSON.stringify({token:'test-only',expires_at:'2099-01-01'}))})
await context.route('https://**/*', async route => {
  const request = route.request(), url = new URL(request.url())
  if (!url.pathname.startsWith('/v1/rdb/rest/')) return route.abort()
  const table = url.pathname.split('/').at(-1)
  if (table === 'get_study_growth') return route.fulfill({ json: profile })
  if (table === 'save_study_growth_secure') {
    if (heldSave) await heldSave
    if (failSave) return route.fulfill({ status: 400, json: { message: '模拟保存失败' } })
    const body = request.postDataJSON()
    if (failSaveForId && body.p_data.exerciseDeferrals?.[failSaveForId]) return route.fulfill({ status: 400, json: { message: '模拟单题保存失败' } })
    if ((profile?.revision || 0) !== body.p_revision) return route.fulfill({ json: false })
    profile = { revision: body.p_revision + 1, data: body.p_data }
    return route.fulfill({ json: true })
  }
  if (!db[table]) return route.fulfill({ json: [] })
  const matches = row => [...url.searchParams].every(([key, value]) => {
    if (['select', 'order', 'limit', 'offset', 'on_conflict'].includes(key)) return true
    if (value.startsWith('eq.')) return String(row[key]) === value.slice(3)
    if (value.startsWith('in.')) return value.slice(4, -1).split(',').includes(String(row[key]))
    return true
  })
  if (request.method() === 'POST') {
    const body = request.postDataJSON(), rows = Array.isArray(body) ? body : [body]
    if (table === 'exercise_study_cards' && rows.some(row => row.set_id !== 's1' && row.set_id !== 's2' && row.set_id !== 's3')) {
      observedStagedPackage = db.exercise_sets.find(set => set.id === rows[0].set_id)?.active === false
      if (failPackageCards) return route.fulfill({ status: 400, json: { message: '模拟练习包预学卡保存失败' } })
    }
    db[table].push(...rows.map(row => ({ ...row, created_at: row.created_at || now })))
    if (table === 'exercise_questions' && switchAccountOnQuestions) {
      switchAccountOnQuestions = false
      await page.evaluate(() => localStorage.setItem('study-helper-session', 'other-package-user'))
    }
    return route.fulfill({ status: 201, json: rows })
  }
  if (table === 'exercise_sets' && request.method() === 'DELETE') {
    if (heldSetDeletion) await heldSetDeletion
    if (failDeleteSetId && db[table].some(row => matches(row) && row.id === failDeleteSetId)) return route.fulfill({ status: 400, json: { message: '模拟单集删除失败' } })
  }
  if (failDeletion && ['PATCH', 'DELETE'].includes(request.method())) return route.fulfill({ status: 400, json: { message: '模拟删除失败' } })
  if (request.method() === 'PATCH') { const updated = db[table].filter(matches); updated.forEach(row => Object.assign(row, request.postDataJSON())); return route.fulfill({ json: request.headers().accept?.includes('vnd.pgrst.object') ? updated[0] || null : updated }) }
  if (request.method() === 'DELETE') {
    const deleted = db[table].filter(matches)
    db[table] = db[table].filter(row => !matches(row))
    // Match the schema's cascade deletes and card target SET NULL behavior.
    if (table === 'exercise_sets' || table === 'exercise_questions') {
      const sets = new Set(table === 'exercise_sets' ? deleted.map(row => row.id) : [])
      const questions = new Set(table === 'exercise_questions' ? deleted.map(row => row.id) : db.exercise_questions.filter(row => sets.has(row.set_id)).map(row => row.id))
      db.exercise_questions = db.exercise_questions.filter(row => !questions.has(row.id))
      db.exercise_study_cards = db.exercise_study_cards.filter(row => !sets.has(row.set_id))
      db.exercise_study_cards.forEach(row => { if (questions.has(row.target_question_id)) row.target_question_id = null })
      for (const child of ['exercise_attempts', 'exercise_daily_records', 'exercise_daily_reviews']) db[child] = db[child].filter(row => !sets.has(row.set_id) && !questions.has(row.question_id))
    }
    return route.fulfill({ json: [] })
  }
  let rows = db[table].filter(matches)
  const orders = (url.searchParams.get('order') || '').split(',').filter(Boolean)
  rows.sort((a, b) => {
    for (const entry of orders) {
      const [key, direction] = entry.split('.')
      const n = typeof a[key] === 'number' ? a[key] - b[key] : String(a[key] || '').localeCompare(String(b[key] || ''))
      if (n) return direction === 'desc' ? -n : n
    }
    return 0
  })
  return route.fulfill({ json: request.headers().accept?.includes('vnd.pgrst.object') ? rows[0] || null : rows })
})
await context.route(`${base}/today-test`, route => route.fulfill({ contentType: 'text/html', body: `<!doctype html><html lang="zh"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module">
import React from '/.tmp/vite-exercise-archive/deps/react.js'; import ReactDOM from '/.tmp/vite-exercise-archive/deps/react-dom_client.js'; const {createRoot}=ReactDOM; import Admin from '/src/components/ExerciseAdmin.jsx'; import Quiz from '/src/components/ExerciseCenter.jsx'; import '/src/index.css'; import '/src/management.css';
import { getDailyExercises, getExerciseDayAdmin } from '/src/store/dailyLearning.js'; import { getExerciseQueue, getDailyReviewPlan, getExerciseAdminReport } from '/src/store/exercises.js';
window.testSchedule={getDailyExercises,getExerciseDayAdmin,getExerciseQueue,getDailyReviewPlan,getExerciseAdminReport};
const root=createRoot(document.getElementById('root')); const date=${JSON.stringify(date)};
window.showAdmin=()=>root.render(React.createElement(Admin,{dateKey:date})); window.showQuiz=()=>root.render(React.createElement(Quiz,{dateKey:date,onClose:window.showAdmin})); window.showAdmin();
</script></body></html>` }))
const page = await context.newPage()
page.setDefaultTimeout(15000)
await page.clock.install({ time: new Date(date + 'T12:00:00+08:00') })
const errors = []
page.on('pageerror', error => errors.push(error.message))
page.on('console', message => { if (message.type() === 'error') console.error('Browser:', message.text()) })
page.on('requestfailed', request => console.error('Request failed:', request.url(), request.failure()?.errorText))
const mainModule = page.locator('.today-module').filter({ has: page.getByText('今日英语', { exact: true }) })
const rows = mainModule.locator('.today-question')
const reviewRow = page.locator('.today-question').filter({ has: page.getByRole('heading', { name: '到期的错题复习', exact: true }) })
const manualRow = page.locator('.today-question').filter({ has: page.getByRole('heading', { name: '老师安排的复习题', exact: true }) })
const waitSaved = () => page.getByRole('status').filter({ hasText: '已保存' }).waitFor()
try {
  await page.goto(`${base}/today-test`)
  await rows.nth(2).waitFor()
  const counts = Object.fromEntries(Object.entries(db).map(([table, data]) => [table, data.length]))
  const library = () => page.getByRole('button', { name: '🧩 题库编排', exact: true }).click()
  const todayView = () => page.getByRole('button', { name: '今日安排', exact: true }).click()
  const orderRow = stem => page.locator('.exercise-order-row.question').filter({ has: page.getByText(stem, { exact: true }) })
  const q1 = page.locator('.today-question').filter({ has: page.getByRole('heading', { name: '第一道待完成题', exact: true }) })

  // A postponed row must also disappear, including its saved scheduling copy.
  await q1.getByRole('button', { name: '推到明天', exact: true }).click()
  await waitSaved()
  await q1.getByRole('button', { name: '归档习题', exact: true }).click()
  await page.getByRole('status').filter({ hasText: '已归档' }).waitFor()
  assert.equal(await q1.count(), 0)
  assert.equal(db.exercise_questions.find(q => q.id === 'q1').active, false)
  assert.equal((await page.evaluate(date => window.testSchedule.getExerciseDayAdmin(date), date)).questions.some(q => q.id === 'q1'), false)
  await library()
  await orderRow('第一道待完成题').waitFor()
  assert.match(await orderRow('第一道待完成题').innerText(), /已归档/)
  await page.getByRole('combobox', { name: '习题归档状态', exact: true }).selectOption('archived')
  assert.equal(await page.locator('.exercise-order-row.question').count(), 1)
  await orderRow('第一道待完成题').getByRole('button', { name: '恢复习题', exact: true }).click()
  await page.getByRole('status').filter({ hasText: '已恢复' }).waitFor()
  assert.equal(db.exercise_questions.find(q => q.id === 'q1').active, true)
  await page.getByRole('combobox', { name: '习题归档状态', exact: true }).selectOption('all')
  await orderRow('第二道待完成题').getByRole('button', { name: '归档习题', exact: true }).click()
  await page.getByRole('status').filter({ hasText: '已归档' }).waitFor()
  assert(!(await page.evaluate(date => window.testSchedule.getDailyExercises(date), date)).plan.ids.includes('q2'), 'Archived questions leave already saved daily plans')
  await orderRow('第二道待完成题').getByRole('button', { name: '恢复习题', exact: true }).click()
  await page.getByRole('status').filter({ hasText: '已恢复' }).waitFor()
  assert((await page.evaluate(date => window.testSchedule.getDailyExercises(date), date)).plan.ids.includes('q2'))

  // Archive a review and then its entire set. Restoring the set must keep the
  // individually archived question archived and leave all records/cards intact.
  await page.locator('.exercise-set-option').filter({ hasText: '往日词卡' }).locator('button').first().click()
  await orderRow('到期的错题复习').getByRole('button', { name: '归档习题', exact: true }).click()
  await page.getByRole('status').filter({ hasText: '已归档' }).waitFor()
  for (const mode of ['practice', 'daily_new', 'mistakes']) {
    const queue = await page.evaluate(({ mode, date }) => window.testSchedule.getExerciseQueue(mode, date, { includeScheduled: true, includeCompleted: true }), { mode, date })
    assert(!queue.some(item => item.id === 'wrong' || item.id === 'old-card'))
  }
  assert(!(await page.evaluate(date => window.testSchedule.getDailyReviewPlan(date), date)).some(entry => entry.question_id === 'wrong'))
  const report = await page.evaluate(date => window.testSchedule.getExerciseAdminReport(date), date)
  assert(report.questionTracking.some(q => q.id === 'wrong' && q.attemptCount === 1), 'Archived attempt history remains visible')
  await todayView()
  await page.locator('.today-module-overview-card').filter({ hasText: '往日词卡' }).getByRole('button', { name: '归档习题集', exact: true }).click()
  await page.getByRole('status').filter({ hasText: '已归档' }).waitFor()
  assert.equal(await page.locator('.today-module-overview-card').filter({ hasText: '往日词卡' }).count(), 0)
  assert.equal((await page.evaluate(date => window.testSchedule.getExerciseDayAdmin(date), date)).questions.some(q => q.setId === 's2'), false)
  await library()
  await page.getByRole('combobox', { name: '习题集归档状态', exact: true }).selectOption('archived')
  await page.getByRole('button', { name: '恢复习题集“往日词卡”', exact: true }).waitFor()
  assert.match(await orderRow('到期的错题复习').innerText(), /已归档/)
  await page.setViewportSize({ width: 390, height: 844 })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
  await page.screenshot({ path: 'docs/preview/exercise-archive-mobile.png', fullPage: true })
  await page.setViewportSize({ width: 1120, height: 960 })
  await page.screenshot({ path: 'docs/preview/exercise-archive-desktop.png', fullPage: true })
  await page.getByRole('button', { name: '恢复习题集“往日词卡”', exact: true }).click()
  await page.getByRole('status').filter({ hasText: '已恢复' }).waitFor()
  assert.equal(db.exercise_sets.find(set => set.id === 's2').active, true)
  assert.equal(db.exercise_questions.find(q => q.id === 'wrong').active, false)
  await page.getByRole('combobox', { name: '习题集归档状态', exact: true }).selectOption('all')
  await orderRow('到期的错题复习').getByRole('button', { name: '恢复习题', exact: true }).click()
  await page.getByRole('status').filter({ hasText: '已恢复' }).waitFor()
  const restored = await page.evaluate(date => window.testSchedule.getExerciseQueue('mistakes', date, { includeScheduled: true }), date)
  assert(restored.some(q => q.id === 'wrong'))
  assert(restored.some(q => q.id === 'old-card'))

  // A failed save must roll back optimistic status and survive a full reload.
  failDeletion = true
  await orderRow('到期的错题复习').getByRole('button', { name: '归档习题', exact: true }).click()
  await page.locator('.exercise-admin-error').filter({ hasText: '归档失败' }).waitFor()
  assert.equal(db.exercise_questions.find(q => q.id === 'wrong').active, true)
  await orderRow('到期的错题复习').getByRole('button', { name: '归档习题', exact: true }).waitFor()
  failDeletion = false
  await page.getByRole('button', { name: '归档习题集“往日词卡”', exact: true }).click()
  await page.getByRole('status').filter({ hasText: '已归档' }).waitFor()
  await page.reload()
  await library()
  await page.getByRole('button', { name: '恢复习题集“往日词卡”', exact: true }).waitFor()
  for (const [table, count] of Object.entries(counts)) assert.equal(db[table].length, count, `${table} must retain all rows`)
  assert.deepEqual(errors, [])
  console.log('PASS archive/restore, postponed snapshots, reviews, study cards, independent set/question states, persistence, history, failure rollback and mobile/desktop layout.')
} catch (error) {
  console.error('Page errors:', errors)
  console.error((await page.locator('body').innerText()).slice(0, 5000))
  throw error
} finally {
  await context.close(); await browser.close(); await server.close()
}
