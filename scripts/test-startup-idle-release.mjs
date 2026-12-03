import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { resolve, extname } from 'node:path'

const { chromium } = createRequire(import.meta.url)(process.env.STUDY_PLAYWRIGHT_PATH || 'playwright')
const root = resolve(process.env.STUDY_BUILD_DIRECTORY || '.tmp/startup-idle-release/dist')
const origin = process.env.STUDY_RELEASE_ORIGIN
const server = origin ? null : createServer(async (req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname
  let file = resolve(root, '.' + (path === '/' ? '/index.html' : path))
  if (!file.startsWith(root + '\\') && !file.startsWith(root + '/')) { res.writeHead(403).end(); return }
  try {
    const bytes = await readFile(file)
    res.setHeader('Content-Type', { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html' }[extname(file)] || 'application/octet-stream')
    res.end(bytes)
  } catch { res.writeHead(404).end() }
})
if (server) await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const base = origin || `http://127.0.0.1:${server.address().port}`
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--no-proxy-server'] })
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'Asia/Shanghai' })
const errors = [], cloud = [], consoleErrors = [], failures = [], firstAssets = []
let page
let valid = false
const profile = { revision: 1, data: { days: {}, inventory: {}, slots: {}, lights: {}, draws: [], units: [], spelling: {}, courseSessions: {} } }
await context.route('https://**/*', async route => {
  const req = route.request(), url = new URL(req.url())
  if (url.origin === base) return route.continue()
  if (!url.hostname.endsWith('.tcloudbasegateway.com')) return route.abort()
  cloud.push({ method: req.method(), name: url.pathname.split('/').at(-1) })
  const name = cloud.at(-1).name
  if (name === 'verify_login') return route.fulfill({ json: valid })
  if (name === 'check_admin') return route.fulfill({ json: false })
  if (name === 'create_growth_session') return route.fulfill({ json: { token: 'isolated-test', expires_at: '2099-01-01' } })
  if (name === 'get_study_growth') return route.fulfill({ json: profile })
  if (name === 'save_study_growth_secure') {
    const body = req.postDataJSON(); profile.revision++; profile.data = body.p_data
    return route.fulfill({ json: true })
  }
  if (name === 'get_study_room') return route.fulfill({ json: { members: [], messages: [], unread_count: 0 } })
  if (name === 'get_daily_word_candidates') return route.fulfill({ json: { words: [], reviews: [], newWords: [] } })
  return route.fulfill({ json: req.headers().accept?.includes('vnd.pgrst.object') ? null : [] })
})
try {
  page = await context.newPage()
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 1500)) })
  page.on('requestfailed', r => failures.push({ url: r.url(), error: r.failure()?.errorText }))
  page.on('request', r => { if (!cloud.length && new URL(r.url()).pathname.startsWith('/assets/')) firstAssets.push(r.url()) })
  await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 30000 })
  await page.getByPlaceholder('请输入账号').fill('isolated-test')
  assert.deepEqual(firstAssets, [], 'First visit must not download a separate startup script')
  await page.getByPlaceholder('请输入密码').fill('test-password')
  await page.getByRole('button', { name: /开始今天/ }).click()
  await page.getByText('账号或密码不对哦，再试试～', { exact: true }).waitFor()
  valid = true
  await page.getByRole('button', { name: /开始今天/ }).click()
  await page.locator('.daily-home, .startup-card[role="alert"]').waitFor({ timeout: 30000 })
  assert(await page.locator('.daily-home').count(), 'Home failed: ' + consoleErrors.join('; '))
  await page.locator('.home-cloud-sync[data-state="synced"]').waitFor({ timeout: 15000 })
  assert.deepEqual(errors, [], 'Embedded and feature modules must share one React instance')
  assert(cloud.some(r => r.name === 'get_study_room'))
  assert(cloud.some(r => r.name === 'get_study_growth'))
  await page.screenshot({ path: '.tmp/site-diagnostics/optimized-mobile-home.png', fullPage: true })
  await page.reload()
  await page.locator('.daily-home').waitFor({ timeout: 30000 })
  assert.deepEqual(errors, [])
  console.log(JSON.stringify({ result: 'PASS', origin: base, checks: ['invalid credentials', 'login', 'lazy modules share React', 'cloud synchronization', 'mobile layout', 'session reload'], mockRequests: cloud.length, pageErrors: errors }))
} catch (error) {
  console.error(JSON.stringify({ error: error.message, pageErrors: errors, consoleErrors, failures, cloud, body: await page?.locator('body').innerText().catch(() => '') }))
  await page?.screenshot({ path: '.tmp/site-diagnostics/optimized-failure.png', fullPage: true })
  throw error
} finally { await context.close(); await browser.close(); if (server) await new Promise(resolve => server.close(resolve)) }
