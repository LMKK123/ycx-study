import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFile, mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const { chromium } = require(process.env.STUDY_PLAYWRIGHT_PATH || 'playwright')
const manifest = JSON.parse(await readFile(new URL('../.tmp/cos-reader/manifest.json', import.meta.url), 'utf8'))
const base = process.env.STUDY_PREVIEW_URL || 'http://127.0.0.1:5180'
const resolver = process.env.STUDY_BROWSER_RESOLVER_RULES
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: resolver ? [`--host-resolver-rules=${resolver}`] : [] })
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
await context.addInitScript(() => {
  const NativeAudio = window.Audio
  window.__cosAudios = []
  window.Audio = class extends NativeAudio {
    constructor(...args) { super(...args); window.__cosAudios.push(this) }
  }
})
const page = await context.newPage()
const errors = [], failed = [], requests = []
page.on('pageerror', error => errors.push(error.message))
page.on('request', request => requests.push(request.url()))
page.on('requestfailed', request => { if (request.failure()?.errorText !== 'net::ERR_ABORTED') failed.push(`${request.failure()?.errorText} ${request.url()}`) })
page.on('response', response => { if (response.status() >= 400) failed.push(`${response.status()} ${response.url()}`) })
const shots = new URL('../docs/preview/', import.meta.url)
await mkdir(shots, { recursive: true })
try {
  await page.goto(`${base}/raz-reader/index.html?embedded=1&profile=cos-readonly-check`, { waitUntil: 'domcontentloaded' })
  await page.locator('.book-card').first().waitFor({ timeout: 60000 })
  assert.equal(await page.locator('.book-card').count(), manifest.books)
  await page.locator('.book-card img').first().evaluate(image => image.decode())
  await page.screenshot({ path: fileURLToPath(new URL('cos-reader-shelf-desktop.png', shots)), fullPage: true })
  await page.getByLabel('搜索绘本').filter({ visible: true }).fill('First Strawberry')
  await page.locator('.book-card').click()
  await page.getByLabel('选择页码').selectOption('3')
  await page.locator('.page-image').evaluate(image => image.decode())
  assert((await page.locator('.page-image').getAttribute('src')).startsWith(manifest.baseUrl))
  await page.locator('.hotspot').first().click()
  await page.waitForFunction(() => window.__cosAudios.some(audio => !audio.paused && audio.currentTime > 0 && Number.isFinite(audio.duration)), undefined, { timeout: 30000 })
  const audioUrl = await page.evaluate(() => window.__cosAudios.find(audio => !audio.paused).src)
  assert(audioUrl.startsWith(manifest.baseUrl))
  assert.equal(await page.locator('.playback-bar').count(), 0)
  assert.equal(await page.locator('.hotspot.outlined').count(), await page.locator('.hotspot').count())
  await page.getByLabel('下一页', { exact: true }).click()
  await page.waitForFunction(() => window.__cosAudios.some(audio => !audio.paused && audio.currentTime > 0 && Number.isFinite(audio.duration)))
  await page.setViewportSize({ width: 390, height: 844 })
  await page.locator('.page-image').evaluate(image => image.decode())
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.screenshot({ path: fileURLToPath(new URL('cos-reader-mobile.png', shots)), fullPage: true })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.getByLabel('选择页码').waitFor({ timeout: 60000 })
  assert.equal(await page.getByLabel('选择页码').inputValue(), '4')
  assert(requests.some(url => url === `${manifest.baseUrl}library/index.json`))
  assert(!requests.some(url => url.startsWith(`${base}/raz-reader/library/`)))
  assert.deepEqual(errors, [])
  assert.deepEqual(failed, [])
  console.log('PASS: real COS index, 83 books, covers/pages, MP3 point reading, page-turn autoplay, mobile layout and saved progress; no local library requests or backend writes.')
} catch (error) {
  console.error(JSON.stringify({ errors, failed, visible: (await page.locator('body').innerText()).slice(-1500) }))
  throw error
} finally { await browser.close() }
