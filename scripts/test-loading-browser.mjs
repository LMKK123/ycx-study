import { createRequire } from 'node:module'
import assert from 'node:assert/strict'
import { toStudyKey } from '../src/utils/date.js'
const require = createRequire(import.meta.url)
const { chromium } = require(process.env.STUDY_PLAYWRIGHT_PATH || 'playwright')
const base = process.env.STUDY_PREVIEW_URL || 'http://127.0.0.1:5187'
const date = toStudyKey(), now = new Date().toISOString()
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const context = await browser.newContext()
let failStats = false, failGrowth = false, reads = 0, reviewReads = 0
let profile = { revision: 1, data: { days: {}, wordExamples: { w1: { example: 'An apple.', exampleMeaning: '苹果', exampleTranslation: '一个苹果。' } } } }
const tables = {
  exercise_sets: [{ id: 's1', user_id: 'loading-test', name: '测试题集', active: true, created_at: now }],
  exercise_questions: [{ id: 'q1', user_id: 'loading-test', set_id: 's1', stem: '加载成功的题目', options: ['正确', '错误'], correct_option: 0, active: true, source_order: 1, created_at: now }],
  word_books: [{ id: 'b1', user_id: 'loading-test', name: '词本', active: true, created_at: now }],
  words: [{ id: 'w1', user_id: 'loading-test', book_id: 'b1', spelling: 'apple', chinese: '苹果', active: true, source_order: 1 }]
}
await context.addInitScript(() => {
  localStorage.setItem('study-helper-session', 'loading-test')
  localStorage.setItem('study-growth-session:loading-test', JSON.stringify({ token: 'test', expires_at: '2099-01-01' }))
})
await context.route('https://**/*', async route => {
  const req = route.request(), url = new URL(req.url()), table = url.pathname.split('/').at(-1)
  if (!url.pathname.startsWith('/v1/rdb/rest/')) return route.abort()
  if (table === 'get_study_growth') {
    reads++
    if (failGrowth) return route.fulfill({ status: 503, json: { message: '档案暂时不可用' } })
    return route.fulfill({ json: profile })
  }
  if (table === 'save_study_growth_secure') {
    const body = req.postDataJSON()
    if (body.p_revision !== profile.revision) return route.fulfill({ json: false })
    profile = { revision: profile.revision + 1, data: body.p_data }
    return route.fulfill({ json: true })
  }
  if (table === 'exercise_daily_reviews') {
    reviewReads++
    return route.fulfill({ status: 503, json: { message: '复习统计暂时不可用' } })
  }
  if (table === 'learner_word_states' && failStats) return route.fulfill({ status: 503, json: { message: '统计暂时不可用' } })
  const rows = (tables[table] || []).filter(row => [...url.searchParams].every(([key, value]) => {
    if (value.startsWith('eq.')) return String(row[key]) === value.slice(3)
    if (value.startsWith('in.')) return value.slice(4, -1).split(',').includes(String(row[key]))
    return true
  }))
  return route.fulfill({ json: rows })
})
await context.route(`${base}/loading-test`, route => route.fulfill({ contentType: 'text/html', body: `<!doctype html><div id="root"></div><script type="module">
import React from '/node_modules/.vite/deps/react.js'; import {createRoot} from '/node_modules/.vite/deps/react-dom_client.js';
import Quiz from '/src/components/ExerciseCenter.jsx'; import Words from '/src/components/WordAdmin.jsx';
const root = createRoot(document.getElementById('root'));
window.quiz=()=>root.render(React.createElement(Quiz,{dateKey:${JSON.stringify(date)},onClose:()=>{}}));
window.words=()=>root.render(React.createElement(Words)); window.ready=true;
</script>` }))
try {
  const page = await context.newPage(), errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(`${base}/loading-test`)
  await page.waitForFunction(() => window.ready)
  await page.evaluate(() => window.quiz())
  await page.getByRole('heading', { name: '加载成功的题目' }).waitFor()
  assert.equal(reviewReads, 0, 'Opening a ready question must not depend on review statistics')
  // A failed review request remains an error, never a false "all done" state.
  await page.getByRole('button', { name: '看错题', exact: true }).click()
  await page.getByRole('heading', { name: '习题加载失败' }).waitFor()
  await page.getByRole('button', { name: '做练习', exact: true }).click()
  await page.getByRole('heading', { name: '加载成功的题目' }).waitFor()

  failStats = true; failGrowth = true
  await page.evaluate(() => window.words())
  await page.locator('.word-admin-row-main strong').filter({ hasText: 'apple' }).waitFor()
  await page.getByRole('alert').filter({ hasText: '例句暂时无法读取' }).waitFor()
  assert(await page.getByRole('button', { name: '编辑', exact: true }).isDisabled())
  assert.equal(await page.locator('.word-admin-summary strong').first().textContent(), '—')
  failStats = false; failGrowth = false
  await page.getByRole('button', { name: '重新加载', exact: true }).click()
  await page.waitForFunction(() => ![...document.querySelectorAll('button')].find(b => b.textContent === '编辑')?.disabled)
  await page.getByRole('button', { name: '编辑', exact: true }).click()
  assert.equal(await page.getByRole('textbox', { name: '英文例句', exact: true }).inputValue(), 'An apple.', 'Enriched examples must reach the edit draft')

  // Parallel module reads share one request, but writes create an ordering boundary.
  await page.reload(); await page.waitForFunction(() => window.ready)
  reads = 0
  const shared = await page.evaluate(async () => {
    const { getGrowth } = await import('/src/store/growth.js')
    const values = await Promise.all([getGrowth(), getGrowth(), getGrowth()])
    values[0].wordExamples.w1.example = 'local mutation'
    return values[1].wordExamples.w1.example
  })
  assert.equal(reads, 1)
  assert.equal(shared, 'An apple.', 'Callers receive isolated snapshots')
  const after = await page.evaluate(async () => {
    const { getGrowth, updateGrowth } = await import('/src/store/growth.js')
    const before = getGrowth()
    const write = updateGrowth(state => { state.marker = 'new' })
    const after = getGrowth()
    await Promise.all([before, write])
    return (await after).marker
  })
  assert.equal(after, 'new')
  assert.deepEqual(errors, [])
  console.log('Loading UI passed: questions without statistics, core error recovery, words despite stats/profile failures, safe example editing, shared reads and read-after-write ordering.')
} finally { await browser.close() }
