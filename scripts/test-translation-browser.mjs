import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFileSync, mkdirSync } from 'node:fs'
import { createServer } from 'vite'
import { browserTestVite } from './browser-test-vite.mjs'
import { encodeExerciseContent } from '../src/lib/exerciseTypes.js'
import { translationResult, systemOneRequest, parseTranslation } from '../src/lib/translation.js'
import { toStudyKey } from '../src/utils/date.js'
import { applyGrowthChangesModel } from './word-batch-test-model.mjs'

const require = createRequire(import.meta.url)
const { chromium } = require('C:/Users/15899/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright')
const port = 5216, base = `http://127.0.0.1:${port}`, user = 'translation-test', date = toStudyKey(), now = new Date().toISOString()
const question = { ...JSON.parse(readFileSync('public/exercise-templates/translation.example.json', 'utf8')).questions[0], questionType: 'translation', id: 'q1' }
const db = { exercise_sets: [{ id: 'm1', user_id: user, name: '句子翻译', active: true, created_at: now }],
  exercise_questions: [{ ...encodeExerciseContent(question), id: 'q1', user_id: user, set_id: 'm1', stem: question.stem, active: true, created_at: now }],
  exercise_study_cards: [], exercise_attempts: [], exercise_daily_records: [], exercise_daily_reviews: [],
  words: ['usually', 'go', 'school', 'by', 'bus', 'apple'].map((spelling, i) => ({ id: 'w' + i, spelling, chinese: spelling === 'bus' ? '公交车' : '词义', active: true, user_id: user, book_id: 'b1' })) }
