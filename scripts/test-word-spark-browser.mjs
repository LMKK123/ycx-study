import { createRequire } from 'node:module'
import assert from 'node:assert/strict'
import { toStudyKey } from '../src/utils/date.js'
import { wordExamples } from '../src/data/wordExamples.js'
import { initialWordDayProgress } from '../src/lib/wordKnowledge.js'
import { createServer } from 'vite'
const require = createRequire(import.meta.url)
const { chromium } = require(process.env.STUDY_PLAYWRIGHT_PATH || 'C:/Users/15899/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright')
process.env.VITE_DATA_BACKEND = 'cloudbase'
const server = process.env.STUDY_PREVIEW_URL ? null : await createServer({ server: { host: '127.0.0.1', port: 5191, strictPort: true, hmr: false } })
if (server) await server.listen()
const base = process.env.STUDY_PREVIEW_URL || 'http://127.0.0.1:5191'
const date = toStudyKey()
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'Asia/Shanghai' })
let profile = { revision: 1, data: { days: {}, inventory: {}, slots: {}, lights: {}, draws: [], units: [], spelling: {}, courseSessions: {} } }
const words = Object.entries(wordExamples).slice(0, 12).map(([spelling, example], n) => ({ id: `w${n}`, user_id: 'local-test', book_id: 'book',
  spelling, chinese: example.definitions[0], active: true, source_order: n }))
const db = { word_books: [{ id: 'book', user_id: 'local-test', name: '本地测试词库', active: true }], words,
  learner_word_states: [], word_review_logs: [], word_quiz_sessions: [], word_quiz_questions: [] }
let offline = false, delayWrites = false, loseResponse = false, failMemoryProjection = false
const errors = []
await context.addInitScript(() => {
  localStorage.setItem('study-helper-session', 'local-test')
  localStorage.setItem('study-growth-session:local-test', JSON.stringify({ token: 'test', expires_at: '2099-01-01' }))
})
await context.route(`${base}/word-local-test`, route => route.fulfill({ contentType: 'text/html', body: `<div id="root"></div><script type="module">
  import RefreshRuntime from '/@react-refresh'; RefreshRuntime.injectIntoGlobalHook(window); window.$RefreshReg$=()=>{}; window.$RefreshSig$=()=>type=>type; window.__vite_plugin_react_preamble_installed__=true;
  </script><script type="module" src="/@vite/client"></script><script type="module">
  import React from '/node_modules/.vite/deps/react.js'; import ReactDOM from '/node_modules/.vite/deps/react-dom_client.js';
  import LearningWords from '/src/components/LearningWords.jsx'; import DailyHome from '/src/components/DailyHome.jsx'; import '/src/index.css'; import '/src/learning-layout.css'; import '/src/studio.css'; import '/src/home-theme.css';
  function Harness(){ const [home,setHome]=React.useState(false); const date='${date}'; const noop=()=>{}; return home ? React.createElement(DailyHome,{username:'local-test',dateKey:date,selectedDate:new Date(date+'T12:00:00'),today:new Date(date+'T12:00:00'),tasks:[],loading:false,onWords:()=>setHome(false),onSelectDate:noop,onShiftWeek:noop,onRefresh:noop,onAdmin:noop,onLogout:noop}) : React.createElement(LearningWords,{dateKey:'${date}',onClose:()=>setHome(true)}) }; ReactDOM.createRoot(document.getElementById('root')).render(React.createElement(Harness));
  </script>` }))
