import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import { toStudyKey } from '../src/utils/date.js'
import { wordExamples } from '../src/data/wordExamples.js'
import { initialWordDayProgress, observeWordDay } from '../src/lib/wordKnowledge.js'
import { applyBatchModel, applyGrowthChangesModel } from './word-batch-test-model.mjs'
const require = createRequire(import.meta.url)
const { chromium } = require(process.env.STUDY_PLAYWRIGHT_PATH || '../.tmp/cloudbase-publish/browser-runtime/node_modules/playwright')
const server = process.env.STUDY_PREVIEW_URL ? null : await (await import('vite')).createServer({server:{host:'127.0.0.1',port:5186,strictPort:true,hmr:false}})
if (server) await server.listen()
const base = process.env.STUDY_PREVIEW_URL || 'http://127.0.0.1:5186'
const screenshots = fileURLToPath(new URL('../.tmp/word-recall-step/', import.meta.url))
const screenshot = name => `${screenshots}/${name}`
fs.mkdirSync(screenshots, { recursive: true })
const date = toStudyKey()
const reviewMode = process.argv.includes('--review')

const browser = await chromium.launch({ channel: 'msedge', headless: true })
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'Asia/Shanghai' })
let profile = { revision: 1, data: { days: {}, inventory: {}, slots: {}, lights: {}, draws: [], units: [], spelling: {}, courseSessions: {} } }
const words = Object.entries(wordExamples).slice(0, reviewMode ? 3 : 12).map(([spelling, example], n) => ({ id: `w${n}`, user_id: 'local-test', book_id: 'book',
  spelling, chinese: example.definitions[0], active: true, source_order: n }))
words[0].spelling = 'complementary'
words[0].chinese = '互补的；补充的'
const db = { word_books: [{ id: 'book', user_id: 'local-test', name: '本地测试词库', active: true }], words,
  learner_word_states: [], word_review_logs: [], word_quiz_sessions: [], word_quiz_questions: [] }
if (reviewMode) {
  const previous = new Date(`${date}T12:00:00`)
  previous.setDate(previous.getDate() - 1)
  const previousDate = toStudyKey(previous), timestamp = previous.toISOString()
  const oldDay = profile.data.days[previousDate] = {wordProgress:{}}
  for (const word of words.slice(0,2)) {
    let progress = initialWordDayProgress({days:{}},word.id,previousDate)
    for (let n=0;n<4;n++) progress = observeWordDay(progress,true,n>0)
    progress.lastAnsweredAt = timestamp
    oldDay.wordProgress[word.id] = progress
    ;(profile.data.wordKnowledge ||= {})[word.id] = {prior:progress.prior,lastStudyDate:previousDate,lastAnsweredAt:timestamp}
    db.learner_word_states.push({learner_id:'local-test',word_id:word.id,status:'review',first_learned_at:timestamp,
      last_review_at:timestamp,next_review_date:date,halflife_days:1,difficulty:5,review_count:1,lapse_count:0})
  }
}
let offline = false, delayWrites = false, loseResponse = false, failMemoryProjection = false
let batchWrites = 0, answerRows = 0, directProjectionWrites = 0, maxBatch = 0, conflicts = 0
const errors = []
await context.addInitScript(() => {
  localStorage.setItem('study-helper-session', 'local-test')
  localStorage.setItem('study-growth-session:local-test', JSON.stringify({ token: 'test', expires_at: '2099-01-01' }))
})
await context.route(`${base}/word-local-test`, route => route.fulfill({ contentType: 'text/html', body: `<div id="root"></div><script type="module">
  import RefreshRuntime from '/@react-refresh'; RefreshRuntime.injectIntoGlobalHook(window); window.$RefreshReg$=()=>{}; window.$RefreshSig$=()=>type=>type; window.__vite_plugin_react_preamble_installed__=true;
  </script><script type="module" src="/@vite/client"></script><script type="module">
  import React from '/node_modules/.vite/deps/react.js'; import ReactDOM from '/node_modules/.vite/deps/react-dom_client.js';
  import LearningWords from '/src/components/LearningWords.jsx'; import '/src/index.css'; import '/src/learning-layout.css'; import '/src/studio.css'; import '/src/learning-theme.css';
  await (await import('/src/lib/browserStorage.js')).browserStorage.ready();
  ReactDOM.createRoot(document.getElementById('root')).render(React.createElement(LearningWords,{dateKey:'${date}',onClose:()=>{}}));
  </script>` }))
