import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFile, mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const { chromium } = require(process.env.STUDY_PLAYWRIGHT_PATH || 'playwright')
const probe = JSON.parse(await readFile(new URL('../.tmp/cloudbase-migration/probe-config.json', import.meta.url), 'utf8'))
const base = process.env.STUDY_CLOUDBASE_URL || 'http://127.0.0.1:5175'
const resolverRules = process.env.STUDY_BROWSER_RESOLVER_RULES
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: resolverRules ? [`--host-resolver-rules=${resolverRules}`] : [] })
const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, timezoneId: 'Asia/Shanghai' })
await context.addInitScript(() => {
  const NativeAudio = window.Audio
  window.__testAudios = []
  window.Audio = class extends NativeAudio {
    constructor(...args) { super(...args); window.__testAudios.push(this) }
  }
})
const page = await context.newPage()
const errors = [], requests = [], apiStatuses = [], networkFailures = [], consoleErrors = []
page.on('pageerror', error => errors.push(error.message))
page.on('request', request => requests.push(request.url()))
page.on('requestfailed', request => networkFailures.push({ url: request.url(), error: request.failure()?.errorText }))
page.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text().slice(0,1000)) })
page.on('response', response => {
  if (response.url().includes('.api.tcloudbasegateway.com/')) apiStatuses.push({ path: new URL(response.url()).pathname, status: response.status() })
})
try {
  await page.goto(base, { waitUntil: 'domcontentloaded' })
  const confirmVisit = page.getByText('确定访问', { exact: true })
  await page.getByPlaceholder('请输入账号').or(confirmVisit).first().waitFor({ timeout: 30000 })
  if (await confirmVisit.isVisible()) {
    await confirmVisit.click()
    await page.getByPlaceholder('请输入账号').waitFor({ timeout: 30000 })
  }
  await page.getByPlaceholder('请输入账号').fill(probe.user)
  await page.getByPlaceholder('请输入密码').fill(probe.password)
  await page.getByRole('button', { name: /开始今天的派对/ }).click()
  await page.getByRole('heading', { name: '今天，也向前一小步。' }).waitFor({ timeout: 60000 })
  await page.getByText('学习记录已同步', { exact: true }).waitFor({ timeout: 60000 })
  await page.getByRole('button', { name: '退出', exact: true }).waitFor()
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.getByRole('heading', { name: '今天，也向前一小步。' }).waitFor({ timeout: 60000 })
  assert(requests.some(url => url.includes('.api.tcloudbasegateway.com/v1/rdb/rest/rpc/verify_login')))
  assert(requests.some(url => url.includes('.api.tcloudbasegateway.com/v1/rdb/rest/rpc/get_study_growth')))
  assert(!requests.some(url => /\.supabase\.(co|in)(?:\/|$)/.test(new URL(url).hostname + '/')), 'Application data requests must use CloudBase')
  assert.deepEqual(errors, [])
  const shots = new URL('../docs/preview/', import.meta.url)
  await mkdir(shots, { recursive: true })
  await page.screenshot({ path: fileURLToPath(new URL('cloudbase-home-desktop.png', shots)), fullPage: true })
  await page.setViewportSize({ width: 390, height: 844 })
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.screenshot({ path: fileURLToPath(new URL('cloudbase-home-mobile.png', shots)), fullPage: true })
  await page.locator('.study-entry--reader').click()
  const frame = page.frameLocator('iframe[title="RAZ 绘本点读"]')
  await frame.locator('.book-grid .book-card').first().waitFor({ timeout: 30000 })
  assert.equal(await frame.locator('.book-grid .book-card').count(), 83)
  await frame.locator('input[aria-label="搜索绘本"]:visible').fill('First Strawberry')
  await frame.locator('.book-grid .book-card').click()
  await frame.getByLabel('选择页码').selectOption('3')
  await frame.locator('.page-image').evaluate(img => img.decode())
  await frame.locator('.hotspot').first().click()
  const readerFrame = page.frames().find(f => f !== page.mainFrame() && new URL(f.url()).pathname.startsWith('/raz-reader/'))
  await readerFrame.waitForFunction(() => window.__testAudios.some(a => !a.paused && a.currentTime > 0 && Number.isFinite(a.duration)))
  await page.screenshot({ path: fileURLToPath(new URL('cloudbase-reader-mobile.png', shots)), fullPage: true })
  assert.deepEqual(errors, [])
  assert(!apiStatuses.some(response => response.status >= 400), 'CloudBase API responses must succeed')
  console.log('PASS: real browser login, reload persistence, completed cloud sync, desktop/mobile home, 83-book reader, image decode/audio playback, CloudBase-only requests and no page errors.')
} catch (error) {
  const shots = new URL('../docs/preview/', import.meta.url)
  await mkdir(shots, { recursive: true })
  await page.screenshot({ path: fileURLToPath(new URL('cloudbase-browser-failure.png', shots)), fullPage: true })
  console.error(JSON.stringify({ errors, apiStatuses, networkFailures, consoleErrors, visibleStatus: (await page.locator('body').innerText()).slice(-800) }))
  throw error
} finally {
  await context.close()
  await browser.close()
}
