import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFileSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { createServer } from 'vite'
import { browserTestVite } from './browser-test-vite.mjs'
import { applyGrowthChangesModel } from './word-batch-test-model.mjs'
import { validateReaderContent, applyReaderContent } from '../reader/src/content.js'

const require = createRequire(import.meta.url)
const { chromium } = require(process.env.STUDY_PLAYWRIGHT_PATH || 'C:/Users/15899/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright')
const root = resolve('public/raz-reader'), index = JSON.parse(readFileSync(resolve(root, 'library/index.json'), 'utf8'))
const book = JSON.parse(readFileSync(resolve(root, index.books[0].detail), 'utf8'))
const content = { version: 1, bookId: book.id, pages: [
  { pageId: 'p001', segments: [{ hotspotId: book.pages[0].hotspots[0].id, english: 'I love apples.', chinese: '我喜欢苹果。', chunks: [{ english: 'I ', chinese: '我' }, { english: 'love ', chinese: '喜欢' }, { english: 'apples.', chinese: '苹果。' }] }] },
  { pageId: 'p002', segments: [{ hotspotId: book.pages[1].hotspots[0].id, english: 'Today is the first day of school. The children pack their lunches and put on their new shoes. They meet their teachers, read a story, draw pictures, and make new friends. At the end of the day, everyone has something happy to share with their family.', chinese: '今天是开学的第一天。孩子们装好午餐，穿上新鞋。他们见到老师，读故事，画画，还交了新朋友。一天结束时，每个人都有开心的事情想和家人分享。' }] }
] }
assert.deepEqual(validateReaderContent(content, book), [])
assert.equal(applyReaderContent(book, content).pages[0].hotspots[0].chinese, '我喜欢苹果。')
assert.ok(validateReaderContent({ ...content, pages: [null] }, book).length)
assert.ok(validateReaderContent({ ...content, pages: [{ pageId: 'p001', segments: [null] }] }, book).length)
assert.ok(validateReaderContent({ ...content, pages: [{ pageId: 'p001', segments: [{ ...content.pages[0].segments[0], rect: { x: .9, y: .9, w: .2, h: .2 } }] }] }, book).length)
assert.ok(validateReaderContent({ ...content, pages: [{ pageId: 'p001', segments: [{ ...content.pages[0].segments[0], english: 'Wrong text' }] }] }, book).length)

