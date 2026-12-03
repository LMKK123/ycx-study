import { typeExerciseAnswer } from './exercise-keyboard-test-helper.mjs'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { createServer } from 'vite'
import { toStudyKey } from '../src/utils/date.js'
const require = createRequire(import.meta.url)
const { chromium } = require(process.env.STUDY_PLAYWRIGHT_PATH || 'playwright')
const ownedServer = process.env.STUDY_PREVIEW_URL ? null : await createServer({ server: { host: '127.0.0.1', port: 0 } })
if (ownedServer) await ownedServer.listen()
const base = process.env.STUDY_PREVIEW_URL || `http://127.0.0.1:${ownedServer.httpServer.address().port}`
const date = toStudyKey(), now = new Date().toISOString(), user = 'exercise-bkt-test'
const question = (id, order, type = 'choice') => ({ id, user_id: user, set_id: 'set', source_order: order, created_at: now, active: true,
  stem: `${id} 的练习题`, question_type: type, options: type === 'fill' ? [] : ['正确答案', '错误一', '错误二', '错误三'], correct_option: type === 'fill' ? null : 0, text_answer: type === 'fill' ? 'went|gone' : null })
const db = { exercise_sets: [{ id: 'set', user_id: user, name: '测试练习', active: true, created_at: now }],
  exercise_questions: [question('first', 0), question('retry', 1), question('fill', 2, 'fill')],
  exercise_study_cards: [], exercise_attempts: [], exercise_daily_records: [], exercise_daily_reviews: [] }
