import assert from 'node:assert/strict'
import { readFileSync, mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { preview } from 'vite'

const require = createRequire(import.meta.url)
const { chromium } = require(process.env.STUDY_PLAYWRIGHT_PATH || 'playwright')
const directory = resolve(process.env.STUDY_BUILD_DIRECTORY || 'dist')
const server = await preview({ build: { outDir: directory }, preview: { host: '127.0.0.1', port: 5189, strictPort: true } })
const base = 'http://127.0.0.1:5189'
const html = readFileSync(resolve(directory, 'index.html'), 'utf8')
const embedded = html.includes('data-study-startup="embedded-v1"')
const entry = html.match(/<script type="module"[^>]+src="([^"]+)"/)?.[1] || html.match(/var p=("[^"]+")/)[1].slice(1, -1)
const disableImportMaps = () => {
  const supports = HTMLScriptElement.supports?.bind(HTMLScriptElement)
  HTMLScriptElement.supports = type => type === 'importmap' ? false : supports?.(type) || false
}
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const shots = new URL('../docs/preview/', import.meta.url)
mkdirSync(shots, { recursive: true })

try {
  // A first visit must render without any cloud service, feature chunk or CSS
  // download, even when those requests fail on the new computer's network.
  const cold = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  const requests = [], errors = []
  await cold.route('**/*', route => {
    const url = new URL(route.request().url())
    requests.push(url.href)
    if (url.origin !== base || (url.pathname.startsWith('/assets/') && url.pathname !== entry)) return route.abort()
    return route.continue()
  })
  const page = await cold.newPage()
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(base)
  await page.getByPlaceholder('请输入账号').waitFor()
  await page.getByPlaceholder('请输入密码').fill('first-visit')
  assert.equal(await page.locator('.login-shell').evaluate(el => getComputedStyle(el).display), 'grid')
  assert.deepEqual(requests.filter(url => url.includes('/assets/')), embedded ? [] : [base + entry])
  assert(!requests.some(url => /supabase|jsdelivr/.test(url)))
  assert.deepEqual(errors, [])
  await page.screenshot({ path: fileURLToPath(new URL('login-startup-desktop.png', shots)), fullPage: true })
  await page.setViewportSize({ width: 390, height: 844 })
  assert(await page.getByRole('button', { name: /开始今天/ }).isVisible())
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.screenshot({ path: fileURLToPath(new URL('login-startup-mobile.png', shots)), fullPage: true })
  await cold.close()
  console.log(`PASS: fresh desktop/mobile login, ${embedded ? 'zero' : 'one'} script downloads, no cloud or feature requests.`)

  const legacy = await browser.newContext()
  await legacy.addInitScript(disableImportMaps)
  const legacyPage = await legacy.newPage()
  await legacyPage.goto(base)
  await legacyPage.getByPlaceholder('请输入账号').waitFor()
  await legacy.close()
  console.log('PASS: browsers without import maps retain the working external module.')

  const missing = await browser.newContext()
  await missing.addInitScript(disableImportMaps)
  await missing.route(base + entry, route => route.abort())
  const failedPage = await missing.newPage()
  await failedPage.goto(base)
  await failedPage.getByText('页面资源加载失败，请检查网络后刷新重试。').waitFor()
  assert(await failedPage.getByRole('button', { name: '刷新重试' }).isVisible())
  await missing.close()
  console.log('PASS: missing entry script leaves a useful page with a retry button.')

  const slow = await browser.newContext()
  await slow.addInitScript(disableImportMaps)
  await slow.addInitScript(() => {
    const original = window.setTimeout
    window.setTimeout = (fn, delay, ...args) => original(fn, delay === 15000 ? 30 : delay, ...args)
  })
  let held
  await slow.route(base + entry, route => { held = route })
  const slowPage = await slow.newPage()
  await slowPage.goto(base, { waitUntil: 'commit' })
  await slowPage.getByText('网络连接较慢，仍在加载。可以继续等待，或刷新重试。').waitFor()
  assert(await slowPage.getByRole('button', { name: '刷新重试' }).isVisible())
  await held.continue()
  await slowPage.getByPlaceholder('请输入账号').waitFor()
  await slow.close()
  console.log('PASS: stalled entry shows the slow-network notice and recovers when it arrives.')

  const chunkFailure = await browser.newContext()
  await chunkFailure.addInitScript(() => {
    localStorage.setItem('study-helper-session', 'startup-test')
    localStorage.setItem('study-growth-session:startup-test', JSON.stringify({ token: 'test', expires_at: '2099-01-01' }))
  })
  await chunkFailure.route('**/assets/App-*.js', route => route.abort())
  const chunkPage = await chunkFailure.newPage()
  await chunkPage.goto(base)
  await chunkPage.getByRole('alert').filter({ hasText: '页面暂时没能打开' }).waitFor()
  assert(await chunkPage.getByRole('button', { name: '刷新重试' }).isVisible())
  assert(await chunkPage.evaluate(() => !!localStorage.getItem('study-growth-session:startup-test')))
  await chunkFailure.close()
  console.log('PASS: failed authenticated chunk shows retry and preserves the verified session.')
} finally {
  await browser.close()
  await new Promise(resolve => server.httpServer.close(resolve))
}