const server = await createServer({ ...browserTestVite('reader-reading'), server: { host: '127.0.0.1', port: 5216, strictPort: true, hmr: false } })
await server.listen()
const base = 'http://127.0.0.1:5216', errors = [], assessments = []
let profile = { revision: 0, data: { days: {} } }, failAssessment = false
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] })
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, permissions: ['microphone'] })
await context.addInitScript(() => {
  window.__vite_plugin_react_preamble_installed__ = true
  window.$RefreshReg$ = () => {}; window.$RefreshSig$ = () => type => type
  localStorage.setItem('study-helper-session', 'reader-test')
  localStorage.setItem('study-growth-session:reader-test', JSON.stringify({ token: 'test-only', expires_at: '2099-01-01' }))
  window.__audioEvents = []; window.__audios = []; window.__streams = []
  window.Audio = class {
    constructor() { window.__audios.push(this); this.paused = true; this.currentTime = 0 }
    set src(value) { this.url = value }
    get src() { return this.url }
    play() { this.paused = false; window.__audioEvents.push(this.url); setTimeout(() => { this.onloadedmetadata?.(); this.onplaying?.() }, 0); return Promise.resolve() }
    pause() { this.paused = true }
    removeAttribute() { this.url = '' }
    load() {}
  }
  const native = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
  navigator.mediaDevices.getUserMedia = async options => {
    if (window.__denyMic) throw new DOMException('Denied', 'NotAllowedError')
    const stream = await native(options); window.__streams.push(stream); return stream
  }
})
await context.route(`${base}/reader-test`, route => route.fulfill({ contentType: 'text/html', body: `<!doctype html><html lang="zh"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module">
import React from '/.tmp/vite-reader-reading/deps/react.js';import ReactDOM from '/.tmp/vite-reader-reading/deps/react-dom_client.js';import Reader from '/src/components/RazReader.jsx';import '/src/index.css';
await (await import('/src/lib/browserStorage.js')).browserStorage.ready();ReactDOM.createRoot(document.getElementById('root')).render(React.createElement(Reader,{username:'reader-test',onClose:()=>{document.body.dataset.closed='yes'}}));</script></body></html>` }))
await context.route('**/raz-reader/content/index.json', route => route.fulfill({ json: { version: 1, books: [book.id] } }))
await context.route(`**/raz-reader/content/${book.id}.json`, route => route.fulfill({ json: content }))
await context.route('https://**/*', route => {
  const request = route.request(), url = new URL(request.url())
  if (url.pathname.includes('/library/')) {
    const relative = url.pathname.slice(url.pathname.indexOf('/library/') + 1)
    return route.fulfill({ path: resolve(root, relative), contentType: relative.endsWith('.json') ? 'application/json' : relative.endsWith('.webp') ? 'image/webp' : 'audio/mpeg' })
  }
  if (url.pathname.endsWith('/study-ise')) {
    const body = request.postDataJSON()
    if (body.action === 'status') return route.fulfill({ json: { ok: true, configured: true } })
    assessments.push(body)
    return route.fulfill({ json: failAssessment ? { ok: false, message: '评分暂时不可用' } : { ok: true, score: 75, category: 'read_sentence', words: [{ text: 'I', score: 95 }, { text: 'love', score: 65 }, { text: 'apples', score: 40 }] } })
  }
  const table = url.pathname.split('/').at(-1)
  if (table === 'get_study_growth' || table === 'get_study_growth_since') return route.fulfill({ json: profile })
  if (table === 'save_study_growth_changes') {
    const body = request.postDataJSON()
    profile = { revision: profile.revision + 1, data: applyGrowthChangesModel(profile.data, body.p_changes) }
    return route.fulfill({ json: true })
  }
  if (table === 'save_study_growth_secure') {
    const body = request.postDataJSON(); profile = { revision: profile.revision + 1, data: body.p_data }; return route.fulfill({ json: true })
  }
  return route.fulfill({ json: [] })
})
const page = await context.newPage()
page.on('pageerror', error => errors.push(error.message))
page.setDefaultTimeout(15000)
mkdirSync('docs/preview', { recursive: true })
try {
  await page.goto(`${base}/reader-test`)
  const frame = page.frameLocator('iframe')
  await frame.locator('.book-grid .book-card').first().click()
  await page.getByLabel('按住录音评分', { exact: true }).waitFor({ state: 'visible' })
  const child = page.frames().find(f => f.url().includes('/raz-reader/index.html'))
  await child.waitForFunction(() => window.__audioEvents.length > 0)
  assert.equal(await frame.getByLabel('选择页码').inputValue(), '0')
  assert.equal(await frame.locator('.playback-bar,.listening-panel,.reading .sidebar:visible').count(), 0)
  assert.equal(await frame.locator('.hotspot.outlined').count(), 1)
  assert.equal(await frame.locator('.reader-chinese').innerText(), '我喜欢苹果。')
  assert.equal(await frame.locator('.reader-english .color-1').count(), 2)
  await frame.getByRole('button', { name: '朗读单词 love', exact: true }).click()
  await page.waitForFunction(() => window.__audioEvents.some(url => url.includes('dict.youdao.com/dictvoice?audio=love&type=2')))
  assert.ok(await child.evaluate(() => window.__audios.every(audio => audio.paused)))
  await frame.locator('.hotspot').click()
  await page.waitForFunction(() => window.__audios.every(audio => audio.paused))

  const hold = page.getByLabel('按住录音评分', { exact: true })
  const record = async () => { await hold.hover(); await page.mouse.down(); await page.waitForTimeout(1100); await page.mouse.up() }
  await record()
  await page.getByLabel('本次朗读评分').waitFor()
  assert.equal(assessments.at(-1).text, 'I love apples.')
  assert.equal(assessments.at(-1).sampleRate, 16000)
  await frame.locator('.score-good').waitFor()
  assert.equal(await frame.locator('.score-fair').innerText(), 'love')
  assert.equal(await frame.locator('.score-poor').innerText(), 'apples')
  await page.getByText('评分已保存，可在家长管理中查看').waitFor()
  const records = Object.values(profile.data.days).flatMap(day => Object.values(day.pronunciationRecords || {}))
  assert.equal(records.length, 1); assert.equal(records[0].source, 'picture_book')

  for (const size of [{ width: 320, height: 568 }, { width: 375, height: 667 }, { width: 390, height: 844 }, { width: 1440, height: 900 }]) {
    await page.setViewportSize(size)
    await frame.getByLabel('下一页', { exact: true }).click()
    await child.waitForFunction(() => !document.querySelector('.score-good'))
    for (const selector of ['.page-paper', '.page-navigation', '.reader-text-panel']) {
      const box = await frame.locator(selector).boundingBox()
      const iframeBox = await page.locator('iframe').boundingBox()
      assert.ok(box.height > 0 && box.y >= iframeBox.y && box.y + box.height <= iframeBox.y + iframeBox.height + 1, `${selector} visible at ${size.width}`)
    }
    assert.ok(await child.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight))
    assert.ok(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight))
    const mic = await hold.boundingBox(); assert.ok(mic.y + mic.height <= size.height)
    const text = await frame.locator('.reader-text-panel').evaluate(el => ({ height: el.clientHeight, content: el.scrollHeight }))
    assert.ok(text.content <= text.height + 1, `all bilingual text visible at ${size.width}: ${JSON.stringify(text)}`)
    await page.screenshot({ path: `docs/preview/reader-recording-${size.width}.png` })
    await frame.getByLabel('上一页', { exact: true }).click()
  }
  const count = assessments.length
  await hold.hover(); await page.mouse.down(); await page.waitForTimeout(800)
  await child.evaluate(() => document.querySelector('[aria-label="下一页"]').click())
  await page.mouse.up()
  await page.waitForTimeout(300)
  assert.equal(assessments.length, count, 'page change cancels recording')
  assert.ok(await page.evaluate(() => window.__streams.every(stream => stream.getTracks().every(track => track.readyState === 'ended'))))
  await frame.getByLabel('选择页码').selectOption('2')
  assert.ok((await child.evaluate(() => window.__audioEvents.length)) > 3, 'page changes autoplay')
  await frame.getByLabel('选择页码').selectOption('0')
  failAssessment = true
  await record()
  await page.getByText('评分暂时不可用', { exact: true }).waitFor()
  assert.equal(await page.getByLabel('本次朗读评分').count(), 0)
  failAssessment = false
  await page.evaluate(() => { window.__denyMic = true })
  await record()
  await page.getByText('麦克风权限被拒绝，请在浏览器中允许麦克风后重试').waitFor()
  await page.getByRole('button', { name: '‹ 返回书架', exact: true }).click()
  await frame.locator('.book-grid').waitFor()
  assert.equal(await page.locator('.raz-reader-recording').count(), 0)
  await frame.locator('.book-grid .book-card').nth(1).click()
  await page.getByText('本页待补充英文文本，补齐后即可录音评分').waitFor()
  assert.ok(await frame.locator('.hotspot').evaluate(el => parseFloat(el.style.width) > 80), 'legacy speaker hit area expanded')
  assert.equal(assessments.length, count + 1)
  assert.deepEqual(errors, [])
  console.log('PASS: first-page and page-turn autoplay; enlarged hotspots; shared dictionary audio; real microphone/PCM flow with mocked scoring and saved records; bilingual/score colors; 320/375/390/1440 viewport fit; cancellation, permission and scoring errors; missing content placeholder. No live API writes.')
} catch (error) {
  await page.screenshot({ path: 'docs/preview/reader-recording-failure.png' })
  console.log('Runtime errors:', errors)
  throw error
} finally { await browser.close(); await server.close() }
