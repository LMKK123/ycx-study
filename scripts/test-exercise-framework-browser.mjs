import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { createServer } from 'vite'
import { browserTestVite } from './browser-test-vite.mjs'
import { mkdirSync, readFileSync } from 'node:fs'
import { addDays, fromKey, toKey, toStudyKey } from '../src/utils/date.js'
import { EXERCISE_TYPE_EXAMPLES, parseExerciseInput, validateExerciseRows } from '../src/lib/exerciseImport.js'
import { encodeExerciseContent } from '../src/lib/exerciseTypes.js'
import { applyGrowthChangesModel } from './word-batch-test-model.mjs'
const require = createRequire(import.meta.url)
const manifest = process.env.STUDY_RELEASE_MANIFEST ? JSON.parse(readFileSync(process.env.STUDY_RELEASE_MANIFEST, 'utf8')) : null
const { chromium } = require(process.env.STUDY_PLAYWRIGHT_PATH || 'C:/Users/15899/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright')
const port = Number(process.env.STUDY_FRAMEWORK_TEST_PORT || 5192)
const server = await createServer({ ...browserTestVite('framework'), server: { host: '127.0.0.1', port, strictPort: true } })
await server.listen()
const base = `http://127.0.0.1:${port}`, date = toStudyKey(), now = new Date().toISOString(), user = 'framework-test'
const types = ['sentence_order', 'preposition_match', 'phrase_meaning', 'choice', 'fill']
const questions = types.map((type, i) => ({ ...validateExerciseRows(parseExerciseInput(EXERCISE_TYPE_EXAMPLES[type]))[0], id: `q${i}`, setId: i < 3 ? 'm1' : 'm2' }))
const db = {
 exercise_sets: [{ id: 'm1', user_id: user, name: '日常短语', active: true, created_at: now }, { id: 'm2', user_id: user, name: '一般现在时', active: true, created_at: now }],
 exercise_questions: questions.map((q, i) => ({ ...encodeExerciseContent(q), id: q.id, set_id: q.setId, user_id: user, stem: q.stem, explanation: q.explanation, source_order: i, active: true, created_at: now })),
 exercise_study_cards: [{
  id: 'study-phrase', user_id: user, set_id: 'm1', image_url: null,
  word_pairs: [{ left: 'take part', right: 'took part', chinese: '参加' }],
  caption: '先听一听这个词组变化', target_question_id: 'q0', source_order: -1, active: true, created_at: now
 }], exercise_attempts: [], exercise_daily_records: [], exercise_daily_reviews: []
}
let profile = null
let failMistakeRead = false
const browser = await chromium.launch({ channel: process.env.STUDY_BROWSER_CHANNEL || 'msedge', headless: true })
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'Asia/Shanghai' })
await context.addInitScript(user => {
 window.__vite_plugin_react_preamble_installed__ = true
 window.$RefreshReg$ = () => {}
 window.$RefreshSig$ = () => type => type
 window.__exerciseAudioUrls = []
 window.Audio = class {
  constructor(url) { if (url) this.src = url }
  set src(url) { this.url = url; if (url) window.__exerciseAudioUrls.push(url) }
  get src() { return this.url }
  play() { setTimeout(() => this.onplaying?.(), 0); setTimeout(() => this.onended?.(), 15); return Promise.resolve() }
  pause() {}
  removeAttribute() {}
  load() {}
 }
 localStorage.setItem('study-helper-session', user)
 localStorage.setItem(`study-growth-session:${user}`, JSON.stringify({ token: 'test-only', expires_at: '2099-01-01' }))
}, user)
await context.route('https://**/*', async route => {
  const request = route.request(), url = new URL(request.url())
  if (manifest && url.href.startsWith(manifest.baseUrl)) {
    const key = url.pathname.slice(('/' + manifest.prefix + '/').length)
    const file = manifest.files.find(f => f.key === key)
    assert(file, key)
    let body = readFileSync(manifest.release + '/' + key)
    // Test-only exports expose existing production components without changing
    // their implementation or creating another copy of React/shared stores.
    if (key === 'assets/index-CPayKPxF.js') body = Buffer.from(body.toString() + '\nexport {we as __testReactDOM};')
    if (key === 'assets/Admin-C4-SgHRO.js') {
      const code = body.toString(), ast = require('@babel/parser').parse(code, { sourceType: 'module' })
      const fn = ast.program.body.find(n => n.type === 'FunctionDeclaration' && n.params[0]?.type === 'ObjectPattern' && n.params[0].properties.some(p => p.key?.name === 'onChanged') && n.params[0].properties.some(p => p.key?.name === 'scope'))
      const target = fn || (code.includes('exercise-recording-admin.js') && ast.program.body.find(n => n.type === 'FunctionDeclaration' && n.id?.name === 'ps'))
      assert(target, 'Production ExerciseAdmin component')
      body = Buffer.from(code + `\nexport {${target.id.name} as __testExerciseAdmin};`)
    }
    return route.fulfill({ contentType: file.contentType, headers: { 'Access-Control-Allow-Origin': '*' }, body })
  }
  if (!url.pathname.startsWith('/v1/rdb/rest/')) return route.abort()
  const table = url.pathname.split('/').at(-1)
  if (table === 'exercise_attempts' && failMistakeRead && url.searchParams.has('attempt_date')) {
    return route.fulfill({ status: 500, json: { message: '测试读取失败' } })
  }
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
    for (const row of rows) if (!db[table].some(existing => existing.id === row.id)) db[table].push({ ...row, created_at: row.created_at || now })
    return route.fulfill({ status: 201, json: rows })
  }
  if (request.method() === 'PATCH') { db[table].filter(matches).forEach(row => Object.assign(row, request.postDataJSON())); return route.fulfill({ json: [] }) }
  if (request.method() === 'DELETE') { db[table] = db[table].filter(row => !matches(row)); return route.fulfill({ json: [] }) }
  const sorted = db[table].filter(matches).sort((a, b) => table === 'exercise_attempts'
    ? String(a.answered_at).localeCompare(String(b.answered_at)) || String(a.id).localeCompare(String(b.id))
    : a.source_order - b.source_order)
  const offset = Number(url.searchParams.get('offset') || 0), limit = Number(url.searchParams.get('limit') || 10000)
  const rows = sorted.slice(offset, offset + limit)
  return route.fulfill({ json: request.headers().accept?.includes('vnd.pgrst.object') ? rows[0] || null : rows })
})
const productionHarness = manifest ? `<!doctype html><html lang="zh"><head><meta name="viewport" content="width=device-width,initial-scale=1">${manifest.files.filter(f => /^assets\/(App|Admin|ExerciseCenter|ExercisePractice|AnswerFeedback)-.*\.css$/.test(f.key)).map(f => `<link rel="stylesheet" href="${manifest.baseUrl + f.key}">`).join('')}</head><body><div id="root" style="display:none"></div><div id="framework-root"></div><script type="module">
import{c as React,__testReactDOM as ReactDOM}from'${manifest.baseUrl}assets/index-CPayKPxF.js';import Quiz from'${manifest.baseUrl}assets/ExerciseCenter-D7I42681.js';import{__testExerciseAdmin as Admin}from'${manifest.baseUrl}assets/Admin-C4-SgHRO.js';
const root=ReactDOM.createRoot(document.getElementById('framework-root'));const date=${JSON.stringify(date)};
window.showQuiz=()=>root.render(React.createElement(Quiz,{key:'quiz',dateKey:date,onClose:window.showQuiz}));window.showAdmin=()=>root.render(React.createElement(Admin,{key:'admin',dateKey:date}));window.showQuiz();</script></body></html>` : null
await context.route(`${base}/framework-test`, route => route.fulfill({ contentType: 'text/html', body: productionHarness || `<!doctype html><html lang="zh"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module">
import React from '/.tmp/vite-framework/deps/react.js'; import ReactDOM from '/.tmp/vite-framework/deps/react-dom_client.js'; import Quiz from '/src/components/ExerciseCenter.jsx'; import Admin from '/src/components/ExerciseAdmin.jsx'; import '/src/index.css'; import '/src/kids-colorful.css'; import '/src/learning-layout.css'; import '/src/learning-theme.css'; import '/src/management.css'; import '/src/home-theme.css';
await (await import('/src/lib/browserStorage.js')).browserStorage.ready();
const root=ReactDOM.createRoot(document.getElementById('root')); const date=${JSON.stringify(date)};
window.showQuiz=()=>root.render(React.createElement(Quiz,{key:'quiz',dateKey:date,onClose:window.showQuiz})); window.showAdmin=()=>root.render(React.createElement(Admin,{key:'admin',dateKey:date})); window.showQuiz();
</script></body></html>` }))
const page = await context.newPage(), errors = []
page.setDefaultTimeout(15000)
page.on('pageerror', e => errors.push(e.message))
page.on('dialog', dialog => dialog.accept())
mkdirSync('docs/preview', { recursive: true })
const shot = name => page.screenshot({ path: `docs/preview/practice-${manifest ? 'production-' : ''}${name}.png`, fullPage: true, animations: 'disabled', timeout: 60000 })
const noOverflow = async () => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
const word = text => page.locator('.practice-word-bank button').filter({ hasText: new RegExp('^' + text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$') })
try {
 await page.goto(`${base}/framework-test`, { waitUntil: 'domcontentloaded', timeout: 60000 })
 await page.getByRole('button', { name: /开始今日练习/ }).waitFor()
 assert.equal(await page.getByRole('region', { name: '练习模块', exact: true }).count(), 0)
 await shot('dashboard-mobile'); await noOverflow()
 await page.setViewportSize({ width: 1280, height: 1000 })
 await shot('dashboard-desktop'); await noOverflow()
 await page.setViewportSize({ width: 390, height: 844 })
 await page.getByRole('button', { name: /开始今日练习/ }).click()
 await page.getByRole('region', { name: '预学卡', exact: true }).waitFor()
 assert.equal(await page.locator('.readaloud-panel, .readaloud-toolbar, .readaloud-segment, .readaloud-text, .readaloud-assessment').count(), 0, 'Prelearn cards have no reading panel or duplicated reading text')
 assert.equal(await page.getByRole('button', { name: /进入检测|跳过|下一题/ }).count(), 0)
 await page.getByRole('button', { name: '暂停预学卡', exact: true }).click()
 await shot('prelearn-mobile'); await noOverflow()
 await page.setViewportSize({ width: 320, height: 740 })
 await shot('prelearn-small-mobile'); await noOverflow()
 await page.setViewportSize({ width: 1280, height: 1000 })
 await shot('prelearn-desktop'); await noOverflow()
 await page.setViewportSize({ width: 390, height: 844 })
 await page.waitForTimeout(5200)
 assert.equal(await page.getByRole('region', { name: '预学卡', exact: true }).count(), 1)
 const phraseSpeaker = page.getByRole('button', { name: '依次朗读 take part 和 took part', exact: true })
 assert.equal(await phraseSpeaker.getAttribute('title'), '网易有道词典发音')
 await phraseSpeaker.click()
 await page.waitForFunction(() => window.__exerciseAudioUrls.length >= 2)
 const audioUrls = await page.evaluate(() => window.__exerciseAudioUrls.slice(0, 2))
 assert(audioUrls[0].includes('audio=take%20part'))
 assert(audioUrls[1].includes('audio=took%20part'))
 await page.getByRole('button', { name: '继续预学卡', exact: true }).click()
 await page.getByRole('heading', { name: '我超爱跟朋友去电影院。', exact: true }).waitFor()
 await shot('order-mobile'); await noOverflow()
 assert(await page.getByRole('button', { name: '检查答案', exact: true }).isDisabled())
 await page.locator('.practice-word-bank button').filter({ hasText: /^love$/ }).click()
 await page.getByRole('button', { name: '移回 love', exact: true }).click()
 assert.equal(await page.locator('.practice-answer-tray button').count(), 0)
 await page.locator('.practice-word-bank button').filter({ hasText: /^I$/ }).click()
 await page.waitForFunction(() => {
   const storage = globalThis.__studyIndexedStorageV1
   return storage.keys('study-exercise-resume-v1:').some(key => JSON.parse(storage.getItem(key))?.draft?.order?.length === 1)
 })
 await page.reload()
 await page.getByRole('button', { name: /开始今日练习/ }).click()
 await page.getByRole('button', { name: '移回 I', exact: true }).waitFor()
 assert.equal(await page.getByRole('region', { name: '预学卡', exact: true }).count(), 0, 'Viewed study cards are not replayed')
 await page.getByRole('button', { name: '移回 I', exact: true }).click()
 for (const token of questions[0].answerTokens) await page.locator('.practice-word-bank button').filter({ hasText: token === 'I' ? /^I$/ : token === 'to' ? /^to$/ : token === 'the' ? /^the$/ : token === 'with' ? /^with$/ : token === 'friends.' ? /^friends\.$/ : new RegExp('^'+token+'$') }).click()
 await page.getByRole('button', { name: '检查答案', exact: true }).click()
 await page.locator('.exercise-feedback.ok').waitFor()
 assert.equal(db.exercise_attempts.length, 1)
 assert.equal(db.exercise_attempts[0].selected_option, null)
 assert.equal(db.exercise_attempts[0].text_answer, questions[0].answerTokens.join(' '))
 assert.equal(await page.getByRole('progressbar', { name: '日常短语进度', exact: true }).getAttribute('aria-valuenow'), '1')
 await shot('order-correct-mobile')
 await page.getByRole('button', { name: '继续', exact: true }).click()
 await page.getByRole('heading', { name: questions[1].stem, exact: true }).waitFor()
 await page.reload()
 await page.getByRole('button', { name: /开始今日练习/ }).click()
 await page.getByRole('heading', { name: questions[1].stem, exact: true }).waitFor()
 assert.equal(await page.getByRole('progressbar', { name: '日常短语进度', exact: true }).getAttribute('aria-valuenow'), '1')
 assert.equal(db.exercise_attempts.length, 1, 'Reloading never resubmits a passed answer')
 await shot('matching-mobile'); await noOverflow()
 // Submit an incorrect mapping, then check its persisted explanation and retry.
 for (const [left, right] of [[0,1],[1,0],[2,2]]) {
  await page.locator('.practice-match-columns>div').first().getByRole('button').filter({ hasText: questions[1].pairs[left].left }).click()
  await page.locator('.practice-match-columns>div').last().getByRole('button').filter({ hasText: questions[1].pairs[right].right }).click()
 }
 await page.waitForFunction(() => {
   const storage = globalThis.__studyIndexedStorageV1
   return storage.keys('study-exercise-resume-v1:').some(key => JSON.parse(storage.getItem(key))?.draft?.matches?.filter(value => value != null).length === 3)
 })
 await page.reload()
 await page.getByRole('button', { name: /开始今日练习/ }).click()
 await page.getByText('已配对 3 / 3', { exact: true }).waitFor()
 await page.getByRole('button', { name: '检查答案', exact: true }).click()
 await page.locator('.exercise-feedback.no').waitFor()
 assert.equal(db.exercise_attempts.at(-1).is_correct, false)
 assert.equal(await page.getByRole('progressbar', { name: '日常短语进度', exact: true }).getAttribute('aria-valuenow'), '1')
 await page.getByRole('button', { name: '继续', exact: true }).click()
 await page.getByRole('heading', { name: 'with friends', exact: true }).waitFor()
 await shot('meaning-mobile'); await noOverflow()
 await page.getByRole('button', { name: '跟朋友一起', exact: true }).click()
 await page.locator('.exercise-feedback.ok').waitFor()
 assert.equal(await page.locator('.practice-choices button.answer .exercise-ink-circle').count(), 1, 'The correct choice letter has an open green ink circle')
 await page.getByRole('button', { name: '继续', exact: true }).click()
 await page.getByRole('heading', { name: questions[1].stem, exact: true }).waitFor()
 for (const pair of questions[1].pairs) {
  await page.locator('.practice-match-columns>div').first().getByRole('button').filter({ hasText: pair.left }).click()
  await page.locator('.practice-match-columns>div').last().getByRole('button').filter({ hasText: pair.right }).click()
 }
 await page.getByRole('button', { name: '检查答案', exact: true }).click()
 await page.locator('.exercise-feedback.ok').waitFor()
 await page.getByRole('button', { name: '继续', exact: true }).click()
 await page.getByRole('heading', { name: questions[3].stem, exact: true }).waitFor()
 await page.locator('.exercise-options button').filter({ hasText: 'goes' }).click()
 await page.getByRole('heading', { name: questions[4].stem, exact: true }).waitFor()
 await page.getByLabel('请填写答案', { exact: true }).click()
 await page.getByRole('button', { name: '空格', exact: true }).click()
 await page.getByRole('button', { name: '大小写切换', exact: true }).click()
 for (const letter of 'BECAME') await page.getByRole('button', { name: `输入 ${letter}`, exact: true }).click()
 await page.getByRole('button', { name: '空格', exact: true }).click()
 await shot('fill-keyboard-mobile'); await noOverflow()
 assert.equal(await page.locator('.exercise-english-keyboard button').evaluateAll(buttons => buttons.every(button => { const bounds = button.getBoundingClientRect(); return bounds.left >= 0 && bounds.right <= innerWidth })), true, 'All keyboard keys fit mobile viewport')
 await page.waitForFunction(() => {
   const storage = globalThis.__studyIndexedStorageV1
   return storage.keys('study-exercise-resume-v1:').some(key => JSON.parse(storage.getItem(key))?.draft?.fill?.[0] === ' BECAME ')
 })
 await page.reload()
 await page.getByRole('button', { name: /开始今日练习/ }).click()
 await page.locator('.exercise-fill-slot').waitFor()
 assert.equal(await page.locator('.exercise-fill-slot').innerText(), ' BECAME ', 'Fill draft resumes in the display-only answer slot')
 await page.getByLabel('请填写答案', { exact: true }).click()
 await page.getByRole('button', { name: '提交', exact: true }).click()
 await page.getByRole('heading', { name: '今日错题复习总览', exact: true }).waitFor()
 assert(db.exercise_attempts.slice(-2).every(a => a.is_correct))
 await page.reload()
 await page.getByRole('button', { name: /开始今日练习/ }).click()
 await page.getByRole('heading', { name: /^今日.*已完成/ }).waitFor()
 // Admin authoring, malformed JSON, selective import, real preview and copying.
 await page.evaluate(() => window.showAdmin())
 await page.getByRole('button', { name: /学习记录/ }).click()
 await page.getByRole('heading', { name: '每日练习详细报告', exact: true }).waitFor()
 await page.getByLabel('报告题目状态').waitFor()
 assert.equal(await page.locator('.exercise-report-question').count(), 5)
 await page.getByLabel('报告题目状态').selectOption('有错题')
 assert.equal(await page.locator('.exercise-report-question').count(), 1)
 await page.locator('.exercise-report-question summary').click()
 assert.equal(await page.getByRole('list', { name: '本题当日作答过程' }).locator('li').count(), db.exercise_attempts.filter(a => a.question_id === 'q1').length)
 await shot('daily-report-mobile'); await noOverflow()
 await page.setViewportSize({ width: 1280, height: 1000 })
 await shot('daily-report-desktop'); await noOverflow()
 await page.setViewportSize({ width: 390, height: 844 })
 await page.getByLabel('查看日期').fill('2020-01-01')
 await page.getByText('这一天暂无已保存的练习安排或答题记录。', { exact: true }).waitFor()
 await page.getByLabel('查看日期').fill(date)
 await page.getByLabel('报告题目状态').waitFor()
 await page.getByRole('button', { name: /题库编排/ }).click()
 await page.getByPlaceholder('例如：一般现在时 / 日常短语').fill('新模块')
 await page.getByRole('button', { name: '＋ 新建', exact: true }).click()
 await page.getByRole('button', { name: /新模块/, exact: false }).first().waitFor()
 await page.locator('.exercise-paste').fill('{invalid')
 await page.getByText(/JSON 格式错误/).waitFor()
 assert(await page.getByRole('button', { name: '插入 0 道题目', exact: true }).isDisabled())
 await page.locator('.exercise-paste').fill(types.map(type => EXERCISE_TYPE_EXAMPLES[type]).join('\n\n'))
 await page.getByText('可导入 5', { exact: false }).waitFor()
 await page.getByLabel('导入第 5 题', { exact: true }).uncheck()
 await page.locator('.exercise-live-preview summary').click()
 await page.locator('.exercise-live-preview .practice-content').waitFor()
 await page.getByRole('button', { name: '插入 4 道题目', exact: true }).click()
 await page.waitForFunction(() => document.querySelector('.exercise-paste')?.value === '')
 const newSet = db.exercise_sets.find(s => s.name === '新模块')
 assert.equal(db.exercise_questions.filter(q => q.set_id === newSet.id).length, 4)
 await page.getByLabel('选题来源模块', { exact: true }).selectOption('m2')
 await page.locator('.exercise-reuse-list').getByText(questions[4].stem, { exact: false }).waitFor()
 const fillRow = page.locator('.exercise-reuse-list>label').filter({ hasText: questions[4].stem })
 await fillRow.getByRole('checkbox').check()
 await page.getByRole('button', { name: '添加选中的 1 道题到当前模块', exact: true }).click()
 await page.waitForFunction(id => document.querySelectorAll('.exercise-order-row.question').length === 5, newSet.id)
 assert.equal(db.exercise_questions.filter(q => q.set_id === newSet.id).length, 5)
 assert.equal(db.exercise_questions.filter(q => q.set_id === 'm2').length, 2)
 await shot('admin-mobile'); await noOverflow()
 await page.setViewportSize({ width: 1280, height: 1000 })
 await shot('admin-desktop'); await noOverflow()
 await page.evaluate(() => window.showQuiz())
 await page.getByRole('button', { name: /开始今日练习/ }).waitFor()
 assert.equal(await page.locator('.practice-module-section').count(), 0)
 await shot('dashboard-after-practice-desktop'); await noOverflow()
 // Date-based complete mistake list: all modes, corrected/archived questions,
 // pagination, historical dates outside the chart and daily/classroom isolation.
 if (!manifest) {
   const historicalDate = toKey(addDays(fromKey(date), -20))
   db.exercise_sets.push({ id: 'archived-module', name: '已归档模块', user_id: user, active: false },
     { id: 'classroom-set-mistakes', name: '[classroom] 课堂模块', user_id: user, active: true })
   const extraQuestion = (id, set, stem, active = true) => ({ ...db.exercise_questions.find(q => q.id === 'q4'), id, set_id: set, stem, active })
   db.exercise_questions.push(extraQuestion('archived', 'archived-module', '已归档错题完整保留', false),
     extraQuestion('classroom-only', 'classroom-set-mistakes', '课堂错题不可混入每日练习'),
     extraQuestion('correct-only', 'm2', '只答对的题不显示'),
     { ...extraQuestion('recording-only', 'm2', '录音不作为错题'), ...encodeExerciseContent({ questionType: 'recording' }) })
   const attempt = (id, q, day = date, mode = 'practice', correct = false) => ({ id, question_id: q,
     set_id: db.exercise_questions.find(row => row.id === q).set_id, learner_id: user,
     attempt_date: day, answered_at: `${day}T10:00:00Z`, mode, is_correct: correct, selected_option: 1, text_answer: '示例错误答案' })
   db.exercise_attempts = [
     ...Array.from({ length: 505 }, (_, i) => attempt(`bulk-${String(i).padStart(4, '0')}`, 'q0')),
     attempt('late-1', 'q1', date, 'daily_review'), attempt('late-2', 'q2', date, 'mistakes'),
     attempt('late-3', 'q3'), attempt('late-4', 'q4'), attempt('late-5', 'q0', date, 'practice', true),
     attempt('late-6', 'archived'), attempt('classroom', 'classroom-only'),
     { ...attempt('corrected-choice', 'q3', date, 'daily_review', true), answered_at: `${date}T11:00:00Z` },
     { ...attempt('corrected-then-wrong', 'q2', date, 'practice', true), answered_at: `${date}T11:00:00Z` },
     { ...attempt('wrong-again', 'q2'), answered_at: `${date}T12:00:00Z` },
     attempt('correct', 'correct-only', date, 'practice', true), attempt('recording', 'recording-only'),
     { ...attempt('other-user', 'correct-only'), learner_id: 'someone-else' },
     attempt('past', 'q4', historicalDate), attempt('future', 'correct-only', '2099-01-01')
   ]
   await page.reload()
   const mistakes = page.getByRole('region', { name: '今日错题', exact: true })
   await mistakes.getByText('共 6 道错题', { exact: true }).waitFor()
   assert.equal(await mistakes.locator('.exercise-date-mistake-list > li').count(), 6, 'Every unique mistake survives the 500-answer page boundary, including corrected and archived questions')
   for (const q of questions) await mistakes.getByRole('heading', { name: q.questionType === 'fill' ? q.stem.replace('___', q.textAnswer) : q.stem, exact: true }).waitFor()
   assert.equal(await mistakes.locator('.exercise-mistake-corrected').count(), 2, 'Only the latest correct answer marks a correction, including review-mode answers')
   const mistakeRow = question => mistakes.locator('.exercise-date-mistake-list > li').filter({ has: page.getByRole('heading', { name: question.stem, exact: true }) })
   assert.match(await mistakeRow(questions[0]).locator('.exercise-mistake-counts').innerText(), /作答 506 次\s*答对 1 次/, 'Counts include all attempts beyond the pagination boundary')
   assert.match(await mistakeRow(questions[3]).locator('.exercise-mistake-counts').innerText(), /作答 2 次\s*答对 1 次/, 'Correction attempts across practice and review modes count together')
   assert.match(await mistakeRow(questions[2]).locator('.exercise-mistake-counts').innerText(), /作答 3 次\s*答对 1 次/, 'A later error retains the true attempt and correct counts')
   const correctedStatus = mistakeRow(questions[3]).locator('.exercise-mistake-status')
   assert(await correctedStatus.evaluate(el => el.querySelector('.exercise-mistake-corrected').getBoundingClientRect().bottom <= el.querySelector('.exercise-mistake-counts').getBoundingClientRect().top), 'Attempt counts appear below the correction label')
   assert.equal(await mistakes.locator('.exercise-date-mistake-list > li').filter({ has: page.getByRole('heading', { name: questions[2].stem, exact: true }) }).locator('.exercise-mistake-corrected').count(), 0, 'A later wrong answer clears the correction status')
   assert.equal(await mistakes.locator('.exercise-ink-circle').count(), 2)
   assert.equal(await mistakes.locator('.exercise-inline-correct-answer').first().innerText(), questions[4].textAnswer)
   assert.equal(await mistakes.getByText('课堂错题不可混入每日练习').count(), 0)
   assert.equal(await mistakes.getByText('只答对的题不显示').count(), 0)
   assert.equal(await mistakes.getByText('录音不作为错题').count(), 0)
   assert.equal(await mistakes.locator('.exercise-mistake-explanation').count(), 6)
   assert.equal(await mistakes.getByText('你的答案：示例错误答案', { exact: true }).count(), 4)
   assert(await page.evaluate(() => document.querySelector('#exercise-chart-title').getBoundingClientRect().bottom < document.querySelector('#exercise-date-mistakes-title').getBoundingClientRect().top))
   await shot('complete-mistakes-desktop'); await noOverflow()
   await page.setViewportSize({ width: 390, height: 844 })
   await shot('complete-mistakes-mobile'); await noOverflow()
   await page.setViewportSize({ width: 320, height: 740 })
   await shot('complete-mistakes-small-mobile'); await noOverflow()
   await page.getByLabel('错题日期', { exact: true }).fill(historicalDate)
   const pastMistakes = page.getByRole('region', { name: `${historicalDate} 的错题`, exact: true })
   await pastMistakes.getByText('共 1 道错题', { exact: true }).waitFor()
   await pastMistakes.getByRole('heading', { name: questions[4].stem.replace('___', questions[4].textAnswer), exact: true }).waitFor()
   assert.equal(await pastMistakes.locator('.exercise-mistake-corrected').count(), 0, 'Later dates cannot change the historical correction status')
   assert.match(await pastMistakes.locator('.exercise-mistake-counts').innerText(), /作答 1 次\s*答对 0 次/, 'Historical counts exclude later attempts')
   await shot('historical-mistakes-mobile'); await noOverflow()
   await page.getByLabel('错题日期', { exact: true }).fill('2020-01-01')
   await page.getByText('这一天暂无错题记录。', { exact: true }).waitFor()
   failMistakeRead = true
   await page.getByRole('button', { name: '回到今天', exact: true }).click()
   await page.getByRole('alert').filter({ hasText: '错题加载失败' }).waitFor()
   assert.equal(await mistakes.locator('.exercise-date-mistake-list > li').count(), 0, 'Failed reads never display stale date data')
   failMistakeRead = false
   await mistakes.getByRole('button', { name: '重试', exact: true }).click()
   await mistakes.getByText('共 6 道错题', { exact: true }).waitFor()
   assert.match(await mistakeRow(questions[0]).locator('.exercise-mistake-counts').innerText(), /作答 506 次\s*答对 1 次/, 'Reopening/reloading the overview does not add attempts')
 }
 assert.deepEqual(errors, [])
 console.log('PASS framework browser: timed unskippable pre-learning card, pause/resume, Youdao phrase audio, all five types, sorting undo, matching wrong/retry, saved text, independent progress, refresh, legacy auto-advance, JSON validation, selective import, interactive preview, copy-to-module, desktop/mobile.')
} catch(error) {
 console.error('Page errors:', errors)
 console.error((await page.locator('body').innerText()).slice(-6000))
 await shot('failure')
 throw error
} finally { await browser.close(); await server.close() }