await context.route('https://**/*', async route => {
  const req = route.request(), url = new URL(req.url()), table = url.pathname.split('/').at(-1)
  if (!url.pathname.startsWith('/v1/rdb/rest/')) return route.abort()
  if (offline) return route.fulfill({status: 503, json: { message: '模拟断网' }})
  if (delayWrites && req.method() !== 'GET') await new Promise(resolve => setTimeout(resolve, 700))
  if (table === 'get_study_growth' || table === 'get_study_growth_since') return route.fulfill({json: profile})
  if (table === 'commit_word_answer_batch') {
    const body = req.postDataJSON()
    assert(!('p_data' in body), 'Answers upload changes, not the whole historical profile')
    assert(body.p_answers.length <= 32)
    if (failMemoryProjection) { failMemoryProjection = false; return route.fulfill({status:503,json:{message:'模拟记忆投影失败'}}) }
    if (conflicts) { conflicts--; profile.revision++; profile.data.inventory.otherDevice = {count:1}; return route.fulfill({json:false}) }
    batchWrites++; answerRows += body.p_answers.length; maxBatch = Math.max(maxBatch,body.p_answers.length)
    const ok = applyBatchModel(profile, db, body)
    if (loseResponse && ok) { loseResponse = false; return route.fulfill({status:503,json:{message:'提交后响应丢失'}}) }
    return route.fulfill({json:ok})
  }
  if (table === 'save_study_growth_secure' || table === 'save_study_growth_changes') {
    const body = req.postDataJSON()
    if (body.p_revision !== profile.revision) return route.fulfill({json: false})
    profile = {revision: profile.revision + 1, data: body.p_changes ? applyGrowthChangesModel(profile.data,body.p_changes) : body.p_data}
    if (loseResponse) { loseResponse = false; return route.fulfill({status: 503, json: {message: '提交后响应丢失'}}) }
    return route.fulfill({json: true})
  }
  if (!db[table]) return route.fulfill({json: []})
  if (['word_review_logs','learner_word_states'].includes(table) && req.method() !== 'GET') directProjectionWrites++
  if (table === 'word_review_logs' && req.method() === 'POST' && failMemoryProjection) {
    failMemoryProjection = false
    return route.fulfill({ status: 503, json: { message: '模拟记忆投影失败' } })
  }
  const matches = row => [...url.searchParams].every(([key, value]) => {
    if (['select','order','limit','offset','on_conflict'].includes(key)) return true
    if (key === 'or') {
      const timestamp = value.match(/last_review_at\.lt\.([^,)]+)/)?.[1]
      return row.last_review_at == null || Date.parse(row.last_review_at) < Date.parse(timestamp)
    }
    if (value.startsWith('eq.')) return String(row[key]) === value.slice(3)
    if (value === 'is.null') return row[key] == null
    if (value.startsWith('in.')) return value.slice(4,-1).split(',').includes(String(row[key]))
    return true
  })
  if (req.method() === 'POST') {
    const body = req.postDataJSON(), rows = Array.isArray(body) ? body : [body]
    for (const row of rows) {
      const previous = table === 'learner_word_states' ? db[table].find(r => r.word_id === row.word_id && r.learner_id === row.learner_id)
        : table === 'word_review_logs' ? db[table].find(r => r.question_id === row.question_id) : db[table].find(r => r.id === row.id)
      if (table === 'word_quiz_questions' && !previous && db[table].some(r => r.session_id === row.session_id && r.position === row.position))
        return route.fulfill({status: 409, json: {code: '23505', message: 'Duplicate question position'}})
      if (table === 'word_review_logs' && !db.word_quiz_questions.some(q => q.id === row.question_id))
        return route.fulfill({status: 409, json: {code: '23503', message: 'Missing question'}})
      if (previous) { if (!req.headers().prefer?.includes('resolution=ignore-duplicates')) Object.assign(previous, row) }
      else db[table].push({...row})
    }
    return route.fulfill({status: 201, json: rows})
  }
  if (req.method() === 'PATCH') { db[table].filter(matches).forEach(row => Object.assign(row, req.postDataJSON())); return route.fulfill({json: []}) }
  if (req.method() === 'DELETE') { db[table] = db[table].filter(row => !matches(row)); return route.fulfill({json: []}) }
  let rows = db[table].filter(matches)
  if (table === 'word_quiz_sessions') rows = rows.map(row => ({ ...row, word_quiz_questions: db.word_quiz_questions.filter(q => q.session_id === row.id).map(q => ({ ...q, word: words.find(w => w.id === q.word_id) })) }))
  return route.fulfill({json: req.headers().accept?.includes('vnd.pgrst.object') ? rows[0] || null : rows})
})
const page = await context.newPage()
page.on('pageerror', e => errors.push(e.message))
async function pendingQuestion() {
  return page.evaluate(async dateKey => {
    const state = await (await import('/src/store/wordAnswerOutbox.js')).wordGrowth()
    const pending = q => q.selectedIndex == null && !state.days[dateKey]?.wordProgress?.[q.wordId]?.passed
    const { browserStorage: storage } = await import('/src/lib/browserStorage.js')
    const groups = Array.from({length: storage.length}, (_, i) => storage.key(i)).filter(key => key.startsWith('study-word-group-v2:local-test:')).map(key => JSON.parse(storage.getItem(key)))
    return groups.find(group => group.questions.some(pending))?.questions.find(pending)
  }, date)
}

