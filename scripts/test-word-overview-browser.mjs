import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdir } from 'node:fs/promises'
import { buildWordInsights } from '../src/lib/wordInsights.js'
const require = createRequire(import.meta.url)
const { chromium } = require(process.env.STUDY_PLAYWRIGHT_PATH || '../.tmp/cloudbase-publish/browser-runtime/node_modules/playwright')
const server = await (await import('vite')).createServer({ server: { host: '127.0.0.1', port: 5197, strictPort: true, hmr: false } })
await server.listen()
const base = 'http://127.0.0.1:5197'
const words = Array.from({ length: 132 }, (_, i) => ({ id: `w${i}`, spelling: `word${i}`, chinese: '测试单词' }))
const days = {}, logs = []
for (let day = 1; day <= 6; day++) {
  const date = `2026-11-0${day}`
  const ids = words.slice((day - 1) * 22, day * 22).map(word => word.id)
  days[date] = { wordPlan: { ids }, wordProgress: Object.fromEntries(ids.map((id, n) => [id, { attempts: 2, passed: day !== 6 || n < 11 }])) }
  ids.forEach((id, n) => logs.push({ id: `${date}-${id}`, word_id: id, review_date: date, answered_at: `${date}T12:00:00+08:00`, is_correct: day !== 5 || n > 2 }))
}
const data = buildWordInsights(words, [], logs, '2026-11-06', { days, now: '2026-11-06T12:00:00+08:00' })
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const context = await browser.newContext({ viewport: { width: 1440, height: 1100 }, timezoneId: 'Asia/Shanghai' })
await context.addInitScript(data => { window.__overviewData = data }, data)
await context.route('https://**/*', route => route.abort())
await context.route(`${base}/overview-test`, route => route.fulfill({ contentType: 'text/html', body: `<div id="root"></div>
<script type="module">import RefreshRuntime from '/@react-refresh'; RefreshRuntime.injectIntoGlobalHook(window); window.$RefreshReg$=()=>{}; window.$RefreshSig$=()=>type=>type; window.__vite_plugin_react_preamble_installed__=true;</script>
<script type="module" src="/@vite/client"></script><script type="module">
import React from '/node_modules/.vite/deps/react.js'; import ReactDOM from '/node_modules/.vite/deps/react-dom_client.js';
import WordLearningOverview from '/src/components/WordLearningOverview.jsx'; import WordInsights from '/src/components/WordInsights.jsx';
import '/src/index.css'; import '/src/kids-colorful.css'; import '/src/learning-layout.css'; import '/src/learning-theme.css'; import '/src/management.css'; import '/src/home-theme.css'; import '/src/classroom.css';
const root = ReactDOM.createRoot(document.getElementById('root'));
window.renderOverview = (props = {}, admin = false) => root.render(React.createElement('main', { className: 'studio-main' }, React.createElement(admin ? WordInsights : WordLearningOverview, { data: window.__overviewData, onCourse: () => window.courseOpened = true, ...props })));
window.renderOverview();
</script>` }))
const page = await context.newPage(), errors = []
page.on('pageerror', error => errors.push(error.message))
await mkdir('.tmp/word-overview', { recursive: true })
try {
  await page.goto(`${base}/overview-test`)
  await page.getByRole('heading', { name: '本月背诵打卡' }).waitFor()
  await page.getByRole('heading', { name: '今日正确率是：', exact: true }).waitFor()
  assert.equal(await page.getByRole('region', { name: '今日正确率', exact: true }).locator('.word-stat-number').textContent(), '100%')
  await page.getByText('今日 22 次作答', { exact: true }).waitFor()
  assert.equal(await page.locator('.word-month-cell').count(), 30)
  assert.equal(await page.locator('.word-month-cell.level-4').count(), 5)
  assert.equal(await page.locator('.word-stat-number').last().textContent(), '132个')
  const chart = await page.locator('.word-weekly-activity').boundingBox(), calendar = await page.locator('.word-monthly-activity').boundingBox()
  assert.ok(chart.x < calendar.x && Math.abs(chart.y - calendar.y) < 2, 'Chart and month sit side by side on desktop')
  assert.equal(await page.locator('.word-activity-strip').evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(255, 255, 255)')
  await page.screenshot({ path: '.tmp/word-overview/desktop.png', fullPage: true })
  await page.getByRole('button', { name: '进入课内默写 →' }).click()
  assert.equal(await page.evaluate(() => window.courseOpened), true)
  await page.locator('.word-month-cell').first().click()
  assert.match(await page.locator('.word-month-detail').innerText(), /11月1日.*全部完成/)
  for (const [rate, color] of [[49, 'rgb(211, 78, 83)'], [50, 'rgb(44, 119, 187)'], [80, 'rgb(44, 119, 187)'], [81, 'rgb(36, 150, 101)']]) {
    await page.evaluate(rate => window.renderOverview({ data: { ...window.__overviewData, todayAccuracy: rate } }), rate)
    await page.waitForFunction(rate => document.querySelector('.word-stat-number')?.textContent === `${rate}%`, rate)
    assert.equal(await page.locator('.word-stat-number').first().evaluate(el => getComputedStyle(el).color), color)
  }
  for (const width of [760, 390, 320]) {
    await page.setViewportSize({ width, height: 950 })
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `No overflow at ${width}px`)
    assert.equal(await page.locator('.word-number-card').count(), 2)
  }
  await page.setViewportSize({ width: 390, height: 1100 })
  await page.screenshot({ path: '.tmp/word-overview/mobile.png', fullPage: true })
  await page.evaluate(() => window.renderOverview({ data: { ...window.__overviewData, todayAccuracy: null, todayAttempts: 0, learnedCount: 0 } }))
  await page.getByText('今日暂无作答记录', { exact: true }).waitFor()
  assert.equal(await page.locator('.word-stat-number').first().innerText(), '—')
  await page.evaluate(() => window.renderOverview({ data: null, loading: true }))
  await page.getByRole('status').filter({ hasText: '正在读取学习记录' }).waitFor()
  await page.evaluate(() => window.renderOverview({ data: null, error: '测试离线' }))
  await page.getByRole('status').filter({ hasText: '测试离线' }).waitFor()
  await page.evaluate(() => window.renderOverview({}, true))
  await page.getByRole('heading', { name: '单词巩固排行' }).waitFor()
  await page.getByRole('button', { name: /查看全部单词记忆状态/ }).click()
  await page.getByRole('heading', { name: '全部单词记忆状态' }).waitFor()
  assert.equal(await page.getByRole('dialog').evaluate(el => { const r = el.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && el.scrollWidth <= el.clientWidth }), true)
  assert.deepEqual(errors, [])
  console.log('PASS: monthly completion, deduplicated count, exact color boundaries, desktop/mobile layout, empty/loading/error states, course shortcut and retained admin detail dialog.')
} finally { await browser.close(); await server.close() }
