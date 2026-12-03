import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { toStudyKey } from '../src/utils/date.js'
import { createServer } from 'vite'
import { applyBatchModel, applyGrowthChangesModel } from './word-batch-test-model.mjs'

const require = createRequire(import.meta.url)
const { chromium } = require(process.env.STUDY_PLAYWRIGHT_PATH || 'playwright')
const server = process.env.STUDY_PREVIEW_URL ? null : await createServer({ server: { host: '127.0.0.1', port: 5187, strictPort: true } })
if (server) await server.listen()
const base = process.env.STUDY_PREVIEW_URL || 'http://127.0.0.1:5187'
const date = toStudyKey()
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, timezoneId: 'Asia/Shanghai' })
const data = { days: {}, inventory: {}, slots: {}, lights: {}, draws: [], units: [], spelling: {}, courseSessions: {} }
let profile = { revision: 1, data }
let holdLogs = false, heldLog, failTasks = false, failRecords = false, failReads = false
const projectionDb = { word_quiz_questions: [], word_quiz_sessions: [], word_review_logs: [], learner_word_states: [] }
const errors = []
await context.addInitScript(() => {
  localStorage.setItem('study-helper-session', 'sync-preview')
  localStorage.setItem('study-growth-session:sync-preview', JSON.stringify({ token: 'test-only', expires_at: '2099-01-01' }))
})
await context.route('https://**/*', async route => {
  const request = route.request(), url = new URL(request.url()), table = url.pathname.split('/').at(-1)
  if (!url.pathname.startsWith('/v1/rdb/rest/')) return route.abort()
  if (table === 'get_study_growth' || table === 'get_study_growth_since') return route.fulfill(failReads ? { status: 503, json: { message: '模拟云端不可用' } } : { json: profile })
  if (table === 'save_study_growth_secure' || table === 'save_study_growth_changes') {
    const body = request.postDataJSON()
    if (body.p_revision !== profile.revision) return route.fulfill({ json: false })
    profile = { revision: body.p_revision + 1, data: body.p_changes ? applyGrowthChangesModel(profile.data,body.p_changes) : body.p_data }
    return route.fulfill({ json: true })
  }
  if (table === 'commit_word_answer_batch') {
    if (holdLogs) { heldLog = route; return }
    return route.fulfill({json:applyBatchModel(profile, projectionDb, request.postDataJSON())})
  }
  if (table === 'get_study_room') return route.fulfill({ json: { members: [], messages: [], unread_count: 0 } })
  if (table === 'word_review_logs' && request.method() === 'POST' && holdLogs) { heldLog = route; return }
  if (table === 'tasks' && request.method() === 'PATCH' && failTasks) return route.fulfill({ status: 503, json: { message: '模拟任务保存失败' } })
  if (table === 'exercise_daily_records' && failRecords) return route.fulfill({ status: 503, json: { message: '模拟每日记录保存失败' } })
  return route.fulfill({ json: request.headers().accept?.includes('vnd.pgrst.object') ? null : [] })
})
const page = await context.newPage()
page.on('pageerror', error => errors.push(error.message))
page.on('dialog', dialog => dialog.dismiss())
const badge = page.locator('.home-cloud-sync')
const waitState = state => page.waitForFunction(state => document.querySelector('.home-cloud-sync')?.dataset.state === state, state)
const waitHeld = async () => { for (let n = 0; n < 100 && !heldLog; n++) await new Promise(resolve => setTimeout(resolve, 20)); assert(heldLog, 'Projection must reach the cloud') }
const releaseLog = async () => { const route = heldLog; heldLog = null; await route.fulfill({ json: applyBatchModel(profile, projectionDb, route.request().postDataJSON()) }) }
const shots = new URL('../docs/preview/', import.meta.url)
mkdirSync(shots, { recursive: true })
try {
  await page.goto(base)
  await page.waitForFunction(() => {
    const status = document.querySelector('.completion-pill')
    return status && !status.textContent.includes('整理中')
  })
  await waitState('synced')
  assert.equal(await badge.getByRole('progressbar').getAttribute('aria-valuenow'), '100')
  const heading = await page.getByRole('heading', { name: '今天，也向前一小步。' }).boundingBox()
  const box = await badge.boundingBox()
  assert(box.x > heading.x + heading.width, 'Desktop sync belongs to the right of the heading')
  await page.screenshot({ path: fileURLToPath(new URL('home-cloud-synced-desktop.png', shots)), fullPage: true })

  // Legacy projections represent real student records, each uploaded through
  // batch outbox flow. Hold the atomic receipt to verify 0/2 -> synced.
  holdLogs = true
  profile.data.days[date] = { wordEvents: Object.fromEntries([1, 2].map(n => [`q${n}`, {
    synced: false,
    log: { id: `log${n}`, question_id: `q${n}`, word_id: `w${n}`, learner_id: 'sync-preview', review_date: date },
    state: { word_id: `w${n}`, learner_id: 'sync-preview', last_review_at: '2026-10-08T01:00:00Z' }
  }])) }
  await page.evaluate(async profile => {
    await (await import('/src/lib/browserStorage.js')).browserStorage.setItem('study-growth-v1:sync-preview', JSON.stringify({ ...profile, synced: true }))
    window.dispatchEvent(new Event('study-word-sync-changed'))
    void import('/src/store/wordAnswerOutbox.js').then(m => m.flushWordAnswers())
  }, profile)
  await waitHeld(); await waitState('uploading')
  assert.match(await badge.innerText(), /已上传 0 \/ 2 条记录/)
  assert.equal(await badge.getByRole('progressbar').getAttribute('aria-valuenow'), '0')
  assert.equal(await badge.locator('.home-cloud-upload').evaluate(el => getComputedStyle(el).animationName), 'cloud-record-upload')
  await page.screenshot({ path: fileURLToPath(new URL('home-cloud-uploading-desktop.png', shots)), fullPage: true })
  await page.setViewportSize({ width: 390, height: 844 })
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.screenshot({ path: fileURLToPath(new URL('home-cloud-uploading-mobile.png', shots)), fullPage: true })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  assert.equal(await badge.locator('.home-cloud-upload').evaluate(el => getComputedStyle(el).animationName), 'none')
  holdLogs = false; await releaseLog(); await waitState('synced')

  await context.setOffline(true)
  await waitState('offline')
  assert(!await badge.innerText().then(text => text.includes('100%')))
  await context.setOffline(false); await waitState('synced')

  failTasks = true
  await page.evaluate(async () => { try { await (await import('/src/store/tasks.js')).updateTask('task-1', { completed: true }) } catch {} })
  await waitState('error')
  // A successful profile read cannot hide a failed task save.
  await page.evaluate(async () => { await (await import('/src/store/growth.js')).getGrowth() })
  await waitState('error')
  assert.match(await badge.innerText(), /请重新提交/)
  failTasks = false
  await page.evaluate(async () => { await (await import('/src/store/tasks.js')).updateTask('task-1', { completed: true }) })
  await waitState('synced')

  // The daily exercise record must also be acknowledged before reporting success.
  failRecords = true
  await page.evaluate(async date => { try { await (await import('/src/store/exercises.js')).answerExercise({ id: 'e1', setId: 's1', correctIndex: 0 }, 0, date) } catch {} }, date)
  await waitState('error')

  const isolated = await page.evaluate(async () => {
    const { cloudSyncStatus } = await import('/src/store/cloudSync.js')
    return cloudSyncStatus('another-student')
  })
  assert.equal(isolated.failures, 0); assert.equal(isolated.checked, false)
  assert.deepEqual(errors, [])
  console.log('PASS: atomic batch receipt 0/2 -> synced; desktop/mobile layout; offline; failed task/exercise saves; reduced motion; account isolation.')
} finally { await context.close(); await browser.close(); await server?.close() }
