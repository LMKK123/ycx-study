import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { resolve, extname, sep } from 'node:path'
import { createRequire } from 'node:module'
import { startupEntryOf } from './inline-startup.mjs'

const { chromium } = createRequire(import.meta.url)(process.env.STUDY_PLAYWRIGHT_PATH || 'playwright')
const root = resolve(process.env.STUDY_BUILD_DIRECTORY || 'dist')
const html = await readFile(`${root}/index.html`, 'utf8')
assert(html.includes('native-v2'))
const entry = startupEntryOf(html)
const server = createServer(async (req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname
  const file = resolve(root, '.' + (path === '/' ? '/index.html' : path))
  if (!file.startsWith(root + sep)) return res.writeHead(403).end()
  try { res.setHeader('Content-Type', { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html' }[extname(file)] || 'application/octet-stream'); res.end(await readFile(file)) }
  catch { res.writeHead(404).end() }
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const base = `http://127.0.0.1:${server.address().port}`
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--no-proxy-server'] })
const checks = []
await mkdir('.tmp/site-diagnostics', { recursive: true })
async function context({ signedIn = false, broken = '', databaseHeld = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } })
  await ctx.addInitScript(({ signedIn }) => {
    if (signedIn) {
      localStorage.setItem('study-helper-session', 'isolated-test')
      localStorage.setItem('study-growth-session:isolated-test', JSON.stringify({ token: 'a'.repeat(64), expires_at: '2099-01-01' }))
      localStorage.setItem('study-word-answer-outbox:isolated-test', 'keep-test-record')
    }
    Storage.prototype.setItem = () => { throw new Error('Unexpected Web Storage write') }
    const timeout = window.setTimeout
    window.setTimeout = (fn, delay, ...args) => timeout(fn, delay === 20000 ? 650 : delay === 12000 ? 120 : delay, ...args)
  }, { signedIn })
  const requests = [], errors = [], writes = []
  await ctx.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url())
    requests.push(url.pathname)
    if (url.origin === base) {
      if (broken === 'all' && url.pathname.startsWith('/assets/')) return route.abort()
      if (broken === 'app' && /\/App-.*\.js$/.test(url.pathname)) return
      if (broken === 'css' && /\/App-.*\.css$/.test(url.pathname)) return
      if (broken === 'feature' && /\/CollectionRoom-.*\.js$/.test(url.pathname)) return route.abort()
      return route.continue()
    }
    if (!url.hostname.endsWith('.tcloudbasegateway.com')) return route.abort()
    const rpc = url.pathname.split('/').at(-1)
    if (databaseHeld) return
    if (!url.pathname.includes('/rpc/') && req.method() !== 'GET') writes.push(req.method())
    if (url.pathname.includes('/storages/object/')) {
      assert(req.headers().authorization?.startsWith('Bearer '), 'Uploads retain gateway public authorization')
      assert.equal(req.headers()['x-csrfcode'], 'study-v1.' + 'a'.repeat(64), 'Uploads retain the verified application session')
      return route.fulfill({ json: { Key: 'media/test/example.png', Id: 'isolated-upload' } })
    }
    if (rpc === 'verify_login') return route.fulfill({ json: req.postDataJSON().candidate_password === 'correct' })
    if (rpc === 'check_admin') return route.fulfill({ json: false })
    if (rpc === 'create_growth_session') return route.fulfill({ json: { token: 'a'.repeat(64), expires_at: '2099-01-01' } })
    if (rpc === 'get_study_growth' || rpc === 'get_study_growth_since') return route.fulfill({ json: { revision: 1, data: { days: {}, inventory: {}, slots: {}, lights: {}, draws: [], units: [], spelling: {}, courseSessions: {} } } })
    if (rpc === 'save_study_growth_secure') return route.fulfill({ json: true })
    if (rpc === 'get_study_room') return route.fulfill({ json: { members: [], messages: [], unread_count: 0 } })
    if (rpc === 'get_daily_word_candidates') return route.fulfill({ json: { words: [], reviews: [], newWords: [] } })
    return route.fulfill({ json: req.headers().accept?.includes('vnd.pgrst.object') ? null : [] })
  })
  const page = await ctx.newPage()
  page.on('pageerror', e => errors.push(e.message))
  return { ctx, page, requests, errors, writes }
}
try {
  const cold = await context({ broken: 'all' })
  await cold.page.goto(base)
  await cold.page.getByPlaceholder('请输入账号').fill('isolated-test')
  assert(!cold.requests.some(path => path.startsWith('/assets/')))
  await cold.page.getByPlaceholder('请输入密码').fill('wrong')
  await cold.page.getByRole('button', { name: /开始今天/ }).click()
  await cold.page.getByText('账号或密码不对哦，再试试～', { exact: true }).waitFor()
  assert(!cold.requests.some(path => path.startsWith('/assets/')))
  await cold.page.screenshot({ path: '.tmp/site-diagnostics/resilient-login-mobile.png', fullPage: true })
  await cold.page.getByPlaceholder('请输入密码').fill('correct')
  await cold.page.getByRole('button', { name: /开始今天/ }).click()
  await cold.page.locator('#study-recovery').getByText(/功能文件下载失败/).waitFor()
  assert(await cold.page.getByPlaceholder('请输入账号').isVisible())
  assert(await cold.page.evaluate(() => !!globalThis.__studyIndexedStorageV1.getItem('study-growth-session:isolated-test')))
  await cold.ctx.close()
  checks.push('native login and password validation work with every application script blocked; failed entry remains usable')

  for (const broken of ['app', 'css']) {
    const run = await context({ signedIn: true, broken })
    await run.page.goto(base, { waitUntil: 'domcontentloaded' })
    await run.page.locator('#study-recovery').getByText(/功能文件下载超时/).waitFor()
    assert(await run.page.getByRole('button', { name: '返回登录页', exact: true }).isVisible())
    await run.page.getByRole('button', { name: '返回登录页', exact: true }).click()
    await run.page.getByPlaceholder('请输入账号').waitFor()
    const stored = await run.page.evaluate(() => ({ session: globalThis.__studyIndexedStorageV1.getItem('study-helper-session'), outbox: globalThis.__studyIndexedStorageV1.getItem('study-word-answer-outbox:isolated-test') }))
    assert.equal(stored.session, 'isolated-test'); assert.equal(stored.outbox, 'keep-test-record')
    await run.page.screenshot({ path: `.tmp/site-diagnostics/resilient-${broken}-recovery.png`, fullPage: true })
    await run.ctx.close()
    checks.push(`${broken} stall times out and returns to login without deleting session or pending records`)
  }
  const held = await context({ signedIn: true, databaseHeld: true })
  await held.page.goto(base)
  await held.page.locator('.daily-home').waitFor()
  await held.page.locator('.home-cloud-sync[data-state="error"]').waitFor()
  assert(await held.page.getByRole('button', { name: '重新同步', exact: true }).isVisible())
  await held.ctx.close()
  checks.push('stalled database does not block the home page and produces a retryable sync error')

  const feature = await context({ signedIn: true, broken: 'feature' })
  await feature.page.goto(base)
  await feature.page.locator('.daily-home').waitFor()
  await feature.page.locator('.collection-teaser').click()
  await feature.page.locator('#study-recovery').getByText(/功能文件下载失败/).waitFor()
  assert(await feature.page.getByRole('button', { name: '返回登录页', exact: true }).isVisible())
  assert(await feature.page.evaluate(() => !!globalThis.__studyIndexedStorageV1.getItem('study-growth-session:isolated-test')))
  await feature.ctx.close()
  checks.push('a later feature download failure also exposes recovery and preserves login')

  const healthy = await context({ signedIn: true })
  await healthy.page.goto(base)
  await healthy.page.locator('.daily-home').waitFor()
  await healthy.page.locator('#study-recovery').waitFor({ state: 'hidden' })
  assert(!healthy.requests.some(path => /cloudbaseStorage|cloudbase-cloudbaseStorage/.test(path)))
  const clientPath = healthy.requests.find(path => /\/cloudbase-resilient.*\.js$/.test(path)) || healthy.requests.find(path => /\/cloudbase-[^/]*\.js$/.test(path))
  assert(clientPath)
  const upload = await healthy.page.evaluate(async path => {
    const module = await import(path)
    const db = module.supabase || module.database || Object.values(module).find(value => value?.storage && typeof value.from === 'function')
    const result = await db.storage.from('media').upload('test/example.png', new Blob(['test'], { type: 'image/png' }), { upsert: true })
    return { error: result.error?.message, url: db.storage.from('media').getPublicUrl('test/example.png').data.publicUrl }
  }, clientPath)
  assert(!upload.error, upload.error)
  assert(upload.url.includes('/v1/storages/object/public/media/test/example.png'))
  assert.deepEqual(healthy.errors, [])
  await healthy.page.setViewportSize({ width: 1280, height: 900 })
  await healthy.page.screenshot({ path: '.tmp/site-diagnostics/resilient-home-desktop.png', fullPage: true })
  await healthy.ctx.close()
  checks.push('healthy home shares one React instance; storage loads only on upload and preserves CloudBase media URLs')
  console.log(JSON.stringify({ result: 'PASS', checks }))
  await mkdir('.tmp/resilient-startup-release', {recursive:true})
  await writeFile('.tmp/resilient-startup-release/browser-validation.json', JSON.stringify({ result: 'PASS', checks }, null, 2))
} finally { await browser.close(); await new Promise(resolve => server.close(resolve)) }
