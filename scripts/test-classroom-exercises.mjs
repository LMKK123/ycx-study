import { typeExerciseAnswer } from './exercise-keyboard-test-helper.mjs'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { createServer } from 'vite'
import { browserTestVite } from './browser-test-vite.mjs'
import { applyGrowthChangesModel } from './word-batch-test-model.mjs'
import { readFileSync } from 'node:fs'
import { toStudyKey } from '../src/utils/date.js'
import { matchesExerciseScope } from '../src/lib/exerciseScope.js'
import { EXERCISE_IMPORT_EXAMPLE } from '../src/lib/exerciseImport.js'
import { parseExerciseInput, validateExerciseRows } from '../src/lib/exerciseImport.js'

const packageBuffer = readFileSync('docs/validation/classroom-json-import.example.json')
const sample = JSON.parse(packageBuffer)

assert(matchesExerciseScope({ id: 'old-set' }))
assert(!matchesExerciseScope({ id: 'classroom-set-123' }))
assert(matchesExerciseScope({ id: 'classroom-set-123' }, 'classroom'))
assert(!matchesExerciseScope({ id: 'old-set' }, 'classroom'))

const require = createRequire(import.meta.url)
const { chromium } = require(process.env.STUDY_PLAYWRIGHT_PATH || 'C:/Users/15899/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright')
const server = await createServer({ ...browserTestVite('classroom'), server: { host: '127.0.0.1', port: 5191, strictPort: true } })
await server.listen()
const base = 'http://127.0.0.1:5191'
const date = toStudyKey(), now = new Date().toISOString()
const db = {
  exercise_sets: [{ id: 'daily-set', user_id: 'classroom-test', name: '原来的每日题库', active: true, created_at: now }],
  exercise_questions: [{ id: 'daily-q', set_id: 'daily-set', user_id: 'classroom-test', stem: '每日题不应混入课堂', question_type: 'choice', options: ['对', '错'], correct_option: 0, active: true, source_order: 1, created_at: now }],
  exercise_study_cards: [], exercise_attempts: [], exercise_daily_records: []
}
let profile = null
let failPackageCards = false
console.log('Classroom test: dev server ready')
const browser = await chromium.launch({ channel: process.env.STUDY_BROWSER_CHANNEL || 'msedge', headless: true, timeout: 20000 })
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, timezoneId: 'Asia/Shanghai' })
await context.addInitScript(() => {
  window.__vite_plugin_react_preamble_installed__ = true
  window.$RefreshReg$ = () => {}
  window.$RefreshSig$ = () => type => type
  localStorage.setItem('study-helper-session', 'classroom-test')
  localStorage.setItem('study-growth-session:classroom-test', JSON.stringify({ token: 'test-only', expires_at: '2099-01-01' }))
})
await context.route('https://**/*', async route => {
  const request = route.request(), url = new URL(request.url())
  if (!url.pathname.startsWith('/v1/rdb/rest/')) return route.abort()
  const table = url.pathname.split('/').at(-1)
  if (table === 'verify_login') return route.fulfill({ json: true })
  if (table === 'get_study_growth' || table === 'get_study_growth_since') return route.fulfill({ json: profile })
  if (table === 'save_study_growth_changes') {
    const body = request.postDataJSON()
    if ((profile?.revision || 0) !== body.p_revision) return route.fulfill({ json: false })
    profile = { revision: body.p_revision + 1, data: applyGrowthChangesModel(profile?.data || {}, body.p_changes) }
    return route.fulfill({ json: true })
  }
  if (table === 'save_study_growth_secure') {
    const body = request.postDataJSON()
    if ((profile?.revision || 0) !== body.p_revision) return route.fulfill({ json: false })
    profile = { revision: body.p_revision + 1, data: body.p_data }
    return route.fulfill({ json: true })
  }
  if (table === 'get_daily_word_candidates') return route.fulfill({ json: { words: [], newQueue: [], reviewQueue: [], logs: [], reviewTotal: 0 } })
  if (table === 'get_study_room') return route.fulfill({ json: { members: [], messages: [] } })
  if (!db[table]) return route.fulfill({ json: [] })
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
    if (table === 'exercise_study_cards' && failPackageCards) return route.fulfill({ status: 400, json: { message: '模拟课堂预学卡保存失败' } })
    for (const row of rows) if (!db[table].some(existing => existing.id === row.id)) db[table].push({ ...row, created_at: row.created_at || now })
    return route.fulfill({ status: 201, json: rows })
  }
  if (request.method() === 'PATCH') { db[table].filter(matches).forEach(row => Object.assign(row, request.postDataJSON())); return route.fulfill({ json: [] }) }
  if (request.method() === 'DELETE') { db[table] = db[table].filter(row => !matches(row)); return route.fulfill({ json: [] }) }
  const rows = db[table].filter(matches).sort((a, b) => a.source_order - b.source_order)
  return route.fulfill({ json: request.headers().accept?.includes('vnd.pgrst.object') ? rows[0] || null : rows })
})
// Mount the real application directly, as the framework harness does. Startup
// network recovery is covered separately; this test exercises classroom flows.
await context.route(`${base}/`, route => route.fulfill({ contentType: 'text/html', body: `<!doctype html><html lang="zh"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module">
import React from '/.tmp/vite-classroom/deps/react.js';
import ReactDOM from '/.tmp/vite-classroom/deps/react-dom_client.js';
import App from '/src/App.jsx';
await (await import('/src/lib/browserStorage.js')).browserStorage.ready();
ReactDOM.createRoot(document.getElementById('root')).render(React.createElement(App));
</script></body></html>` }))
const page = await context.newPage()
page.setDefaultTimeout(15000)
const errors = []
page.on('pageerror', error => errors.push(error.message))
page.on('dialog', dialog => dialog.accept())
try {
  await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 60000 })
  console.log('Classroom test: app opened')
  await page.locator('.classroom-home').scrollIntoViewIfNeeded()
  await page.getByRole('heading', { name: '上课练习题', exact: true }).waitFor()
  assert.equal(await page.locator('.daily-main > :last-child').getAttribute('class'), 'classroom-home')
  await page.getByRole('button', { name: '导入 / 管理习题', exact: true }).click()
  await page.getByRole('heading', { name: '验证管理身份' }).waitFor()
  await page.getByLabel('管理密码', { exact: true }).fill('test-password')
  await page.getByRole('button', { name: '进入管理台 →' }).click()
  await page.getByRole('heading', { name: '上课练习题', exact: true }).waitFor()
  assert.equal(await page.getByText('原来的每日题库', { exact: true }).count(), 0)
  await page.getByPlaceholder('例如：一般现在时 / 日常短语', { exact: true }).fill('课堂英语第一课')
  await page.getByRole('button', { name: '＋ 新建', exact: true }).click()
  await page.locator('.exercise-set-picker').getByRole('button', { name: '📘 课堂英语第一课', exact: true }).waitFor()
  console.log('Classroom test: classroom set created')
  const set = db.exercise_sets.find(row => row.id.startsWith('classroom-set-'))
  assert(set.id.startsWith('classroom-set-'))
  // Upload the existing question-only JSON format through the real file input.
  const ordinary = { version: 1, questions: validateExerciseRows(parseExerciseInput(EXERCISE_IMPORT_EXAMPLE)).map(q => ({ type: q.questionType, stem: q.stem, options: q.options, answer: q.questionType === 'choice' ? String.fromCharCode(65 + q.correctIndex) : q.textAnswer, explanation: q.explanation })) }
  await page.getByLabel('导入题目文件', { exact: true }).setInputFiles({ name: 'questions.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(ordinary)) })
  await page.getByRole('button', { name: '插入 3 道题目', exact: true }).click()
  await page.waitForFunction(() => document.querySelector('.exercise-paste')?.value === '')
  await page.getByText('She ___ to school every day.', { exact: true }).waitFor()
  assert.equal(db.exercise_questions.filter(row => row.set_id === set.id).length, 3)
  await page.getByRole('button', { name: /03.*习题管理/ }).click()
  await page.getByRole('button', { name: /题库编排/ }).click()
  await page.locator('.exercise-set-picker').getByRole('button', { name: '📘 原来的每日题库', exact: true }).waitFor()
  assert.equal(await page.getByText('课堂英语第一课', { exact: true }).count(), 0)
  await page.getByRole('button', { name: '关闭家长管理台' }).click()
  await page.getByRole('button', { name: /进入上课练习/ }).click()
  await page.locator('.classroom-set-card').filter({ hasText: '课堂英语第一课' }).getByRole('button', { name: '开始课堂练习 →' }).click()
  await page.getByRole('heading', { name: 'She ___ to school every day.', exact: true }).waitFor()
  assert.equal(await page.getByText('每日题不应混入课堂', { exact: true }).count(), 0)
  await page.locator('.exercise-options button').filter({ hasText: 'goes' }).click()
  await page.getByRole('heading', { name: '下列哪个数是质数？', exact: true }).waitFor()
  await page.locator('.exercise-options button').filter({ hasText: '17' }).click()
  await page.getByLabel('请填写答案', { exact: true }).waitFor()
  await typeExerciseAnswer(page, 'became')
  await page.getByRole('button', { name: '检查答案', exact: true }).click()
  await page.getByRole('heading', { name: '课堂练习完成', exact: true }).waitFor()
  assert.equal(db.exercise_attempts.length, 3)
  assert(db.exercise_attempts.every(row => row.set_id === set.id && row.is_correct))
  assert.equal(db.exercise_daily_records.length, 3)
  assert(!JSON.stringify(profile?.data.days[date]?.exercisePlan || {}).includes(set.id), 'Classroom answers must not enter daily plans')
  await page.getByRole('button', { name: '返回课堂题集', exact: true }).click()
  await page.getByRole('button', { name: '导入习题', exact: true }).click()
  await page.getByLabel('管理密码', { exact: true }).fill('test-password')
  await page.getByRole('button', { name: '进入管理台 →' }).click()
  const upload = page.getByLabel('选择 AI 课堂练习包', { exact: true })
  await upload.setInputFiles({ name: 'broken.json', mimeType: 'application/json', buffer: Buffer.from('{invalid') })
  await page.getByText(/JSON 格式错误/).waitFor()
  const invalid = { ...sample, items: [{ type: 'unsupported', options: {} }] }
  await upload.setInputFiles({ name: 'invalid.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(invalid)) })
  await page.getByText(/第 1 项：.*不支持的题型.*缺少题目.*options 必须是数组/).waitFor()
  assert(await page.getByRole('button', { name: '导入到课堂练习（1 题）', exact: true }).isDisabled())
  assert.equal(db.exercise_sets.length, 2, 'Invalid packages must not save any data')
  await upload.setInputFiles({ name: 'classroom.json', mimeType: 'application/json', buffer: packageBuffer })
  await page.getByText('检查预学卡、题目与答案', { exact: true }).click()
  await page.getByText('答案：We like English.', { exact: true }).waitFor()
  const counts = Object.fromEntries(Object.entries(db).map(([table, rows]) => [table, rows.length]))
  failPackageCards = true
  await page.getByRole('button', { name: '导入到课堂练习（3 题）', exact: true }).click()
  await page.getByRole('alert').filter({ hasText: '模拟课堂预学卡保存失败' }).waitFor()
  for (const [table, count] of Object.entries(counts)) assert.equal(db[table].length, count, `${table}: rollback preserves existing data`)
  failPackageCards = false
  await page.getByRole('button', { name: '导入到课堂练习（3 题）', exact: true }).click()
  await page.waitForFunction(() => document.querySelector('.today-ai-import-preview') === null)
  const packageSet = db.exercise_sets.find(row => row.name.endsWith(sample.title))
  assert(packageSet.id.startsWith('classroom-set-') && packageSet.active)
  assert.equal(db.exercise_questions.filter(q => q.set_id === packageSet.id).length, 3)
  assert.equal(db.exercise_study_cards.find(c => c.set_id === packageSet.id).target_question_id, db.exercise_questions.find(q => q.set_id === packageSet.id).id)
  await upload.setInputFiles({ name: 'classroom.json', mimeType: 'application/json', buffer: packageBuffer })
  await page.getByRole('button', { name: '导入到课堂练习（3 题）', exact: true }).click()
  await page.waitForFunction(() => document.querySelector('.today-ai-import-preview') === null)
  assert(db.exercise_sets.some(s => s.name.endsWith(`${sample.title}（2）`)), 'Duplicate names must create a new module')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.locator('.today-ai-import').screenshot({ path: 'docs/preview/classroom-json-import-mobile.png' })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.locator('.today-ai-import').screenshot({ path: 'docs/preview/classroom-json-import-desktop.png' })
  await page.getByRole('button', { name: '关闭家长管理台' }).click()
  await page.getByRole('button', { name: /进入上课练习/ }).click()
  await page.locator('.classroom-set-card').filter({ hasText: 'LESSON 02' }).getByRole('button', { name: '开始课堂练习 →' }).click()
  await page.getByRole('region', { name: '预学卡', exact: true }).waitFor()
  await page.getByRole('heading', { name: 'Tom ___ English every day.', exact: true }).waitFor()
  await page.locator('.exercise-options button').getByText('study', { exact: true }).click()
  await page.locator('.exercise-feedback.no').waitFor()
  await page.getByRole('button', { name: '继续', exact: true }).click()
  await page.getByRole('heading', { name: '拼出：我们喜欢英语。', exact: true }).waitFor()
  for (const token of ['We', 'like', 'English.']) await page.locator('.practice-word-bank button').getByText(token, { exact: true }).click()
  await page.getByRole('button', { name: '检查答案', exact: true }).click()
  await page.locator('.exercise-feedback.ok').waitFor()
  await page.getByRole('button', { name: '继续', exact: true }).click()
  await page.getByRole('heading', { name: 'Yesterday we ___ to class. (go)', exact: true }).waitFor()
  await typeExerciseAnswer(page, 'went')
  await page.getByRole('button', { name: '检查答案', exact: true }).click()
  // Wrong choice returns for reinforcement after this module's new questions.
  await page.getByRole('heading', { name: 'Tom ___ English every day.', exact: true }).waitFor()
  await page.locator('.exercise-options button').getByText('studies', { exact: true }).click()
  // Keep the existing BKT reinforcement requirement after a wrong first attempt.
  for (let retry = 0; retry < 12; retry++) {
    await page.waitForFunction(() => document.querySelector('.practice-content')?.textContent.includes('点击一个选项作答') || document.body.textContent.includes('课堂练习完成'))
    if (await page.getByRole('heading', { name: '课堂练习完成', exact: true }).count()) break
    await page.locator('.exercise-options button').getByText('studies', { exact: true }).click()
  }
  await page.getByRole('heading', { name: '课堂练习完成', exact: true }).waitFor()
  const attempts = db.exercise_attempts.filter(a => a.set_id === packageSet.id)
  assert(attempts.length >= 4)
  assert.equal(attempts.filter(a => !a.is_correct).length, 1)
  assert(attempts.some(a => a.text_answer === 'We like English.'))
  const records = db.exercise_daily_records.filter(a => a.set_id === packageSet.id)
  assert.equal(records.length, attempts.length)
  assert.equal(new Set(records.map(a => a.question_id)).size, 3)
  assert(!JSON.stringify(profile?.data.days[date]?.exercisePlan || {}).includes(packageSet.id))
  await page.reload()
  await page.getByRole('button', { name: /进入上课练习/ }).click()
  const moduleCard = page.locator('.classroom-set-card').filter({ hasText: 'LESSON 02' })
  await moduleCard.getByRole('heading', { name: sample.title, exact: true }).waitFor()
  await moduleCard.getByText('67%', { exact: true }).waitFor()
  await moduleCard.getByText('3/3', { exact: true }).waitFor()
  assert.equal(await page.getByText('每日题不应混入课堂', { exact: true }).count(), 0)
  await moduleCard.getByText('查看错题（1）', { exact: true }).click()
  await moduleCard.getByText('最近一次已答对', { exact: false }).waitFor()
  const exportButton = page.getByRole('button', { name: '导出所选模块错题 JSON', exact: true })
  assert(await exportButton.isDisabled())
  await moduleCard.getByRole('checkbox', { name: `选择导出 ${sample.title}`, exact: true }).check()
  const downloadPromise = page.waitForEvent('download')
  await exportButton.click()
  const download = await downloadPromise
  const exported = JSON.parse(readFileSync(await download.path(), 'utf8'))
  assert.equal(exported.modules.length, 1)
  assert.equal(exported.modules[0].accuracy, 67)
  assert.equal(exported.questions.length, 1)
  assert.equal(exported.questions[0].stem, 'Tom ___ English every day.')
  assert.deepEqual(exported.questions[0].options, sample.items.find(item => item.type === 'choice').options)
  assert.equal(exported.questions[0].answer, sample.items.find(item => item.type === 'choice').answer)
  assert(validateExerciseRows(parseExerciseInput(JSON.stringify(exported))).every(row => row.valid))
  await page.getByRole('checkbox', { name: '全选模块', exact: true }).check()
  assert.equal(await page.locator('.classroom-module-top input:checked').count(), 3)
  await page.getByRole('checkbox', { name: '全选模块', exact: true }).uncheck()
  // Re-entering the normal module entry resumes rather than redoing passed questions.
  await moduleCard.getByRole('button', { name: '开始课堂练习 →' }).click()
  await page.getByRole('heading', { name: '这个模块今天已完成', exact: true }).waitFor()
  await page.getByRole('button', { name: '返回课堂题集', exact: true }).click()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.screenshot({ path: 'docs/preview/classroom-mobile.png', fullPage: true })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
  await page.getByRole('button', { name: '‹ 返回首页', exact: true }).click()
  await page.locator('.classroom-home').scrollIntoViewIfNeeded()
  await page.screenshot({ path: 'docs/preview/classroom-home-mobile.png', fullPage: true })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.screenshot({ path: 'docs/preview/classroom-home-desktop.png', fullPage: true })
  assert.deepEqual(errors, [])
  console.log('PASS classroom: question JSON upload, shared package JSON upload/preview, per-item validation, failure rollback/retry, duplicate names, prelearn card, choice/order/fill grading and wrong-answer retry, persisted records, reload, daily-library/plan isolation, desktop/mobile layout and no page errors.')
} catch (error) {
  console.error('Page at failure:', (await page.locator('body').innerText()).slice(-2400))
  await page.screenshot({ path: 'docs/preview/classroom-test-failure.png', fullPage: true })
  throw error
} finally { await browser.close(); await server.close() }
