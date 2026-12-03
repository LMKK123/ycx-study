import {protectHtml,sharedSecurityHeaders} from './security-policy.mjs'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFile, writeFile } from 'node:fs/promises'
const { chromium } = createRequire(import.meta.url)(process.env.STUDY_PLAYWRIGHT_PATH || 'playwright')
const manifest = JSON.parse(await readFile('.tmp/cos-fullsite/manifest.json', 'utf8'))
const library = JSON.parse(await readFile('.tmp/cos-reader/verified.json', 'utf8'))
const index = await (await fetch(library.baseUrl + 'library/index.json')).json()
const book = index.books.find(book => book.title === 'First Strawberry') || index.books.find(book => book.pageCount > 4)
assert(book)
const html = protectHtml(await readFile('.tmp/security-hardening/release/index.html', 'utf8'))
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--no-proxy-server', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, timezoneId: 'Asia/Shanghai' })
const user = 'cos-validation', key = `raz-react-progress-v2:${user}`
await context.addInitScript(() => {
  const NativeAudio = window.Audio
  window.__mediaAudios = []
  window.Audio = class extends NativeAudio { constructor(...args) { super(...args); window.__mediaAudios.push(this) } }
})
await context.addInitScript(({ user, key, book }) => {
  if (location.origin !== 'https://ycx.lununl.cn') return
  localStorage.setItem('study-helper-session', user)
  localStorage.setItem(`study-growth-session:${user}`, JSON.stringify({ token: 'isolated-test', expires_at: '2099-01-01' }))
  if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ pages: { [book.id]: 2 }, lastBook: book.id, speed: 1, updatedAt: Date.now() }))
}, { user, key, book })
let profile = { revision: 1, data: { days: {}, inventory: { phoenix: 1 }, slots: { 0: 'phoenix' }, lights: {}, draws: [], units: [], spelling: {}, courseSessions: {} } }
const urls = [], errors = [], responses = []; await context.addInitScript(()=>{window.__cspViolations=[];document.addEventListener('securitypolicyviolation',e=>window.__cspViolations.push({directive:e.effectiveDirective,blocked:e.blockedURI}))})
await context.route('**/*', async route => {
  const request = route.request(), url = new URL(request.url()), name = url.pathname.split('/').at(-1)
  urls.push(url.href)
  if (url.origin === 'https://ycx.lununl.cn') {
    if (request.isNavigationRequest()) return route.fulfill({ contentType: 'text/html', headers:sharedSecurityHeaders, body: html })
    return route.abort()
  }
  if (url.origin === manifest.host || url.pathname.startsWith('/v1/storages/object/public/')) return route.continue()
  if (!url.hostname.endsWith('.tcloudbasegateway.com')) return route.abort()
  if (name === 'get_study_growth') return route.fulfill({ json: profile })
  if (name === 'save_study_growth_secure') { profile = { revision: profile.revision + 1, data: request.postDataJSON().p_data }; return route.fulfill({ json: true }) }
  if (name === 'get_daily_word_candidates') return route.fulfill({ json: { words: [], new_ids: [], review_ids: [], logs: [] } })
  if (name === 'get_study_room') return route.fulfill({ json: { members: [], messages: [], unread_count: 0 } })
  return route.fulfill({ json: request.headers().accept?.includes('vnd.pgrst.object') ? null : [] })
})
const page = await context.newPage()
page.on('pageerror', e => errors.push(e.message))
page.on('response', r => { if (r.status() >= 400) responses.push({ url: r.url(), status: r.status() }) })
try {
  await page.goto('https://ycx.lununl.cn/__cos-fullsite-validation')
  await page.locator('.daily-home').waitFor({ timeout: 30000 })
  await page.locator('.study-entry--reader').click()
  const frame = page.frameLocator('iframe[title="RAZ 绘本点读"]')
  const confirm = frame.getByText('确定访问', { exact: true })
  await frame.locator('.book-grid .book-card').first().or(confirm).first().waitFor({ timeout: 30000 })
  if (await confirm.isVisible()) await confirm.click()
  await frame.getByRole('button', { name: `阅读 ${book.title}`, exact: true }).last().click()
  await frame.getByLabel('选择页码').waitFor({ timeout: 30000 })
  assert.equal(await frame.getByLabel('选择页码').inputValue(), '2', 'Existing reading page must cross the new iframe origin')
  await frame.locator('.page-image').evaluate(img => img.decode())
  await frame.getByLabel('选择页码').selectOption('3')
  await page.waitForFunction(({ key, id }) => JSON.parse(localStorage.getItem(key)).pages[id] === 3, { key, id: book.id })
  await frame.locator('.page-image').evaluate(img => img.decode())
  await frame.locator('.hotspot').first().click()
  const readerFrame = page.frames().find(frame => frame !== page.mainFrame() && frame.url().includes('/raz-reader/index.html'))
  await readerFrame.waitForFunction(() => window.__mediaAudios.some(audio => audio.currentTime > 0 && Number.isFinite(audio.duration)), { timeout: 15000 })
  await readerFrame.evaluate(() => window.__mediaAudios.forEach(audio => audio.pause()))
  const before = await page.evaluate(key => localStorage.getItem(key), key)
  await page.evaluate(({ key, host }) => window.dispatchEvent(new MessageEvent('message', { origin: host, source: window, data: { type: 'study-reader-progress', profile: 'cos-validation', value: JSON.stringify({ pages: { injected: 99 } }) } })), { key, host: manifest.host })
  assert.equal(await page.evaluate(key => localStorage.getItem(key), key), before, 'Forged messages cannot overwrite reading progress')
  await page.screenshot({ path: '.tmp/security-audit-20261025/csp-reader.png', fullPage: true })
  await page.getByRole('button', { name: '‹ 返回学习首页', exact: true }).click()
  await page.locator('.daily-home').waitFor()
  await page.locator('.collection-teaser').click()
  await page.locator('.room-viewport').waitFor({ timeout: 30000 })
  await page.waitForRequest(r => r.url().includes('/collectibles/tactical-caterpillar-original-v2.glb'), { timeout: 30000 }).catch(() => {
    assert(urls.some(url => url.includes('/collectibles/tactical-caterpillar-original-v2.glb')), 'Model must be requested from COS')
  })
  assert(urls.filter(url => url.includes('/collectibles/')).every(url => url.startsWith(manifest.baseUrl)))
  assert(!urls.some(url => url.startsWith('https://ycx.lununl.cn/assets/') || url.startsWith('https://ycx.lununl.cn/collectibles/') || url.startsWith('https://ycx.lununl.cn/raz-reader/')))
  await page.getByRole('button', { name: /返回学习/ }).first().click()
  await page.locator('.daily-home').waitFor()
  const downloadPromise = page.waitForEvent('download')
  await page.evaluate(url => { const a = document.createElement('a'); a.href = url; a.download = 'questions.example.json'; document.body.append(a); a.click(); a.remove() }, new URL('exercise-templates/questions.example.json', manifest.baseUrl).href)
  const download = await downloadPromise
  assert.equal(download.suggestedFilename(), 'questions.example.json')
  assert.equal(await download.failure(), null)
  assert.deepEqual(errors, []);assert.deepEqual(await page.evaluate(()=>window.__cspViolations),[], 'CSP must permit reader, audio, collections and download')
  assert.deepEqual(responses.filter(r => !(r.status === 404 && r.url.includes('/raz-reader/index.html'))), [])
  const report = { result: 'PASS', checks: ['cross-origin reading progress restored', 'page image decoded', 'original audio played', 'page changes mirrored to original site storage', 'forged message rejected', 'collection/model use COS', 'template download', 'no Cloudflare asset requests'], requests: urls.length }
  await writeFile('.tmp/security-audit-20261025/csp-integration.json', JSON.stringify(report, null, 2))
  console.log(JSON.stringify(report))
} catch (error) {
  console.error(JSON.stringify({ error: error.message, pageErrors: errors, responses, body: (await page.locator('body').innerText().catch(() => '')).slice(-1000), requests: urls.slice(-12) }))
  throw error
} finally { await context.close(); await browser.close() }

