import { createRequire } from 'node:module'
import { writeFile, readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { resolve, extname } from 'node:path'
import { toStudyKey } from '../src/utils/date.js'
import { wordExamples } from '../src/data/wordExamples.js'

const { chromium } = createRequire(import.meta.url)(process.env.STUDY_PLAYWRIGHT_PATH || 'playwright')
const directory = resolve(process.env.STUDY_BUILD_DIRECTORY || 'dist')
const local = process.argv.includes('--local')
const server = !local ? null : createServer(async (req, res) => {
  const name = new URL(req.url, 'http://localhost').pathname
  try { res.setHeader('Content-Type', { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html' }[extname(name === '/' ? 'index.html' : name)] || 'application/octet-stream'); res.end(await readFile(resolve(directory, '.' + (name === '/' ? '/index.html' : name)))) }
  catch { res.writeHead(404).end() }
})
if (server) await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const base = server ? `http://127.0.0.1:${server.address().port}` : process.env.STUDY_AUDIT_URL || 'https://ycx.lununl.cn'
const siteOrigin = new URL(base).origin
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--no-proxy-server', '--disable-quic'] })
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'Asia/Shanghai' })
const date = toStudyKey()
const words = Object.entries(wordExamples).slice(0, 11).map(([spelling, entry], i) => ({ id: 'test-' + i, spelling, chinese: entry.definitions.join('；'), book_id: 'test-book', active: true, source_order: i }))
const ids = words.map(w => w.id)
const profile = { revision: 1, data: { days: { [date]: { wordPlan: { ids, newIds: ids, target: 55, groups: [], createdAt: new Date().toISOString() } } }, inventory: { phoenix: 1 }, slots: { 0: 'phoenix' }, lights: {}, draws: [], units: [], spelling: {}, courseSessions: {} } }
await context.addInitScript(() => {
  localStorage.setItem('study-helper-session', 'isolated-diagnosis')
  localStorage.setItem('study-growth-session:isolated-diagnosis', JSON.stringify({ token: 'isolated-test', expires_at: '2099-01-01' }))
})
const started = Date.now(), requests = [], errors = [], steps = []
let page
const mark = name => { const value = { name, ms: Date.now() - started }; steps.push(value); console.log(JSON.stringify(value)) }
await context.route('**/*', async route => {
  const req = route.request(), url = new URL(req.url()), rpc = url.pathname.split('/').at(-1)
  if (process.argv.includes('--document-fixture') && url.origin === base && url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: await readFile(`${directory}/index.html`, 'utf8') })
  if (url.origin === siteOrigin) return route.continue()
  if (url.pathname.startsWith('/v1/storages/object/public/media/web-assets/')) return route.continue()
  if (!url.hostname.endsWith('.tcloudbasegateway.com')) return route.abort()
  if (rpc === 'get_study_growth') return route.fulfill({ json: profile })
  if (rpc === 'save_study_growth_secure') { profile.data = req.postDataJSON().p_data; profile.revision++; return route.fulfill({ json: true }) }
  if (rpc === 'get_daily_word_candidates') return route.fulfill({ json: { words, new_ids: ids, review_ids: [], logs: [], review_total: 0 } })
  if (rpc === 'start_daily_word_group') {
    const args = req.postDataJSON()
    const sessionId = 'test-group'
    profile.data.days[date].wordPlan.groups[args.p_group] = sessionId
    const questions = args.p_questions.map(q => ({ id: q.id, wordId: q.word_id, sessionId, position: q.position, options: q.options, correctIndex: q.correct_option, selectedIndex: null, word: words.find(w => w.id === q.word_id) }))
    return route.fulfill({ json: { session: { id: sessionId, date, status: 'open', questions, memoryStates: {} }, growth: profile } })
  }
  if (rpc === 'get_study_room') return route.fulfill({ json: { members: [], messages: [], unread_count: 0 } })
  return route.fulfill({ json: req.headers().accept?.includes('vnd.pgrst.object') ? null : [] })
})
try {
  page = await context.newPage()
  const pending = new Map()
  page.on('request', r => { const item = { path: new URL(r.url()).pathname, start: Date.now() - started, resource: r.resourceType() }; requests.push(item); pending.set(r, item) })
  page.on('requestfinished', r => { const item = pending.get(r); if (item) item.end = Date.now() - started })
  page.on('requestfailed', r => { const item = pending.get(r); if (item) { item.error = r.failure()?.errorText; item.end = Date.now() - started } })
  page.on('pageerror', e => errors.push(e.message))
  await page.goto(base, { waitUntil: 'commit', timeout: 25000 }); mark('document')
  const confirmVisit = page.getByText('确定访问', { exact: true })
  await page.locator('.daily-home').or(confirmVisit).first().waitFor({ timeout: 30000 })
  if (await confirmVisit.isVisible()) { await confirmVisit.click(); mark('confirmed CloudBase default domain') }
  await page.locator('.daily-home').waitFor({ timeout: 30000 }); mark('home')
  await page.locator('.study-entry--words').click(); mark('clicked words')
  await page.locator('.word-plan-start').waitFor({ timeout: 30000 }); mark('word module visible')
  await page.locator('.word-plan-start').waitFor({ state: 'visible' })
  await page.locator('.word-plan-start:not([disabled])').waitFor({ timeout: 20000 }); mark('word plan ready')
  await page.locator('.word-plan-start').click(); mark('clicked start group')
  await page.locator('.word-practice-protected').waitFor({ timeout: 20000 }); mark('question visible')
  await page.screenshot({ path: '.tmp/site-diagnostics/word-startup-question.png', fullPage: true })
} catch (e) { errors.push(e.message.split('\n')[0]); mark('failure'); console.log(JSON.stringify({ failure: errors.at(-1), body: (await page?.locator('body').innerText().catch(() => '')).slice(-1200) })) }
finally {
  const report = { base, steps, requests, errors, threeRequests: requests.filter(r => /collectibles|CollectionRoom|collectionModels|\.glb/.test(r.path)) }
  await writeFile(`.tmp/site-diagnostics/word-startup-${process.argv.includes('--document-fixture') ? 'domestic-assets' : local ? 'local' : 'live'}.json`, JSON.stringify(report, null, 2))
  console.log(JSON.stringify({ base, steps, errors, threeRequests: report.threeRequests, pending: requests.filter(r => r.end == null), assets: requests.filter(r => r.path.includes('/assets/')) }))
  await context.close(); await browser.close(); if (server) await new Promise(resolve => server.close(resolve))
  if (errors.length || !steps.some(step => step.name === 'question visible')) process.exitCode = 1
}