await context.route('https://**/*', async route => {
  const req = route.request(), url = new URL(req.url()), table = url.pathname.split('/').at(-1)
  if (!url.pathname.startsWith('/v1/rdb/rest/')) return route.abort()
  if (offline) return route.fulfill({status: 503, json: { message: '模拟断网' }})
  if (delayWrites && req.method() !== 'GET') await new Promise(resolve => setTimeout(resolve, 700))
  if (table === 'get_study_growth') return route.fulfill({json: profile})
  if (table === 'save_study_growth_secure') {
    const body = req.postDataJSON()
    if (body.p_revision !== profile.revision) return route.fulfill({json: false})
    profile = {revision: profile.revision + 1, data: body.p_data}
    if (loseResponse) { loseResponse = false; return route.fulfill({status: 503, json: {message: '提交后响应丢失'}}) }
    return route.fulfill({json: true})
  }
  if (!db[table]) return route.fulfill({json: []})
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
    const groups = Object.keys(localStorage).filter(key => key.startsWith('study-word-group-v2:local-test:')).map(key => JSON.parse(localStorage.getItem(key)))
    return groups.find(group => group.questions.some(pending))?.questions.find(pending)
  }, date)
}
async function answer(correct) {
  const q = await pendingQuestion()
  assert.ok(!q.id.startsWith('cloze-'), 'Only recognition questions remain, including retries');
  assert.equal(q.options[q.correctIndex],q.word.chinese);
  assert.equal(await page.locator('.cloze-sentence').count(),0);
  assert.equal(await page.locator('.word-today-progress').count(),0)
  const beforeProgress = await page.evaluate(async ({date,wordId}) =>
    (await (await import('/src/store/wordAnswerOutbox.js')).wordGrowth()).days[date].wordProgress[wordId], {date,wordId:q.wordId})
  const beforeScore = Number(beforeProgress?.score ?? initialWordDayProgress(profile.data,q.wordId,date).score)
  const choice = correct ? q.correctIndex : (q.correctIndex + 1) % q.options.length
  const start = Date.now()
  await page.locator('.meaning-options button').nth(choice).click()
  await page.locator('.answer-feedback').waitFor()
  const actualProgress = await page.evaluate(async ({date,wordId}) =>
    (await (await import('/src/store/wordAnswerOutbox.js')).wordGrowth()).days[date].wordProgress[wordId], {date,wordId:q.wordId})
  if (!correct) assert.equal(actualProgress.score, beforeScore, 'An error preserves saved word progress')
  assert.ok(Number.isFinite(actualProgress.score), 'The answer saves a local progress score')
  assert.equal(actualProgress.attempts, (beforeProgress?.attempts || 0) + 1, 'The answer advances saved local progress once')
  assert.ok(Date.now() - start < 650, 'Feedback must not wait for 700 ms cloud writes')
  await page.locator('.answer-feedback button.primary-action').click()
  return q
}
try {
  await page.goto(`${base}/word-local-test`)
  await page.locator('.word-plan-start').click()
  await page.locator('.meaning-options').waitFor()
  offline = true
  let count = 0
  while (await page.locator('.meaning-options').count()) {
    await answer(true)
    assert.ok(++count <= 44)
    if (count < 44) assert.equal(await page.locator('.spark-celebration').count(), 0)
  }
  await page.getByRole('heading', { name: '天连续学习！' }).waitFor()
  assert.equal(count, 44)
  assert.equal(await page.locator('.spark-celebration-copy>strong').innerText(), '1')
  assert.equal(await page.locator('.spark-week .is-checked').count(), 1)
  await page.getByText('今日火花已续上！', { exact: true }).waitFor()
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.spark-week-card')).opacity === '1' && getComputedStyle(document.querySelector('.spark-celebration-copy>strong')).opacity === '1')
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.screenshot({ path: 'docs/preview/word-spark-celebration-mobile.png', fullPage: true })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.screenshot({ path: 'docs/preview/word-spark-celebration-desktop.png', fullPage: true })
  await page.setViewportSize({ width: 390, height: 844 })
  offline = false
  await page.getByRole('button', { name: '继续', exact: true }).click()
  await page.locator('.meaning-options').waitFor()
  assert.equal((await pendingQuestion()).wordId, 'w11', 'Continue goes directly to the next group')
  assert.equal(await page.locator('.spark-celebration').count(), 0)
  let extra = 0
  while (await page.locator('.meaning-options').count()) { await answer(true); assert.ok(++extra <= 4) }
  await page.getByRole('heading', { name: '已完成 2/2 组' }).waitFor()
  assert.equal(await page.locator('.spark-celebration').count(), 0, 'The second group does not replay the spark')
  await page.evaluate(async () => { await (await import('/src/store/wordAnswerOutbox.js')).flushWordAnswers() })
  assert.ok(profile.data.days[date].wordSpark, 'Offline completion syncs to the cloud profile')
  const earnedAt = profile.data.days[date].wordSpark.earnedAt
  await page.getByRole('button', { name: '完成，返回今日任务' }).click()
  const entry = page.getByRole('button', { name: '连续打卡 1 天，今日已打卡' })
  await entry.waitFor()
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  const placement = await page.evaluate(() => {
    const spark = document.querySelector('.word-spark-entry').getBoundingClientRect()
    const avatar = document.querySelector('.account-chip').getBoundingClientRect()
    return spark.right <= avatar.left
  })
  assert.equal(placement, true, 'Spark sits immediately to the left of the avatar')
  await entry.click()
  const dialog = page.getByRole('dialog', { name: '连续学习日历' })
  await dialog.waitFor()
  await dialog.locator('.spark-day.is-today.is-checked').waitFor()
  assert.equal(await dialog.locator('.spark-records strong').first().innerText(), '1')
  await page.screenshot({ path: 'docs/preview/word-spark-calendar-mobile.png' })
  const heading = await dialog.locator('.spark-month-nav h3').innerText()
  await dialog.getByRole('button', { name: '上个月' }).click()
  assert.notEqual(await dialog.locator('.spark-month-nav h3').innerText(), heading)
  await dialog.getByRole('button', { name: '下个月' }).click()
  assert.equal(await dialog.locator('.spark-month-nav h3').innerText(), heading)
  assert.equal(await dialog.getByRole('button', { name: '下个月' }).isDisabled(), true)
  await page.keyboard.press('Escape')
  assert.equal(await dialog.count(), 0)
  assert.equal(await entry.evaluate(el => el === document.activeElement), true, 'Calendar restores focus')
  await page.reload()
  await page.locator('.word-plan-start').waitFor()
  assert.equal(await page.locator('.spark-celebration').count(), 0, 'Reload does not replay celebration')
  await page.evaluate(async () => { await (await import('/src/store/wordAnswerOutbox.js')).flushWordAnswers() })
  assert.equal(profile.data.days[date].wordSpark.earnedAt, earnedAt)
  assert.deepEqual(errors, [])
  console.log('Spark browser passed: 11-word first-group completion offline, direct next-group continuation, once-per-day celebration, cloud persistence, real home avatar placement, calendar navigation, keyboard close/focus, reload and mobile/desktop layout.')
} catch (error) {
  console.error('Page errors:', errors, 'Body:', await page.locator('body').innerText())
  await page.screenshot({ path: 'docs/preview/word-spark-test-failure.png', fullPage: true })
  throw error
} finally { await browser.close(); await server?.close() }