let profile = null, failRead = false
const browser = await chromium.launch({ channel: 'msedge', headless: true })
let debugPage
try {
  const context = await browser.newContext({ viewport: { width: 1120, height: 960 }, timezoneId: 'Asia/Shanghai' })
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
    if (table === 'get_study_growth') return route.fulfill({ json: profile })
    if (table === 'save_study_growth_secure') {
      const body = request.postDataJSON()
      if ((profile?.revision || 0) !== body.p_revision) return route.fulfill({ json: false })
      profile = { revision: body.p_revision + 1, data: body.p_data }
      return route.fulfill({ json: true })
    }
    if (!db[table]) return route.fulfill({ json: [] })
    if (request.method() === 'POST') {
      const body = request.postDataJSON(), rows = Array.isArray(body) ? body : [body]
      for (const row of rows) if (!db[table].some(saved => saved.id === row.id)) db[table].push(row)
      return route.fulfill({ status: 201, json: rows })
    }
    if (failRead && table === 'exercise_attempts' && url.searchParams.has('id')) {
      failRead = false
      return route.fulfill({ status: 400, json: { message: '模拟确认失败' } })
    }
    const matches = row => [...url.searchParams].every(([key, value]) => {
      if (['select', 'order', 'limit', 'offset', 'on_conflict'].includes(key)) return true
      if (value.startsWith('eq.')) return String(row[key]) === value.slice(3)
      if (value.startsWith('in.')) return value.slice(4, -1).split(',').includes(String(row[key]))
      if (value.startsWith('gte.')) return String(row[key]) >= value.slice(4)
      if (value.startsWith('lte.')) return String(row[key]) <= value.slice(4)
      return true
    })
    let rows = db[table].filter(matches)
    const orders = (url.searchParams.get('order') || '').split(',')
    rows.sort((a, b) => {
      for (const entry of orders) {
        const [key, direction] = entry.split('.')
        const comparison = typeof a[key] === 'number' ? a[key] - b[key] : String(a[key] || '').localeCompare(String(b[key] || ''))
        if (comparison) return direction === 'desc' ? -comparison : comparison
      }
      return 0
    })
    rows = rows.slice(Number(url.searchParams.get('offset') || 0), Number(url.searchParams.get('offset') || 0) + Number(url.searchParams.get('limit') || rows.length))
    return route.fulfill({ json: request.headers().accept?.includes('vnd.pgrst.object') ? rows[0] || null : rows })
  })
  await context.route(`${base}/exercise-bkt-test`, route => route.fulfill({ contentType: 'text/html', body: `<!doctype html><html lang="zh"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module">
import React from '/node_modules/.vite/deps/react.js'; import ReactDOM from '/node_modules/.vite/deps/react-dom_client.js'; const {createRoot}=ReactDOM; import Quiz from '/src/components/ExerciseCenter.jsx'; import '/src/index.css'; import '/src/kids-colorful.css'; import '/src/learning-layout.css'; import '/src/learning-theme.css'; import '/src/management.css'; import '/src/home-theme.css';
const root=createRoot(document.getElementById('root')); const date=${JSON.stringify(date)};
window.showQuiz=()=>root.render(React.createElement(Quiz,{dateKey:date,onClose:window.showQuiz})); window.showQuiz();
window.daily=async()=> (await import('/src/store/dailyLearning.js')).getDailyExercises(date);
window.studyStatus=async()=> (await import('/src/store/dailyLearning.js')).getLearningStatus(date);
</script></body></html>` }))
  const page = await context.newPage(), errors = []
  debugPage = page
  page.on('pageerror', e => { errors.push(e.message); console.log('Page error:', e.message) })
  page.on('requestfailed', request => console.log('Request failed:', request.url(), request.failure()?.errorText))
  page.on('response', response => { if (response.status() >= 400) console.log('HTTP error:', response.status(), response.url()) })
  const start = async () => { await page.getByRole('button', { name: /开始今日练习/ }).click(); await page.locator('.exercise-options button').first().waitFor() }
  const correct = () => page.locator('.exercise-options button').filter({ hasText: '正确答案' }).click()
  const wrong = () => page.locator('.exercise-options button').filter({ hasText: '错误一' }).click()
  const mastery = () => page.locator('progress[aria-label="习题掌握进度"]').getAttribute('value').then(Number)
  await page.goto(`${base}/exercise-bkt-test`); await start()
  failRead = true
  await correct()
  await page.getByText(/模拟确认失败/).waitFor()
  assert.equal(db.exercise_attempts.length, 1)
  await correct()
  await page.getByRole('heading', { name: 'retry 的练习题', exact: true }).waitFor()
  assert.equal(db.exercise_attempts.length, 1, 'Retrying a failed confirmation must keep the same response ID')
  assert.equal(db.exercise_attempts[0].selected_option, 0)
  assert.equal((await page.evaluate(() => window.daily())).progress.completed, 1)
  const initialScore = await mastery()
  await page.screenshot({ path: 'docs/preview/exercise-bkt-question-desktop.png', fullPage: true })
  await wrong(); await page.locator('.exercise-feedback.no').waitFor()
  assert.equal(await mastery(), initialScore, 'An error preserves displayed progress')
  assert.equal(db.exercise_attempts.at(-1).selected_option, 1, 'Shuffled selections are saved as canonical indices')
  assert.equal((await page.evaluate(() => window.daily())).progress.completed, 1)
  await page.getByRole('button', { name: /继续/ }).click()
  await page.getByRole('heading', { name: 'fill 的练习题', exact: true }).waitFor()
  await typeExerciseAnswer(page, '  WENT  ')
  await page.getByRole('button', { name: '检查答案' }).click()
  await page.getByRole('heading', { name: 'retry 的练习题', exact: true }).waitFor()
  const savedScore = await mastery()
  assert.equal((await page.evaluate(() => window.daily())).progress.completed, 2)
  await page.reload(); await start()
  assert.equal(await page.getByRole('heading', { name: 'retry 的练习题', exact: true }).count(), 1)
  assert.equal(await mastery(), savedScore, 'Refresh must restore the BKT estimate')
  let corrections = 0
  while (await page.locator('.exercise-options button').first().count()) {
    assert(corrections++ < 12, 'Recovery must eventually reach the pass threshold')
    const before = db.exercise_attempts.length
    await correct()
    await page.waitForFunction(before => document.querySelector('.exercise-feedback.ok'), before)
    const daily = await page.evaluate(() => window.daily())
    if (corrections === 1) assert.equal(daily.progress.complete, false, 'One correction after an error is insufficient')
    assert.equal(db.exercise_attempts.length, before + 1)
    if (daily.progress.complete) break
    await page.waitForFunction(() => document.querySelector('.exercise-options button:not(:disabled)'))
  }
  await page.getByText('每日习题已过关', { exact: true }).waitFor()
  assert.equal((await page.evaluate(() => window.daily())).progress.complete, true)
  assert.equal((await page.evaluate(() => window.studyStatus())).exercises.progress.completed, 3, 'Homepage must deduplicate new questions and automatic mistake reviews')
  assert.equal((await page.evaluate(() => window.studyStatus())).exercises.progress.total, 3)
  assert.equal(db.exercise_daily_records.length, db.exercise_attempts.length)
  assert.match(await page.locator('.exercise-mistake-overview').innerText(), /你的答案：错误一/)
  await page.screenshot({ path: 'docs/preview/exercise-bkt-summary-desktop.png', fullPage: true })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.screenshot({ path: 'docs/preview/exercise-bkt-summary-mobile.png', fullPage: true })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
  // A due/manual review must use the same rule and stay available after a miss.
  const oldReview = question('review', 4)
  oldReview.created_at = '2020-01-01T12:00:00Z'
  db.exercise_questions.push(oldReview)
  db.exercise_attempts.push({ id: 'old-review-wrong', learner_id: user, set_id: 'set', question_id: 'review', mode: 'practice',
    is_correct: false, selected_option: 1, attempt_date: '2020-01-01', answered_at: oldReview.created_at })
  db.exercise_daily_reviews.push({ id: 'manual-review', learner_id: user, review_date: date, question_id: 'review', completed: true })
  await page.reload()
  await page.getByRole('button', { name: '今日复习计划', exact: true }).click()
  await page.getByRole('heading', { name: 'review 的练习题', exact: true }).waitFor()
  await wrong(); await page.locator('.exercise-feedback.no').waitFor()
  assert.equal((await page.evaluate(() => window.studyStatus())).exercises.progress.completed, 3)
  assert.equal((await page.evaluate(() => window.studyStatus())).exercises.progress.total, 4)
  await page.reload()
  await page.getByRole('button', { name: '错题复习', exact: true }).click()
  await page.getByRole('heading', { name: 'review 的练习题', exact: true }).waitFor()
  await page.screenshot({ path: 'docs/preview/exercise-bkt-question-mobile.png', fullPage: true })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
  let reviewCorrections = 0
  while (await page.locator('.exercise-options button').first().count()) {
    assert(reviewCorrections++ < 12)
    await correct()
    await page.waitForFunction(() => document.querySelector('.exercise-feedback.ok'))
    if ((await page.evaluate(() => window.studyStatus())).exercises.progress.complete) break
    await page.waitForFunction(() => document.querySelector('.exercise-options button:not(:disabled)'))
  }
  await page.getByText('今日错题已过关', { exact: true }).waitFor()
  const finished = (await page.evaluate(() => window.studyStatus())).exercises.progress
  assert.deepEqual(finished, { total: 4, completed: 4, remaining: 0, complete: true })
  assert.equal(db.exercise_attempts.filter(a => a.question_id === 'review' && a.attempt_date === date).length, reviewCorrections + 1)
  assert.deepEqual(errors, [])
  console.log(`Exercise browser passed: first correct, stable response retries, shuffled persistence, errors preserve progress, ${corrections} recovery answers, fill answers, refresh, homepage deduplication and mobile layout.`)
} catch (error) {
  if (debugPage) { console.log(await debugPage.locator('body').innerText()); await debugPage.screenshot({ path: 'docs/preview/exercise-bkt-failure.png', fullPage: true }) }
  throw error
} finally { await browser.close(); await ownedServer?.close() }

