import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdirSync } from 'node:fs'
import { createServer } from 'vite'
import { applyGrowthChangesModel } from './word-batch-test-model.mjs'

// All remote requests are intercepted. These fixtures never reach CloudBase.
const require = createRequire(import.meta.url)
const { chromium } = require(process.env.STUDY_PLAYWRIGHT_PATH || 'C:/Users/15899/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright')
const port = Number(process.env.STUDY_SAMEDAY_TEST_PORT || 5209)
const server = await createServer({ server: { host: '127.0.0.1', port, strictPort: true } })
await server.listen()
const base = `http://127.0.0.1:${port}`
const date = '2026-10-28', previous = '2026-10-27', next = '2026-10-29'
const user = 'sameday-isolated-test'
let clock = `${date}T00:01:00+08:00`
const old = Array.from({ length: 9 }, (_, i) => ({
  id: `old-${i}`, user_id: user, set_id: 'old-set', active: true, source_order: i + 1,
  stem: `原有题目 ${i}`, question_type: 'choice', options: ['原正确', '原错误'], correct_option: 0,
  created_at: '2020-01-01T12:00:00+08:00'
}))
const db = {
  exercise_sets: [{ id: 'old-set', user_id: user, name: '已有模块', active: true, created_at: old[0].created_at }],
  exercise_questions: structuredClone(old), exercise_study_cards: [], exercise_attempts: [],
  exercise_daily_records: [], exercise_daily_reviews: []
}
let profile = null
const browser = await chromium.launch({ channel: process.env.STUDY_BROWSER_CHANNEL || 'msedge', headless: true })
const context = await browser.newContext({ viewport: { width: 1100, height: 900 }, timezoneId: 'Asia/Shanghai' })
await context.addInitScript(({ user }) => {
  window.__vite_plugin_react_preamble_installed__ = true
  window.$RefreshReg$ = () => {}
  window.$RefreshSig$ = () => type => type
  localStorage.setItem('study-helper-session', user)
  localStorage.setItem(`study-growth-session:${user}`, JSON.stringify({ token: 'test-only', expires_at: '2099-01-01' }))
}, { user })
await context.route('https://**/*', async route => {
  const request = route.request(), url = new URL(request.url())
  if (!url.pathname.startsWith('/v1/rdb/rest/')) return route.abort()
  const table = url.pathname.split('/').at(-1)
  if (table === 'get_study_growth' || table === 'get_study_growth_since') return route.fulfill({ json: profile })
  if (table === 'save_study_growth_secure' || table === 'save_study_growth_changes') {
    const body = request.postDataJSON()
    if ((profile?.revision || 0) !== body.p_revision) return route.fulfill({ json: false })
    profile = { revision: body.p_revision + 1, data: body.p_changes ? applyGrowthChangesModel(profile?.data || {}, body.p_changes) : body.p_data }
    return route.fulfill({ json: true })
  }
  assert(db[table], `Unexpected remote table: ${table}`)
  const matches = row => [...url.searchParams].every(([key, value]) => {
    if (['select', 'order', 'limit', 'offset', 'on_conflict'].includes(key)) return true
    if (value.startsWith('eq.')) return String(row[key]) === value.slice(3)
    if (value.startsWith('in.')) return value.slice(4, -1).split(',').includes(String(row[key]))
    if (value.startsWith('gte.')) return String(row[key]) >= value.slice(4)
    if (value.startsWith('lte.')) return String(row[key]) <= value.slice(4)
    return true
  })
  if (request.method() === 'POST') {
    const body = request.postDataJSON(), rows = Array.isArray(body) ? body : [body]
    for (const row of rows) {
      const existing = db[table].find(item => item.id === row.id)
      if (!existing) db[table].push({ ...row, created_at: row.created_at || new Date(clock).toISOString() })
    }
    return route.fulfill({ status: 201, json: rows })
  }
  if (request.method() === 'PATCH') {
    db[table].filter(matches).forEach(row => Object.assign(row, request.postDataJSON()))
    return route.fulfill({ json: [] })
  }
  assert.equal(request.method(), 'GET')
  let rows = db[table].filter(matches)
  const orders = (url.searchParams.get('order') || '').split(',').filter(Boolean)
  rows.sort((a, b) => {
    for (const order of orders) {
      const [key, direction] = order.split('.')
      const comparison = typeof a[key] === 'number' ? a[key] - b[key] : String(a[key] || '').localeCompare(String(b[key] || ''))
      if (comparison) return direction === 'desc' ? -comparison : comparison
    }
    return 0
  })
  const offset = Number(url.searchParams.get('offset') || 0)
  rows = rows.slice(offset, offset + Number(url.searchParams.get('limit') || rows.length))
  return route.fulfill({ json: request.headers().accept?.includes('vnd.pgrst.object') ? rows[0] || null : rows })
})
await context.route(`${base}/sameday-test`, route => route.fulfill({ contentType: 'text/html', body: `<!doctype html><html><body><div id="root"></div><script type="module">
import React from '/node_modules/.vite/deps/react.js'; import ReactDOM from '/node_modules/.vite/deps/react-dom_client.js';
import Quiz from '/src/components/ExerciseCenter.jsx'; import '/src/index.css';
import * as exercises from '/src/store/exercises.js'; import * as daily from '/src/store/dailyLearning.js';
import { updateGrowth } from '/src/store/growth.js'; import { browserStorage } from '/src/lib/browserStorage.js';
import { parseExerciseInput, EXERCISE_TYPE_EXAMPLES } from '/src/lib/exerciseImport.js';
await browserStorage.ready();
window.test={...exercises,...daily,updateGrowth,parseExerciseInput,EXERCISE_TYPE_EXAMPLES};
const root=ReactDOM.createRoot(document.getElementById('root'));
window.showQuiz=date=>root.render(React.createElement(Quiz,{dateKey:date,onClose:()=>{}}));
</script></body></html>` }))
const page = await context.newPage()
page.setDefaultTimeout(15000)
const errors = []
page.on('pageerror', error => errors.push(error.message))
await page.clock.install({ time: new Date(clock) })
const setTime = async value => { clock = value; await page.clock.setFixedTime(new Date(clock)) }
try {
  await page.goto(`${base}/sameday-test`)
  await page.waitForFunction(() => !!window.test)
  // Save today's pre-existing five-question round before a midnight import.
  await page.evaluate(async ({ date, previous }) => {
    await window.test.updateGrowth(state => {
      state.days[date] = { exercisePlan: { ids: ['old-2', 'old-0', 'old-1', 'old-3', 'old-4'], items: [] }, rewards: { exercises: { earnedAt: 'keep-reward' } } }
      state.days[previous] = { exercisePlan: { ids: [], items: [], selectionFrozen: true } }
    })
  }, { date, previous })
  const ordinary = await page.evaluate(async () => {
    const examples = window.test.EXERCISE_TYPE_EXAMPLES
    const rows = window.test.parseExerciseInput([examples.choice, ...Object.entries(examples).filter(([type]) => type !== 'choice').map(([, text]) => text)].join('\n\n'))
    return window.test.importExercises('old-set', rows)
  })
  assert.equal(ordinary.imported, 6, 'All six existing authoring types use the same unchanged import entry')
  const copy = await page.evaluate(async () => {
    const rows = await window.test.getSetQuestions('old-set')
    const setId = await window.test.createExerciseSet('已有题库复制')
    return window.test.importExercises(setId, [rows.find(row => row.id === 'old-8')])
  })
  const pack = await page.evaluate(async () => window.test.importDailyExercisePackage({
    version: 1, kind: 'daily-exercise-package', title: '凌晨整包', items: [
      { type: 'study_card', caption: '先看知识卡' },
      { type: 'fill', stem: '凌晨整包题 ___', answer: 'yes' }
    ]
  }))
  const midnightIds = [...ordinary.questionIds, ...copy.questionIds, ...db.exercise_questions.filter(row => row.set_id === pack.setId).map(row => row.id)]
  const beforeRollover = await page.evaluate(previous => window.test.getDailyExercises(previous), previous)
  assert(midnightIds.every(id => beforeRollover.plan.ids.includes(id)), 'Midnight imports are immediately playable in the active study day')
  await setTime(`${date}T03:59:59+08:00`)
  const boundary = await page.evaluate(() => window.test.importExercises('old-set', [{ questionType: 'choice', stem: '03:59 导入', options: ['yes', 'no'], correctIndex: 0 }]))
  await setTime(`${date}T04:00:00+08:00`)
  let today = await page.evaluate(date => window.test.getDailyExercises(date), date)
  assert.deepEqual(today.plan.ids.slice(0, 5), ['old-2', 'old-0', 'old-1', 'old-3', 'old-4'], 'Manual ordering of the old round survives')
  const allMidnightIds = [...midnightIds, ...boundary.questionIds]
  assert(allMidnightIds.every(id => today.plan.ids.includes(id)), 'All midnight imports survive 04:00 beyond the five-question target')
  assert(!today.plan.ids.includes('old-8'), 'Old backlog must not be silently added')
  assert(today.plan.items.some(item => item.itemType === 'study_card' && item.setId === pack.setId), 'Package study cards follow their questions')
  assert.equal(profile.data.days[date].rewards.exercises.earnedAt, 'keep-reward')
  const atFour = await page.evaluate(() => window.test.importExercises('old-set', [{ questionType: 'fill', stem: '04:00 导入 ___', textAnswer: 'yes' }]))
  assert((await page.evaluate(date => window.test.getDailyExercises(date), date)).plan.ids.includes(atFour.questionIds[0]),
    'An import at the exact study-day boundary is immediately appended')
  // Complete the unchanged old round, then answer the first newly imported
  // choice through the real React practice UI and the normal save/grading path.
  await page.evaluate(async date => {
    const daily = await window.test.getDailyExercises(date)
    for (const id of daily.plan.ids.filter(id => id.startsWith('old-'))) {
      await window.test.answerExercise(daily.plan.items.find(item => item.id === id), 0, date)
    }
    window.showQuiz(date)
  }, date)
  await page.getByRole('button', { name: /开始今日练习/ }).click()
  await page.locator('.practice-choices button').first().waitFor()
  const firstImported = db.exercise_questions.find(row => row.id === ordinary.questionIds[0])
  await page.getByRole('heading', { name: firstImported.stem, exact: true }).waitFor()
  await page.locator('.practice-choices button').filter({ hasText: firstImported.options[firstImported.correct_option] }).click()
  await page.getByRole('status').filter({ hasText: '正确！' }).waitFor()
  const saved = db.exercise_attempts.filter(row => row.question_id === firstImported.id)
  assert.equal(saved.length, 1)
  assert.equal(saved[0].is_correct, true)
  assert.equal(saved[0].attempt_date, date)
  today = await page.evaluate(date => window.test.getDailyExercises(date), date)
  assert.equal(today.progress.completed, 6, 'Old progress plus the imported first-correct answer stay passed')
  mkdirSync('.tmp/exercise-sameday', { recursive: true })
  await page.screenshot({ path: '.tmp/exercise-sameday/answered.png', fullPage: true })
  await setTime(`${date}T23:59:59+08:00`)
  const late = await page.evaluate(() => window.test.importExercises('old-set', [{ questionType: 'fill', stem: '23:59 导入 ___', textAnswer: 'yes' }]))
  today = await page.evaluate(date => window.test.getDailyExercises(date), date)
  assert(today.plan.ids.includes(late.questionIds[0]), 'Late imports refresh a started plan')
  const history = structuredClone(profile.data.days[date])
  await setTime(`${next}T04:00:00+08:00`)
  const tomorrow = await page.evaluate(next => window.test.getDailyExercises(next), next)
  assert(!tomorrow.plan.ids.includes(firstImported.id), 'A passed import does not become tomorrow’s fresh question')
  assert.equal(tomorrow.plan.ids.length, 5, 'Yesterday’s imports use tomorrow’s ordinary five-question selection')
  await page.evaluate(date => window.test.getDailyExercises(date), date)
  assert.deepEqual(profile.data.days[date], history, 'Tomorrow and historical reads preserve the old day and its progress')
  assert.deepEqual(errors, [])
  console.log('PASS same-day exercises: six types, midnight/03:59/04:00/23:59, copy/package imports, >5 questions, cards, real UI grading, old progress and next-day isolation; remote requests fully intercepted.')
} finally {
  await browser.close()
  await server.close()
}
