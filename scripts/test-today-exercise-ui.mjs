import { createRequire } from 'node:module'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { readFileSync, mkdirSync } from 'node:fs'
import { toStudyKey, toKey, fromKey, addDays } from '../src/utils/date.js'
const require = createRequire(import.meta.url)
const { chromium } = require(process.env.STUDY_PLAYWRIGHT_PATH || 'C:/Users/15899/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright')
const port = Number(process.env.STUDY_TODAY_TEST_PORT || 5194)
const server = await createServer({ server: { host: '127.0.0.1', port, strictPort: true } })
await server.listen()
const base = `http://127.0.0.1:${port}`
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
  if (request.method() === 'PATCH') { db[table].filter(matches).forEach(row => Object.assign(row, request.postDataJSON())); return route.fulfill({ json: [] }) }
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
import React from '/node_modules/.vite/deps/react.js'; import ReactDOM from '/node_modules/.vite/deps/react-dom_client.js'; const {createRoot}=ReactDOM; import Admin from '/src/components/ExerciseAdmin.jsx'; import Quiz from '/src/components/ExerciseCenter.jsx'; import '/src/index.css'; import '/src/management.css';
import { getDailyExercises, getExerciseDayAdmin } from '/src/store/dailyLearning.js'; import { getExerciseQueue, getDailyReviewPlan } from '/src/store/exercises.js';
window.testSchedule={getDailyExercises,getExerciseDayAdmin,getExerciseQueue,getDailyReviewPlan};
const root=createRoot(document.getElementById('root')); const date=${JSON.stringify(date)};
window.showAdmin=()=>root.render(React.createElement(Admin,{dateKey:date})); window.showQuiz=()=>root.render(React.createElement(Quiz,{dateKey:date,onClose:window.showAdmin})); window.showAdmin();
</script></body></html>` }))
const page = await context.newPage()
page.setDefaultTimeout(15000)
await page.clock.install({ time: new Date(date + 'T12:00:00+08:00') })
const errors = []
page.on('pageerror', error => errors.push(error.message))
const mainModule = page.locator('.today-module').filter({ has: page.getByText('今日英语', { exact: true }) })
const rows = mainModule.locator('.today-question')
const reviewRow = page.locator('.today-question').filter({ has: page.getByRole('heading', { name: '到期的错题复习', exact: true }) })
const manualRow = page.locator('.today-question').filter({ has: page.getByRole('heading', { name: '老师安排的复习题', exact: true }) })
const waitSaved = () => page.getByRole('status').filter({ hasText: '已保存' }).waitFor()
try {
  await page.goto(`${base}/today-test`)
  await rows.nth(2).waitFor()
  assert.equal(await rows.count(), 3)
  assert.equal(await page.locator('.today-module').count(), 3)
  assert.match(await reviewRow.innerText(), /复习题/)
  assert.match(await mainModule.locator('.today-module-heading').innerText(), /今日 3 题 · 已完成 1 · 待完成 2/)
  assert.equal(await rows.first().getByRole('button', { name: '推到明天', exact: true }).isDisabled(), true)
  assert.match(await rows.first().innerText(), /已完成/)
  await page.getByRole('button', { name: '上移第 3 题', exact: true }).click()
  await waitSaved()
  assert.deepEqual(profile.data.days[date].exercisePlan.ids, ['done', 'q2', 'q1'])
  await page.reload(); await rows.nth(2).waitFor()
  assert.match(await rows.nth(1).innerText(), /第二道待完成题/)
  await rows.nth(1).getByRole('button', { name: '添加预学卡' }).click()
  await page.getByLabel(/^选择预学卡/).selectOption('old-card')
  await page.getByRole('button', { name: '加入这道题', exact: true }).click()
  await waitSaved()
  assert.equal(db.exercise_study_cards.length, 2)
  assert.equal(db.exercise_study_cards[0].target_question_id, 'wrong')
  assert.equal(db.exercise_study_cards[1].target_question_id, 'q2')
  await rows.nth(2).getByRole('button', { name: '添加预学卡' }).click()
  await page.getByRole('button', { name: '新建预学卡', exact: true }).click()
  await page.getByLabel('学习提示（可选）', { exact: true }).fill('新建的变化卡')
  await page.getByLabel('单词变化（最多 5 组）').fill('eat -> ate | 吃')
  await page.getByRole('button', { name: '新建并加入这道题' }).click()
  await waitSaved()
  assert.equal(db.exercise_study_cards.length, 3)
  assert.equal(db.exercise_study_cards[2].target_question_id, 'q1')
  // Fresh questions after finishing remain visible and do not reset manual order.
  db.exercise_questions.push(q('q3', '后来添加的新题', 's1', 10))
  await page.getByRole('button', { name: '刷新列表' }).click()
  await rows.nth(3).waitFor()
  assert.deepEqual(profile.data.days[date].exercisePlan.ids, ['done', 'q2', 'q1', 'q3'])
  const planBeforeFailure = structuredClone(profile.data.days[date].exercisePlan)
  failSave = true
  await page.getByRole('button', { name: '上移第 4 题', exact: true }).click()
  await page.getByRole('alert').filter({ hasText: '模拟保存失败' }).waitFor()
  assert.deepEqual(profile.data.days[date].exercisePlan, planBeforeFailure)
  failSave = false
  await page.getByRole('button', { name: '刷新列表' }).click()
  await rows.nth(3).waitFor()
  const delayedRow = () => page.locator('.today-question').filter({ has: page.getByRole('heading', { name: '第二道待完成题', exact: true }) })
  const firstPendingRow = page.locator('.today-question').filter({ has: page.getByRole('heading', { name: '第一道待完成题', exact: true }) })
  // Hold the cloud response indefinitely: several rows must update immediately
  // and remain actionable while earlier writes are still pending.
  let releaseSave
  heldSave = new Promise(resolve => { releaseSave = resolve })
  await delayedRow().getByRole('button', { name: '推到明天', exact: true }).click()
  await delayedRow().getByRole('button', { name: '撤回', exact: true }).waitFor()
  assert.equal(profile.data.exerciseDeferrals?.q2, undefined)
  assert.equal(await firstPendingRow.getByRole('button', { name: '推到明天', exact: true }).isEnabled(), true)
  await firstPendingRow.getByRole('button', { name: '推到明天', exact: true }).click()
  assert.match(await mainModule.locator('.today-module-heading').innerText(), /今日 2 题 · 已完成 1 · 待完成 1 · 已推延 2 题/)
  assert.match(await page.getByRole('status').innerText(), /后台保存 2 道题/)
  assert.equal(await page.getByText('正在读取今日安排…', { exact: true }).count(), 0)
  heldSave = null; releaseSave()
  await waitSaved()
  assert.equal(profile.data.exerciseDeferrals.q1.toDate, tomorrow)
  assert.equal(profile.data.exerciseDeferrals.q2.toDate, tomorrow)
  await firstPendingRow.getByRole('button', { name: '撤回', exact: true }).click(); await waitSaved()
  await delayedRow().getByRole('button', { name: '撤回', exact: true }).click(); await waitSaved()
  // A failed write must restore only its own row and let the next save run.
  heldSave = new Promise(resolve => { releaseSave = resolve })
  failSaveForId = 'q1'
  await firstPendingRow.getByRole('button', { name: '推到明天', exact: true }).click()
  await delayedRow().getByRole('button', { name: '推到明天', exact: true }).click()
  heldSave = null; releaseSave()
  await page.getByRole('alert').filter({ hasText: '模拟单题保存失败' }).waitFor()
  await page.getByRole('button', { name: '刷新列表', exact: true }).waitFor({ state: 'visible' })
  await page.waitForFunction(() => ![...document.querySelectorAll('button')].find(button => button.textContent === '刷新列表').disabled)
  assert.equal(profile.data.exerciseDeferrals.q1, undefined)
  assert.equal(profile.data.exerciseDeferrals.q2.toDate, tomorrow)
  assert.equal(await firstPendingRow.getByRole('button', { name: '推到明天', exact: true }).isEnabled(), true)
  failSaveForId = null
  await delayedRow().getByRole('button', { name: '撤回', exact: true }).click(); await waitSaved()
  const attemptsBefore = structuredClone(db.exercise_attempts)
  await delayedRow().getByRole('button', { name: '推到明天', exact: true }).click()
  await waitSaved()
  assert.equal(profile.data.exerciseDeferrals.q2.toDate, tomorrow)
  assert.deepEqual(profile.data.days[date].exercisePlan.ids, ['done', 'q1', 'q3'])
  assert.match(await mainModule.locator('.today-module-heading').innerText(), /今日 3 题 · 已完成 1 · 待完成 2 · 已推延 1 题/)
  await page.reload(); await delayedRow().getByRole('button', { name: '撤回', exact: true }).waitFor()
  let queues = await page.evaluate(async date => ({
    daily: await window.testSchedule.getDailyExercises(date),
    module: await window.testSchedule.getExerciseQueue('practice', date, { setId: 's1', includeCompleted: true })
  }), date)
  assert(!queues.daily.plan.items.some(item => item.id === 'q2' || item.targetQuestionId === 'q2'))
  assert(!queues.module.some(item => item.id === 'q2' || item.targetQuestionId === 'q2'))
  // Failed undo and failed postponement both leave the saved arrangement intact.
  failSave = true
  await delayedRow().getByRole('button', { name: '撤回', exact: true }).click()
  await page.getByRole('alert').filter({ hasText: '模拟保存失败' }).waitFor()
  assert.equal(profile.data.exerciseDeferrals.q2.toDate, tomorrow)
  failSave = false
  await delayedRow().getByRole('button', { name: '撤回', exact: true }).click(); await waitSaved()
  assert.deepEqual(profile.data.days[date].exercisePlan.ids, ['done', 'q2', 'q1', 'q3'])
  failSave = true
  await delayedRow().getByRole('button', { name: '推到明天', exact: true }).click()
  await page.getByRole('alert').filter({ hasText: '模拟保存失败' }).waitFor()
  assert.equal(profile.data.exerciseDeferrals.q2, undefined)
  failSave = false
  await delayedRow().getByRole('button', { name: '推到明天', exact: true }).click(); await waitSaved()
  await reviewRow.getByRole('button', { name: '推到明天', exact: true }).click(); await waitSaved()
  await manualRow.getByRole('button', { name: '推到明天', exact: true }).click(); await waitSaved()
  assert.equal((await page.evaluate(date => window.testSchedule.getDailyReviewPlan(date), date)).length, 0)
  assert.deepEqual(db.exercise_attempts, attemptsBefore)
  await page.screenshot({ path: 'docs/preview/today-exercises-desktop.png', fullPage: true })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.screenshot({ path: 'docs/preview/today-exercises-mobile.png', fullPage: true })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
  // Move the study clock forward and verify the same student queues used by the app.
  await page.clock.setFixedTime(new Date(tomorrow + 'T12:00:00+08:00'))
  const nextDay = await page.evaluate(async date => ({ daily: await window.testSchedule.getDailyExercises(date), reviews: await window.testSchedule.getDailyReviewPlan(date) }), tomorrow)
  assert(nextDay.daily.plan.ids.includes('q2'))
  assert(nextDay.daily.plan.items.some(item => item.targetQuestionId === 'q2'))
  assert(nextDay.reviews.some(review => review.question_id === 'wrong'))
  assert(nextDay.reviews.some(review => review.question_id === 'manual'), 'Postponed teacher assignments must appear tomorrow even without an automatic review')
  db.exercise_attempts.push({ question_id: 'q2', learner_id: 'today-test', is_correct: true, mode: 'practice', attempt_date: tomorrow, answered_at: tomorrow + 'T05:00:00Z' })
  const afterPass = await page.evaluate(date => window.testSchedule.getDailyExercises(date), tomorrow)
  assert(afterPass.plan.ids.includes('q2'))
  assert(afterPass.answered.includes('q2'))
  db.exercise_attempts.pop()
  db.exercise_attempts.push({ question_id: 'manual', learner_id: 'today-test', is_correct: true, mode: 'mistakes', attempt_date: tomorrow, answered_at: tomorrow + 'T05:00:00Z' })
  const reviewsAfterPass = await page.evaluate(async date => ({ pending: await window.testSchedule.getDailyReviewPlan(date), all: await window.testSchedule.getDailyReviewPlan(date, { includeCompleted: true }) }), tomorrow)
  assert(!reviewsAfterPass.pending.some(review => review.question_id === 'manual'))
  assert(reviewsAfterPass.all.some(review => review.question_id === 'manual' && review.completed))
  db.exercise_attempts.pop()
  await page.clock.setFixedTime(new Date(date + 'T12:00:00+08:00'))
  await delayedRow().getByRole('button', { name: '撤回', exact: true }).click(); await waitSaved()
  await reviewRow.getByRole('button', { name: '撤回', exact: true }).click(); await waitSaved()
  await manualRow.getByRole('button', { name: '撤回', exact: true }).click(); await waitSaved()
  await page.evaluate(() => window.showQuiz())
  await page.getByRole('heading', { name: '最近七天练习' }).waitFor()
  await page.getByRole('button', { name: /开始今日练习/ }).click()
  await page.getByRole('heading', { name: '过去式卡片', exact: true }).waitFor()
  // Pre-learning now advances automatically after its existing timer.
  await page.getByRole('heading', { name: '第二道待完成题', exact: true }).waitFor()
  await page.getByRole('button', { name: /正确选项/ }).click()
  await page.getByRole('heading', { name: '新建的变化卡', exact: true }).waitFor()
  await page.evaluate(() => window.showAdmin())
  await page.locator('.today-ai-import').waitFor()
  const upload = page.getByLabel('选择 AI 今日练习包', { exact: true })
  const originalCounts = Object.fromEntries(['exercise_sets', 'exercise_questions', 'exercise_study_cards', 'exercise_attempts'].map(table => [table, db[table].length]))
  await upload.setInputFiles({ name: 'invalid.json', mimeType: 'application/json', buffer: Buffer.from('{"version":1,"kind":"daily-exercise-package","title":"错误包","items":[{"type":"choice","stem":"错误选项","options":{},"answer":"A"}]}') })
  await page.locator('.today-ai-import-preview.invalid').waitFor()
  assert(await page.getByRole('button', { name: '导入到今日练习（1 题）', exact: true }).isDisabled())
  assert.equal(db.exercise_sets.length, originalCounts.exercise_sets)
  const packageBuffer = readFileSync('public/exercise-templates/daily-exercise-package.example.json')
  const sample = JSON.parse(packageBuffer)
  await upload.setInputFiles({ name: 'daily-package.json', mimeType: 'application/json', buffer: packageBuffer })
  const importButton = page.getByRole('button', { name: '导入到今日练习（5 题）', exact: true })
  await importButton.waitFor({ state: 'visible' })
  await page.getByText('检查预学卡、题目与答案', { exact: true }).click()
  assert.match(await page.locator('.today-ai-content-preview').innerText(), /一般过去时描述过去发生的事情/)
  await importButton.click()
  await page.getByRole('status').filter({ hasText: '导入完成' }).waitFor()
  assert(observedStagedPackage, 'Package must remain inactive until all cards save')
  const newSet = db.exercise_sets.find(set => set.name === sample.title)
  assert(newSet?.active)
  const importedQuestions = db.exercise_questions.filter(q => q.set_id === newSet.id)
  const importedCards = db.exercise_study_cards.filter(card => card.set_id === newSet.id)
  assert.equal(importedQuestions.length, 5)
  assert.equal(importedCards.length, 3)
  for (const card of importedCards) {
    assert.equal(card.target_question_id, importedQuestions.find(q => q.source_order > card.source_order).id)
  }
  const packageModule = page.locator('.today-module').filter({ has: page.getByText(sample.title, { exact: true }) })
  assert.equal(await packageModule.locator('.today-question').count(), 5)
  const plannedIds = await page.evaluate(async date => (await window.testSchedule.getDailyExercises(date)).plan.ids, date)
  assert(importedQuestions.every(q => plannedIds.includes(q.id)), 'Every imported question must appear today')
  await page.reload()
  await packageModule.waitFor()
  assert.equal(await packageModule.locator('.today-attached-cards details').count(), 3)
  const savedCounts = Object.fromEntries(Object.keys(originalCounts).map(table => [table, db[table].length]))
  failPackageCards = true
  await upload.setInputFiles({ name: 'daily-package.json', mimeType: 'application/json', buffer: packageBuffer })
  await importButton.click()
  await page.getByRole('alert').filter({ hasText: '模拟练习包预学卡保存失败' }).waitFor()
  for (const [table, count] of Object.entries(savedCounts)) assert.equal(db[table].length, count, `${table}: failure must roll back new package only`)
  assert(!db.exercise_sets.some(set => set.name === `${sample.title}（2）`))
  failPackageCards = false
  switchAccountOnQuestions = true
  await importButton.click()
  await page.getByRole('alert').filter({ hasText: '账号已切换' }).waitFor()
  for (const [table, count] of Object.entries(savedCounts)) assert.equal(db[table].length, count, `${table}: account switch must clean only the staged import`)
  await page.evaluate(() => localStorage.setItem('study-helper-session', 'today-test'))
  await importButton.click()
  await page.getByRole('status').filter({ hasText: '导入完成' }).waitFor()
  assert(db.exercise_sets.some(set => set.name === `${sample.title}（2）` && set.active), 'Retry adds a distinct module without overwriting')
  assert.equal(db.exercise_attempts.length, savedCounts.exercise_attempts, 'Importing never creates answers')
  await page.setViewportSize({ width: 390, height: 844 })
  mkdirSync('docs/preview', { recursive: true })
  await page.screenshot({ path: 'docs/preview/daily-package-mobile.png' })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
  await page.setViewportSize({ width: 1280, height: 960 })
  await page.screenshot({ path: 'docs/preview/daily-package-desktop.png' })
  // Deletion uses isolated records and the same UI a parent uses.
  db.exercise_sets.push({ id: 'delete-set', user_id: 'today-test', name: '删除功能测试集', active: true, created_at: now })
  db.exercise_questions.push(q('delete-q', '可以删除的习题', 'delete-set', 5), q('keep-q', '保留到删除整集的习题', 'delete-set', 6))
  const pair = { left: 'go', right: 'went', chinese: '去' }
  const secondPair = { left: 'eat', right: 'ate', chinese: '吃' }
  const testCard = (id, pairs, extra = {}) => ({ id, user_id: 'today-test', set_id: 'delete-set', word_pairs: pairs, source_order: 1, active: true, created_at: now, target_question_id: 'delete-q', ...extra })
  db.exercise_study_cards.push(testCard('multi-card', [pair, secondPair], { caption: '多词卡片' }), testCard('empty-card', [pair]), testCard('caption-card', [pair], { caption: '保留讲解' }))
  db.exercise_study_cards.push({ ...testCard('foreign-card', [pair]), user_id: 'other-user' })
  await page.getByRole('button', { name: '刷新列表' }).click()
  const deletionModule = page.locator('#today-module-delete-set')
  await deletionModule.waitFor()
  const cards = deletionModule.locator('.today-attached-cards > details')
  const multi = cards.filter({ has: page.locator('summary').filter({ hasText: '多词卡片' }) })
  await multi.locator('summary').click()
  const removeGo = multi.getByRole('button', { name: '删除单词 go → went', exact: true })
  page.once('dialog', dialog => dialog.dismiss())
  await removeGo.click()
  assert.equal(db.exercise_study_cards.find(card => card.id === 'multi-card').word_pairs.length, 2)
  failDeletion = true
  page.once('dialog', dialog => dialog.accept())
  await removeGo.click()
  await page.getByRole('alert').filter({ hasText: '模拟删除失败' }).waitFor()
  assert.equal(db.exercise_study_cards.find(card => card.id === 'multi-card').word_pairs.length, 2)
  failDeletion = false
  const deletedNotice = text => page.getByRole('status').filter({ hasText: text }).waitFor()
  page.once('dialog', dialog => dialog.accept())
  await removeGo.click(); await deletedNotice('已删除单词')
  assert.deepEqual(db.exercise_study_cards.find(card => card.id === 'multi-card').word_pairs, [secondPair])
  const empty = cards.filter({ has: page.locator('summary').filter({ hasText: 'go → went' }) })
  await empty.locator('summary').click()
  page.once('dialog', dialog => { assert.match(dialog.message(), /空卡片也会删除/); return dialog.accept() })
  await empty.getByRole('button', { name: '删除单词 go → went', exact: true }).click(); await deletedNotice('已删除单词')
  assert(!db.exercise_study_cards.some(card => card.id === 'empty-card'))
  const caption = cards.filter({ has: page.locator('summary').filter({ hasText: '保留讲解' }) })
  await caption.locator('summary').click()
  page.once('dialog', dialog => dialog.accept())
  await caption.getByRole('button', { name: '删除单词 go → went', exact: true }).click(); await deletedNotice('已删除单词')
  assert.deepEqual(db.exercise_study_cards.find(card => card.id === 'caption-card').word_pairs, [])
  assert.equal(db.exercise_study_cards.find(card => card.id === 'caption-card').caption, '保留讲解')
  assert.deepEqual(db.exercise_study_cards.find(card => card.id === 'foreign-card').word_pairs, [pair])
  await page.reload(); await deletionModule.waitFor()
  let deletionPlan = await page.evaluate(async date => (await window.testSchedule.getDailyExercises(date)).plan, date)
  assert.deepEqual(deletionPlan.items.find(card => card.id === 'multi-card').wordPairs, [secondPair])
  assert(!deletionPlan.items.some(card => card.id === 'empty-card'))
  // The library exposes the same per-word action and preserves caption-only cards.
  await page.getByRole('button', { name: /题库编排/ }).click()
  await page.getByRole('button', { name: /📘.*删除功能测试集/ }).click()
  const libraryMulti = page.locator('.exercise-order-row.study-card').filter({ hasText: '多词卡片' })
  page.once('dialog', dialog => dialog.accept())
  await libraryMulti.getByRole('button', { name: '删除单词 eat → ate', exact: true }).click()
  await libraryMulti.getByRole('button', { name: '删除单词 eat → ate', exact: true }).waitFor({ state: 'detached' })
  assert.deepEqual(db.exercise_study_cards.find(card => card.id === 'multi-card').word_pairs, [])
  await page.getByRole('button', { name: '今日安排', exact: true }).click()
  await deletionModule.waitFor()
  const deleteQuestion = deletionModule.locator('.today-question').filter({ hasText: '可以删除的习题' })
  page.once('dialog', dialog => dialog.accept())
  await deleteQuestion.getByRole('button', { name: '删除习题', exact: true }).click(); await deletedNotice('已删除这道题')
  await deleteQuestion.waitFor({ state: 'detached' })
  deletionPlan = await page.evaluate(async date => (await window.testSchedule.getDailyExercises(date)).plan, date)
  assert(!deletionPlan.ids.includes('delete-q'), 'Deleted question must leave the saved daily snapshot')
  const keepQuestion = deletionModule.locator('.today-question').filter({ hasText: '保留到删除整集的习题' })
  await keepQuestion.getByRole('button', { name: '推到明天', exact: true }).click(); await waitSaved()
  assert(profile.data.exerciseDeferrals['keep-q'])
  const removeSet = page.locator('.today-module-overview-card').filter({ has: page.locator('a[href="#today-module-delete-set"]') }).getByRole('button', { name: '一键删除习题集', exact: true })
  page.once('dialog', dialog => dialog.dismiss())
  await removeSet.click()
  assert(db.exercise_sets.some(set => set.id === 'delete-set'))
  failDeletion = true
  page.once('dialog', dialog => dialog.accept())
  await removeSet.click(); await page.getByRole('alert').filter({ hasText: '模拟删除失败' }).waitFor()
  assert(db.exercise_sets.some(set => set.id === 'delete-set'))
  failDeletion = false
  // The delete can commit before schedule cleanup fails. Do not restore a
  // phantom set; retry only the already authorized deletion/synchronization.
  failSave = true
  page.once('dialog', dialog => dialog.accept())
  await removeSet.click()
  await page.getByRole('alert').filter({ hasText: '学习安排同步失败' }).waitFor()
  assert.equal(await deletionModule.count(), 0)
  assert(!db.exercise_sets.some(set => set.id === 'delete-set'))
  failSave = false
  await page.getByRole('button', { name: '重试同步', exact: true }).click(); await deletedNotice('已删除习题集')
  await deletionModule.waitFor({ state: 'detached' })
  assert(!db.exercise_sets.some(set => set.id === 'delete-set'))
  assert(!db.exercise_questions.some(question => question.set_id === 'delete-set'))
  assert(!profile.data.exerciseDeferrals['keep-q'], 'Deleted sets must not reappear as postponed work')
  await page.reload(); await page.locator('.today-module').first().waitFor()
  assert.equal(await deletionModule.count(), 0)
  assert(db.exercise_sets.some(set => set.id === 's1'), 'Unrelated sets stay intact')
  const finalPlan = await page.evaluate(async date => (await window.testSchedule.getDailyExercises(date)).plan, date)
  assert(!finalPlan.items.some(item => item.setId === 'delete-set'))
  // Both entry points stay usable while cloud deletes are held indefinitely.
  for (const id of ['fast-a', 'fast-b', 'fast-c', 'fast-d']) db.exercise_sets.push({ id, user_id: 'today-test', name: `后台删除 ${id}`, active: true, created_at: now })
  await page.getByRole('button', { name: '刷新列表', exact: true }).click()
  const overviewDelete = id => page.locator('.today-module-overview-card').filter({ has: page.locator(`a[href="#today-module-${id}"]`) }).getByRole('button', { name: '一键删除习题集', exact: true })
  await overviewDelete('fast-a').waitFor()
  let releaseDeletion
  heldSetDeletion = new Promise(resolve => { releaseDeletion = resolve })
  page.once('dialog', dialog => dialog.accept())
  await overviewDelete('fast-a').click()
  assert.equal(await page.locator('#today-module-fast-a').count(), 0)
  assert(db.exercise_sets.some(set => set.id === 'fast-a'), 'Optimistic removal must precede the cloud response')
  assert.equal(await overviewDelete('fast-b').isEnabled(), true)
  await page.getByRole('button', { name: /题库编排/ }).click()
  assert.equal(await page.getByRole('button', { name: /📘.*后台删除 fast-a/ }).count(), 0)
  page.once('dialog', dialog => dialog.accept())
  await page.getByRole('button', { name: '一键删除习题集“后台删除 fast-b”', exact: true }).click()
  assert.equal(await page.getByRole('button', { name: /📘.*后台删除 fast-b/ }).count(), 0)
  assert.match(await page.getByRole('status').filter({ hasText: '后台删除' }).innerText(), /2 个习题集/)
  heldSetDeletion = null; releaseDeletion()
  await deletedNotice('已删除习题集')
  assert(!db.exercise_sets.some(set => ['fast-a', 'fast-b'].includes(set.id)))
  // One failed set restores independently while the next deletion completes.
  heldSetDeletion = new Promise(resolve => { releaseDeletion = resolve })
  failDeleteSetId = 'fast-c'
  for (const id of ['fast-c', 'fast-d']) {
    page.once('dialog', dialog => dialog.accept())
    await page.getByRole('button', { name: `一键删除习题集“后台删除 ${id}”`, exact: true }).click()
  }
  heldSetDeletion = null; releaseDeletion()
  await page.getByRole('alert').filter({ hasText: '模拟单集删除失败' }).waitFor()
  await deletedNotice('已删除习题集')
  assert(db.exercise_sets.some(set => set.id === 'fast-c'))
  assert(!db.exercise_sets.some(set => set.id === 'fast-d'))
  assert.equal(await page.getByRole('button', { name: /📘.*后台删除 fast-c/ }).count(), 1)
  failDeleteSetId = null
  await page.getByRole('button', { name: '重试删除', exact: true }).click(); await deletedNotice('已删除习题集')
  await page.getByRole('button', { name: '今日安排', exact: true }).click()
  await mainModule.waitFor()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.locator('#today-module-s1 .today-attached-cards > details').first().evaluate(element => { element.open = true })
  await mainModule.screenshot({ path: 'docs/preview/exercise-deletion-mobile.png' })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
  await page.setViewportSize({ width: 1280, height: 960 })
  await mainModule.screenshot({ path: 'docs/preview/exercise-deletion-desktop.png' })
  assert.deepEqual(errors, [])
  console.log('Today admin UI passed: schedules, postponement, learner sequence; package validation, visible preview, all five types, text/word cards, ordering/targets, staging, today inclusion, refresh, rollback/retry, name collisions and responsive layout.')
} finally { await browser.close(); await server.close() }

