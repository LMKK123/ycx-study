import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { toStudyKey } from '../src/utils/date.js'
import { applyGrowthChangesModel } from './word-batch-test-model.mjs'
const require = createRequire(import.meta.url)
const { chromium } = require(process.env.STUDY_PLAYWRIGHT_PATH || 'C:/Users/15899/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright')
const base = process.env.STUDY_PREVIEW_URL || 'http://127.0.0.1:5187'
const date = toStudyKey(), user = 'word-settings-test', errors = []
const words = Array.from({ length: 240 }, (_, n) => ({ id: `w${n}`, spelling: `word${n}`, chinese: `词义${n}`, source_order: n, book_id: 'book-test' }))
let profile = { revision: 1, data: { days: {}, inventory: { preserved: 2 } } }
let failSave = false
let availableNew = 55, availableReview = 55
const browser = await chromium.launch({ channel: 'msedge', headless: true })
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'Asia/Shanghai' })
  await context.addInitScript(({ user }) => {
    localStorage.setItem('study-helper-session', user)
    localStorage.setItem(`study-growth-session:${user}`, JSON.stringify({ token: 'a'.repeat(64), expires_at: '2099-01-01' }))
  }, { user })
  await context.route(`${base}/word-settings-test`, route => route.fulfill({ contentType: 'text/html', body: `<div id="root"></div><script type="module">
    import RefreshRuntime from '/@react-refresh'; RefreshRuntime.injectIntoGlobalHook(window); window.$RefreshReg$=()=>{}; window.$RefreshSig$=()=>type=>type; window.__vite_plugin_react_preamble_installed__=true;
    </script><script type="module" src="/@vite/client"></script><script type="module">
    import React from '/node_modules/.vite/deps/react.js'; import ReactDOM from '/node_modules/.vite/deps/react-dom_client.js';
    import WordPlanSettings from '/src/components/WordPlanSettings.jsx'; import '/src/index.css';
    import { browserStorage } from '/src/lib/browserStorage.js'; await browserStorage.ready();
    ReactDOM.createRoot(document.getElementById('root')).render(React.createElement('div',{className:'admin-panel',style:{padding:16}},React.createElement(WordPlanSettings)));</script>` }))
  await context.route('https://**/*', async route => {
    const req = route.request(), name = new URL(req.url()).pathname.split('/').at(-1)
    if (name === 'word_books') return route.fulfill({ json: [{ id: 'book-test', name: 'Test', daily_new_limit: 1 }] })
    if (name === 'words') return route.fulfill({ json: [...words.slice(0, availableReview), ...words.slice(140, 140 + availableNew)] })
    if (name === 'learner_word_states') return route.fulfill({ json: words.slice(0, availableReview).map(word => ({ word_id: word.id, status: 'review', next_review_date: date, last_review_at: '2020-01-01', halflife_days: 1 })) })
    if (name === 'get_study_growth' || name === 'get_study_growth_since') return route.fulfill({ json: profile })
    if (name === 'get_daily_word_candidates') return route.fulfill({ json: {
      words, new_ids: words.slice(140, 140 + availableNew).map(w => w.id), review_ids: words.slice(0, availableReview).map(w => w.id), review_total: availableReview, logs: []
    } })
    if (name === 'save_study_growth_secure' || name === 'save_study_growth_changes') {
      if (failSave) return route.fulfill({ status: 400, json: { code: 'TEST', message: '测试保存失败' } })
      const body = req.postDataJSON()
      assert.equal(body.p_revision, profile.revision)
      profile = { revision: profile.revision + 1, data: name === 'save_study_growth_changes' ? applyGrowthChangesModel(profile.data, body.p_changes) : body.p_data }
      return route.fulfill({ json: true })
    }
    return route.fulfill({ json: [] })
  })
  const page = await context.newPage(), responses = []
  page.on('response', response => responses.push(`${response.status()} ${response.url()}`))
  page.on('pageerror', error => errors.push(error.message))
  const loadPlan = () => page.evaluate(async date => {
    const { getDailyWords } = await import('/src/store/dailyLearning.js')
    const daily = await getDailyWords(date, { fresh: true })
    return { total: daily.plan.ids.length, newCount: daily.newCount }
  }, date)
  await page.goto(`${base}/word-settings-test`)
  await page.waitForFunction(() => document.querySelector('section') || document.querySelector('vite-error-overlay')).catch(() => {
    console.error('Page errors:', errors)
    console.error('Responses:', responses)
    throw new Error('Settings page did not mount')
  })
  const fresh = page.getByRole('spinbutton', { name: '每日新词组数' })
  const review = page.getByRole('spinbutton', { name: '每日复习组数' })
  const save = page.getByRole('button', { name: '保存每日单词量' })
  await fresh.waitFor().catch(async error => {
    console.error('Page errors:', errors, 'Body:', await page.locator('body').innerText())
    throw error
  })
  assert.equal(await fresh.inputValue(), '2')
  await page.waitForFunction(() => !document.querySelector('input[aria-label="每日新词组数"]')?.disabled, undefined, { timeout: 10000 }).catch(async error => {
    console.error('Settings body:', await page.locator('body').innerText(), 'Responses:', responses)
    throw error
  })
  await fresh.fill('1'); await review.fill('2'); await save.click()
  await page.getByRole('status').filter({ hasText: '已保存' }).waitFor()
  assert.deepEqual(profile.data.wordPlanSettings, { newGroups: 1, reviewGroups: 2 })
  assert.equal(profile.data.days[date].wordPlan.ids.length, 33, 'Today is updated by the save itself')
  assert.deepEqual(await loadPlan(), { total: 33, newCount: 0 })
  assert.equal(profile.data.inventory.preserved, 2)
  await page.reload(); await fresh.waitFor()
  assert.equal(await fresh.inputValue(), '1')
  assert.equal(await review.inputValue(), '2')
  failSave = true
  await fresh.fill('3'); await save.click()
  await page.getByRole('alert').filter({ hasText: '测试保存失败' }).waitFor()
  assert.equal(profile.data.wordPlanSettings.newGroups, 1)
  failSave = false
  await save.click()
  await page.getByRole('status').filter({ hasText: '已保存' }).waitFor()
  assert.equal(profile.data.wordPlanSettings.newGroups, 3, 'A failed save can be retried')
  await fresh.fill('0'); await review.fill('0'); await save.click()
  await page.getByRole('status').filter({ hasText: '已保存' }).waitFor()
  assert.deepEqual(await loadPlan(), { total: 0, newCount: 0 })
  availableNew = 5
  await fresh.fill('2'); await review.fill('3'); await save.click()
  await page.getByRole('status').filter({ hasText: '已保存' }).waitFor()
  assert.deepEqual(await loadPlan(), { total: 55, newCount: 0 }, 'Reviews consume the total before fresh words')
  availableNew = 55; availableReview = 10
  await save.click()
  await page.getByRole('status').filter({ hasText: '已保存' }).waitFor()
  assert.deepEqual(await loadPlan(), { total: 55, newCount: 45 }, 'New words fill a review shortage')
  availableNew = 5
  await save.click()
  await page.getByRole('status').filter({ hasText: '已保存' }).waitFor()
  assert.deepEqual(await loadPlan(), { total: 15, newCount: 5 }, 'Both queues exhausted: use the actual total')
  availableNew = 55; availableReview = 55
  await fresh.fill('7'); await review.fill('3')
  assert(await page.getByText(/每日总量：110 个词/).isVisible())
  await save.click()
  await page.getByRole('status').filter({ hasText: '已保存' }).waitFor()
  assert.deepEqual(profile.data.wordPlanSettings, { newGroups: 7, reviewGroups: 3 })
  assert.deepEqual(await loadPlan(), { total: 110, newCount: 55 })
  await fresh.fill('3'); await review.fill('7'); await save.click()
  await page.getByRole('status').filter({ hasText: '已保存' }).waitFor()
  assert.deepEqual(profile.data.wordPlanSettings, { newGroups: 3, reviewGroups: 7 })
  for (const [reviewCount, expectedNew] of [[70, 40], [120, 0]]) {
    availableReview = reviewCount
    await save.click()
    await page.getByRole('status').filter({ hasText: '已保存' }).waitFor()
    assert.deepEqual(await loadPlan(), { total: 110, newCount: expectedNew }, 'Totals above the compact 55-word RPC cap use full read-only candidates')
  }
  availableReview = 55
  await save.click()
  await page.getByRole('status').filter({ hasText: '已保存' }).waitFor()
  profile.data.days[date].wordPlan.groups = ['started-group']
  profile.data.days[date].wordProgress = { w0: { passed: true, attempts: 1 } }
  const startedIds = profile.data.days[date].wordPlan.ids.slice(0, 11)
  await fresh.fill('0'); await review.fill('1'); await save.click()
  await page.getByRole('status').filter({ hasText: '今天立即生效' }).waitFor()
  assert.deepEqual(profile.data.days[date].wordPlan.ids.slice(0, 11), startedIds)
  assert.equal(profile.data.days[date].wordPlan.groups[0], 'started-group')
  assert.equal(profile.data.days[date].wordProgress.w0.passed, true)
  assert.deepEqual(await loadPlan(), { total: 11, newCount: 0 })
  await fresh.fill('1'); await review.fill('2'); await save.click()
  await page.getByRole('status').filter({ hasText: '今天立即生效' }).waitFor()
  assert.equal(profile.data.days[date].wordPlan.ids.length, 33)
  assert.deepEqual(profile.data.days[date].wordPlan.ids.slice(0, 11), startedIds)
  assert.equal(profile.data.inventory.preserved, 2)
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Mobile settings must fit the viewport')
  await page.screenshot({ path: 'docs/preview/word-plan-settings-mobile.png', fullPage: true })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.screenshot({ path: 'docs/preview/word-plan-settings-desktop.png', fullPage: true })
  assert.deepEqual(errors, [])
  console.log('Browser passed: save/readback, configured total and review-first top-up, failure/retry, zero/maximum initial groups, inventory preservation, mobile/desktop layout.')
} finally { await browser.close() }