let profile = { revision: 0, data: { days: {}, inventory: {}, slots: {} } }, blockWrites = true, aiCalls = 0
const server = await createServer({ ...browserTestVite('translation'), server: { host: '127.0.0.1', port, strictPort: true } })
await server.listen()
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'Asia/Shanghai' })
await context.addInitScript(user => {
  window.__vite_plugin_react_preamble_installed__ = true; window.$RefreshReg$ = () => {}; window.$RefreshSig$ = () => type => type
  localStorage.setItem('study-helper-session', user)
  localStorage.setItem('study-growth-session:' + user, JSON.stringify({ token: 'a'.repeat(64), expires_at: '2099-01-01' }))
}, user)
await context.route('https://**/*', async route => {
  const request = route.request(), url = new URL(request.url()), table = url.pathname.split('/').at(-1)
  if (table === 'study-translation') {
    aiCalls++
    const { answer, question: q } = request.postDataJSON(), keys = Object.keys(systemOneRequest(q, answer).questions)
    const result = translationResult(q, answer, { model: 'Kev-4b', answers: Object.fromEntries(keys.map(key => [key, { type: 'noul', noul: key === 'unit_transport' && !answer.includes('公交') ? .05 : .95 }])) })
    return route.fulfill({ json: { ok: true, result } })
  }
  if (!url.pathname.startsWith('/v1/rdb/rest/')) return route.abort()
  if (table === 'get_study_growth' || table === 'get_study_growth_since') return route.fulfill({ json: profile })
  if (table === 'save_study_growth_changes' || table === 'save_study_growth_secure') {
    const body = request.postDataJSON()
    if (body.p_revision !== profile.revision) return route.fulfill({ json: false })
    profile = { revision: profile.revision + 1, data: body.p_changes ? applyGrowthChangesModel(profile.data, body.p_changes) : body.p_data }
    return route.fulfill({ json: true })
  }
  if (table === 'get_daily_word_candidates') return route.fulfill({ json: { words: db.words, new_ids: ['w5'], review_ids: [], logs: [] } })
  if (!db[table]) return route.fulfill({ json: [] })
  const matches = row => [...url.searchParams].every(([key, value]) => {
    if (value.startsWith('eq.')) return String(row[key]) === value.slice(3)
    if (value.startsWith('in.')) return value.slice(4, -1).split(',').includes(String(row[key]))
    if (value.startsWith('gte.')) return String(row[key]) >= value.slice(4)
    if (value.startsWith('lte.')) return String(row[key]) <= value.slice(4)
    return true
  })
  if (request.method() === 'POST') {
    if (blockWrites && ['exercise_daily_records', 'exercise_attempts'].includes(table)) return route.fulfill({ status: 503, json: { message: '测试后台同步离线' } })
    const body = request.postDataJSON(), rows = Array.isArray(body) ? body : [body]
    for (const row of rows) if (!db[table].some(existing => existing.id === row.id)) db[table].push(row)
    return route.fulfill({ status: 201, json: rows })
  }
  const rows = db[table].filter(matches).sort((a, b) => String(a.answered_at || a.id).localeCompare(String(b.answered_at || b.id)))
  const offset = Number(url.searchParams.get('offset') || 0), limit = Number(url.searchParams.get('limit') || 10000)
  return route.fulfill({ json: request.headers().accept?.includes('vnd.pgrst.object') ? rows[0] || null : rows.slice(offset, offset + limit) })
})
await context.route(base + '/translation-test', route => route.fulfill({ contentType: 'text/html', body: `<!doctype html><html lang="zh"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module">
import React from '/.tmp/vite-translation/deps/react.js'; import ReactDOM from '/.tmp/vite-translation/deps/react-dom_client.js'; import Quiz from '/src/components/ExerciseCenter.jsx'; import Admin from '/src/components/TranslationAdmin.jsx'; import '/src/index.css'; import '/src/learning-theme.css'; import '/src/management.css';
await (await import('/src/lib/browserStorage.js')).browserStorage.ready();
const root=ReactDOM.createRoot(document.getElementById('root'));
window.showAdmin=()=>root.render(React.createElement(Admin)); window.showQuiz=()=>root.render(React.createElement(Quiz,{dateKey:${JSON.stringify(date)},onClose:()=>{}})); window.showQuiz();
</script></body></html>` }))
const page = await context.newPage(), errors = []
page.setDefaultTimeout(60000); page.on('pageerror', error => errors.push(error.message))
mkdirSync('docs/preview', { recursive: true })
const noOverflow = async () => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
const start = async () => { await page.getByRole('button', { name: /开始今日练习/ }).click(); await page.getByLabel('你的中文翻译').waitFor() }
try {
  await page.goto(base + '/translation-test', { waitUntil: 'domcontentloaded', timeout: 60000 }); await start()
  await page.getByLabel('你的中文翻译').fill('汤姆通常去上学。')
  await page.getByRole('button', { name: '检查翻译', exact: true }).click()
  await page.getByRole('button', { name: '继续翻译', exact: false }).waitFor()
  assert.equal(db.exercise_attempts.length, 0, 'Foreground finishes even when cloud writes fail')
  assert.equal(await page.locator('.translation-stem .translation-miss').innerText(), 'by bus')
  assert.match(await page.locator('.translation-result').innerText(), /5 \/ 7/)
  await noOverflow(); await page.screenshot({ path: 'docs/preview/translation-missing-mobile.png', fullPage: true })
  await page.waitForFunction(() => document.querySelector('.translation-sync')?.textContent.includes('失败'))
  await page.reload(); await start()
  await page.getByLabel('你的中文翻译').fill('汤姆通常坐公交车去上学。')
  await page.getByRole('button', { name: '检查翻译', exact: true }).click()
  await page.getByText('✓ 通过，核心意思完整。', { exact: true }).waitFor()
  assert.equal(await page.locator('.translation-stem .translation-miss').count(), 0)
  assert.equal(aiCalls, 2)
  await page.screenshot({ path: 'docs/preview/translation-passed-mobile.png', fullPage: true })
  await page.setViewportSize({ width: 1280, height: 1000 }); await noOverflow()
  await page.screenshot({ path: 'docs/preview/translation-passed-desktop.png', fullPage: true })
  blockWrites = false
  await page.evaluate(async () => { await (await import('/src/store/translationOutbox.js')).retryTranslations() })
  assert.equal(db.exercise_attempts.length, 2)
  assert.equal(db.exercise_daily_records.length, 2)
  await page.evaluate(async () => { await (await import('/src/store/translationOutbox.js')).retryTranslations() })
  assert.equal(db.exercise_attempts.length, 2, 'Sync retries keep original attempt IDs')
  await page.evaluate(() => window.showAdmin())
  await page.getByText('首答翻译分：5 / 7 个英文单词', { exact: true }).waitFor()
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: /一键导出未加入句子翻译的单词（1）/ }).click()
  const download = await downloadPromise
  const exported = JSON.parse(readFileSync(await download.path(), 'utf8'))
  assert.deepEqual(exported.words.map(word => word.spelling), ['apple'])
  await page.getByRole('checkbox').filter({ visible: true }).first().check()
  await page.getByRole('button', { name: /将所选 1 个词加入背词规划/ }).click()
  await page.getByText(/已将 1 个词加入背词规划/).waitFor()
  assert.equal(Object.keys(profile.data.translationReviewWords).length, 1)
  const plannedId = Object.keys(profile.data.translationReviewWords)[0]
  const daily = await page.evaluate(async date => (await import('/src/store/dailyLearning.js')).getDailyWords(date, { fresh: true }), date)
  assert(daily.plan.ids.includes(plannedId), 'A manually selected uncertain word is appended even when outside the automatic candidate queue')
  await page.getByText('查看全部 2 次翻译', { exact: true }).click()
  await page.setViewportSize({ width: 390, height: 844 }); await noOverflow()
  await page.screenshot({ path: 'docs/preview/translation-admin-mobile.png', fullPage: true })
  assert.deepEqual(errors, [])
  console.log('PASS translation browser: mobile/desktop highlighting, offline-first feedback, refresh recovery, retry deduplication, fixed first score, uncovered vocabulary export, admin word selection and daily plan integration.')
} catch (error) { console.error('Browser errors:', errors); await page.screenshot({ path: 'docs/preview/translation-test-failure.png', fullPage: true }); throw error }
finally { await browser.close(); await server.close() }