async function savedProgress(wordId) {
  return page.evaluate(async ({date,wordId}) => (await (await import('/src/store/wordAnswerOutbox.js')).wordGrowth()).days[date]?.wordProgress?.[wordId], {date,wordId})
}
async function recallSnapshot() {
  return JSON.stringify({
    growth: await page.evaluate(async dateKey => {
      const state = await (await import('/src/store/wordAnswerOutbox.js')).wordGrowth()
      return { progress: state.days[dateKey]?.wordProgress || {}, answers: state.days[dateKey]?.wordAnswers || {}, memory: state.wordMemory || {} }
    }, date),
    rows: { sessions: db.word_quiz_sessions.length, questions: db.word_quiz_questions.length, logs: db.word_review_logs.length },
    writes: { batchWrites, answerRows, directProjectionWrites }
  })
}

try {
  await page.goto(`${base}/word-local-test`)
  await page.locator('.word-plan-start').click()
  await page.locator('.word-recall-reveal').waitFor()
  await page.reload()
  await page.locator('.word-plan-start').click()
  await page.locator('.word-recall-reveal').waitFor()
  await page.waitForTimeout(200)
  await page.locator('.word-recall-reveal').click()
  await page.waitForFunction(() => document.querySelector('.meaning-options'))
  const q = await pendingQuestion()
  await page.reload()
  await page.locator('.word-plan-start').click()
  await page.locator('.word-recall-reveal').waitFor()
  await page.waitForTimeout(1500)
  await page.locator('.word-recall-reveal').click()
  await page.waitForFunction(() => document.querySelector('.meaning-options'))
  await page.waitForFunction(() => true)
  await page.waitForTimeout(1000)
  const records = Object.values(profile.data.days[date]?.wordRecalls || {})
  assert.equal(records.length, 2, JSON.stringify(records))
  assert(records.every(r => r.wordId === q.wordId && r.spelling === q.word.spelling && r.date === date))
  assert(records[0].seconds >= .2 && records[0].seconds < 1.3, JSON.stringify(records))
  assert(records[1].seconds >= 1.5 && records[1].seconds < 3, JSON.stringify(records))
  const stats = await page.evaluate(async () => (await import('/src/store/wordInsights.js')).getWordInsights())
  assert.equal(stats.recalls.count, 2)
  assert(Math.abs(stats.recalls.average - (records[0].seconds + records[1].seconds)/2) < 1e-9)
  assert.equal(stats.recalls.words[0].count, 2)
  await page.locator('.studio-header button').first().click()
  await page.getByRole('heading', { name: '近七天背诵量' }).waitFor()
  await page.locator('.word-month-cell').first().waitFor()
  assert.equal(await page.locator('.word-number-card').count(), 2)
  assert.equal(await page.getByRole('heading', { name: '单词巩固排行' }).count(), 0)
  await page.screenshot({ path: screenshot('overview-mobile.png'), fullPage: true })
  assert.equal(await page.getByRole('heading', { name: '先回忆等待时间' }).count(), 0)
  assert.equal(await page.getByText('全部记录平均：', { exact: false }).count(), 0)
  assert.deepEqual(errors, [])
  console.log(JSON.stringify({result:'PASS',reviewMode,seconds:records.map(r => r.seconds),average:stats.recalls.average,word:q.word.spelling}))
} finally { await browser.close(); await server?.close() }
