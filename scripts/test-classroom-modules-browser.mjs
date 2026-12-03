import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { createServer } from 'vite'
import { browserTestVite } from './browser-test-vite.mjs'
import { toStudyKey } from '../src/utils/date.js'
import { validateExerciseRows, parseExerciseInput } from '../src/lib/exerciseImport.js'

const require = createRequire(import.meta.url)
const { chromium } = require(process.env.STUDY_PLAYWRIGHT_PATH || 'C:/Users/15899/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright')
const server = await createServer({ ...browserTestVite('classroom-modules'), server: { host: '127.0.0.1', port: 5209, strictPort: true } })
await server.listen()
const browser = await chromium.launch({ channel: process.env.STUDY_BROWSER_CHANNEL || 'chrome', headless: true })
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, timezoneId: 'Asia/Shanghai' })
const user = 'classroom-modules-test', date = toStudyKey(), now = new Date().toISOString()
const db = {
  exercise_sets: [
    { id: 'classroom-set-a', name: '[classroom] 第一模块', user_id: user, active: true, created_at: now },
    { id: 'classroom-set-b', name: '[classroom] 第二模块', user_id: user, active: true, created_at: now },
    { id: 'daily', name: '每日题库', user_id: user, active: true, created_at: now }
  ],
  exercise_questions: [
    { id: 'a1', set_id: 'classroom-set-a', stem: 'She ___ to school.', options: ['go', 'goes'], correct_option: 1, source_order: 1 },
    { id: 'a2', set_id: 'classroom-set-a', stem: 'Choose the animal.', options: ['cat', 'car'], correct_option: 0, source_order: 2 },
    { id: 'b1', set_id: 'classroom-set-b', stem: 'Pick a color.', options: ['red', 'table'], correct_option: 0, source_order: 1 },
    { id: 'daily1', set_id: 'daily', stem: '每日题不可混入课堂', options: ['yes', 'no'], correct_option: 0, source_order: 1 }
  ].map(q => ({ ...q, user_id: user, question_type: 'choice', explanation: '练习解析', active: true, created_at: now })),
  exercise_study_cards: [], exercise_daily_records: [],
  exercise_attempts: [{ id: 'old-b', question_id: 'b1', set_id: 'classroom-set-b', learner_id: user, is_correct: false, selected_option: 1, attempt_date: date, answered_at: now }]
}
await context.addInitScript(user => {
  window.__vite_plugin_react_preamble_installed__ = true
  window.$RefreshReg$ = () => {}
  window.$RefreshSig$ = () => type => type
  localStorage.setItem('study-helper-session', user)
  localStorage.setItem(`study-growth-session:${user}`, JSON.stringify({ token: 'test-only', expires_at: '2099-01-01' }))
}, user)
await context.route('https://**/*', async route => {
  const request = route.request(), url = new URL(request.url()), table = url.pathname.split('/').at(-1)
  if (!url.pathname.startsWith('/v1/rdb/rest/')) return route.abort()
  if (!db[table]) return route.fulfill({ json: null })
  const matches = row => [...url.searchParams].every(([key, value]) => {
    if (['select', 'order', 'limit', 'offset', 'on_conflict'].includes(key)) return true
    if (value.startsWith('eq.')) return String(row[key]) === value.slice(3)
    if (value.startsWith('in.')) return value.slice(4, -1).split(',').includes(String(row[key]))
    if (value.startsWith('gte.')) return String(row[key]) >= value.slice(4)
    if (value.startsWith('lte.')) return String(row[key]) <= value.slice(4)
    return true
  })
  if (request.method() === 'POST') {
    const data = request.postDataJSON(), rows = Array.isArray(data) ? data : [data]
    for (const row of rows) if (!db[table].some(old => old.id === row.id)) db[table].push(row)
    return route.fulfill({ status: 201, json: rows })
  }
  let rows = db[table].filter(matches)
  const offset = Number(url.searchParams.get('offset') || 0), limit = Number(url.searchParams.get('limit') || 10000)
  rows = rows.slice(offset, offset + limit)
  return route.fulfill({ json: request.headers().accept?.includes('vnd.pgrst.object') ? rows[0] || null : rows })
})
const base = 'http://127.0.0.1:5209'
await context.route(`${base}/classroom-test`, route => route.fulfill({ contentType: 'text/html', body: `<!doctype html><html lang="zh"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module">
import React from '/.tmp/vite-classroom-modules/deps/react.js';import ReactDOM from '/.tmp/vite-classroom-modules/deps/react-dom_client.js';
import Classroom from '/src/components/ClassroomExercises.jsx';import '/src/index.css';import '/src/kids-colorful.css';import '/src/learning-layout.css';import '/src/learning-theme.css';import '/src/classroom.css';
await (await import('/src/lib/browserStorage.js')).browserStorage.ready();
const root=ReactDOM.createRoot(document.getElementById('root'));
root.render(React.createElement(Classroom,{dateKey:${JSON.stringify(date)},onClose:()=>{},onImport:()=>{}}));
</script></body></html>` }))
const page = await context.newPage(), errors = []
page.setDefaultTimeout(30000)
page.on('pageerror', error => errors.push(error.message))
const card = name => page.locator('.classroom-set-card').filter({ has: page.getByRole('heading', { name, exact: true }) })
try {
  await page.goto(`${base}/classroom-test`, { waitUntil: 'domcontentloaded', timeout: 60000 })
  await page.getByRole('heading', { name: '已导入的模块', exact: true }).waitFor()
  await card('第一模块').getByText('0/2', { exact: true }).waitFor()
  console.log('Classroom modules: overview loaded')
  assert.equal(await page.locator('.classroom-set-card').count(), 2)
  assert.equal(await page.getByText('每日题不可混入课堂', { exact: true }).count(), 0)
  assert(await page.getByRole('button', { name: '导出所选模块错题 JSON' }).isDisabled())
  await card('第一模块').getByRole('button', { name: '开始课堂练习 →' }).click()
  await page.getByRole('heading', { name: 'She ___ to school.', exact: true }).waitFor()
  await page.locator('.exercise-options button').getByText('go', { exact: true }).click()
  await page.locator('.exercise-feedback.no').waitFor()
  await page.getByRole('button', { name: '继续', exact: true }).click()
  await page.getByRole('heading', { name: 'Choose the animal.', exact: true }).waitFor()
  // Leaving and returning continues with the second question, retaining the error.
  await page.getByRole('button', { name: '返回题集', exact: true }).click()
  await card('第一模块').getByText('0%', { exact: true }).waitFor()
  await card('第一模块').getByRole('button', { name: '开始课堂练习 →' }).click()
  await page.getByRole('heading', { name: 'Choose the animal.', exact: true }).waitFor()
  await page.locator('.exercise-options button').getByText('cat', { exact: true }).click()
  await page.locator('.exercise-feedback.ok').waitFor()
  for (let retry = 0; retry < 16; retry++) {
    await page.waitForFunction(() => document.querySelector('.exercise-summary-card') || (document.querySelector('.exercise-options') && !document.querySelector('.exercise-feedback')))
    if (await page.getByRole('heading', { name: '课堂练习完成', exact: true }).count()) break
    await page.locator('.exercise-options button').getByText('goes', { exact: true }).click()
    await page.locator('.exercise-feedback.ok').waitFor()
  }
  await page.getByRole('heading', { name: '课堂练习完成', exact: true }).waitFor()
  await page.getByRole('button', { name: '返回课堂题集', exact: true }).click()
  console.log('Classroom modules: practice and resume completed')
  await card('第一模块').getByText('50%', { exact: true }).waitFor()
  await card('第一模块').getByText('2/2', { exact: true }).waitFor()
  await card('第一模块').getByText('查看错题（1）', { exact: true }).click()
  await card('第一模块').getByText('正确答案：goes', { exact: true }).waitFor()
  await card('第一模块').getByText('A. go', { exact: true }).waitFor()
  await card('第一模块').getByRole('checkbox').check()
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: '导出所选模块错题 JSON' }).click()
  const downloaded = await downloadPromise
  const exported = JSON.parse(readFileSync(await downloaded.path(), 'utf8'))
  assert.equal(exported.questions.length, 1)
  assert.deepEqual(exported.questions[0].options, ['go', 'goes'])
  assert.equal(exported.questions[0].answer, 'B')
  assert.equal(exported.modules[0].accuracy, 50)
  assert(validateExerciseRows(parseExerciseInput(JSON.stringify(exported))).every(q => q.valid))
  await page.getByRole('checkbox', { name: '全选模块', exact: true }).check()
  const allDownload = page.waitForEvent('download')
  await page.getByRole('button', { name: '导出所选模块错题 JSON' }).click()
  const all = JSON.parse(readFileSync(await (await allDownload).path(), 'utf8'))
  assert.equal(all.modules.length, 2)
  assert.equal(all.questions.length, 2)
  console.log('Classroom modules: selective and multi-module downloads verified')
  await page.reload({ waitUntil: 'domcontentloaded' })
  await card('第一模块').getByText('50%', { exact: true }).waitFor()
  await card('第一模块').getByRole('button', { name: '开始课堂练习 →' }).click()
  await page.getByRole('heading', { name: '这个模块今天已完成', exact: true }).waitFor()
  await page.getByRole('button', { name: '再练一遍', exact: true }).click()
  await page.getByRole('heading', { name: 'She ___ to school.', exact: true }).waitFor()
  await page.getByRole('button', { name: '返回题集', exact: true }).click()
  await card('第一模块').getByText('50%', { exact: true }).waitFor()
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 1000 })
    await page.screenshot({ path: `docs/preview/classroom-modules-${width}.png`, fullPage: true })
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
  }
  assert.deepEqual(errors, [])
  assert(db.exercise_attempts.every(a => a.set_id.startsWith('classroom-set-')))
  console.log('PASS classroom modules browser: daily-style dashboard, isolated modules, wrong answer and resume, correction/first-answer accuracy, detail/options, selective/multi-module JSON downloads, valid reimport, refresh persistence, completed state/repeat, desktop/390/320 layout, no page errors.')
} catch (error) {
  console.error('Classroom module page:', (await page.locator('body').innerText()).slice(-5000), errors)
  throw error
} finally { await browser.close(); await server.close() }
