import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { createServer } from 'vite'
import { browserTestVite } from './browser-test-vite.mjs'
import { mkdirSync, readFileSync } from 'node:fs'
import { toStudyKey } from '../src/utils/date.js'
import { EXERCISE_TYPE_EXAMPLES, parseExerciseInput, validateExerciseRows } from '../src/lib/exerciseImport.js'
import { encodeExerciseContent } from '../src/lib/exerciseTypes.js'
import { applyGrowthChangesModel } from './word-batch-test-model.mjs'
const require = createRequire(import.meta.url)
const manifest = process.env.STUDY_RELEASE_MANIFEST ? JSON.parse(readFileSync(process.env.STUDY_RELEASE_MANIFEST, 'utf8')) : null
const { chromium } = require(process.env.STUDY_PLAYWRIGHT_PATH || 'C:/Users/15899/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright')
const port = Number(process.env.STUDY_RECORDING_TEST_PORT || 5199)
const server = await createServer({ ...browserTestVite('recording'), server: { host: '127.0.0.1', port, strictPort: true, watch: { ignored: ['**/public/raz-reader/**', '**/dist*/**', '**/.tmp/**'] } } })
await server.listen()
const base = `http://127.0.0.1:${port}`, date = toStudyKey(), now = new Date().toISOString(), user = 'framework-test'
const types = ['recording', 'recording']
const questions = types.map((type, i) => ({ ...validateExerciseRows(parseExerciseInput(EXERCISE_TYPE_EXAMPLES[type]))[0], stem: i ? '请单独跟读单词：rain（雨）。' : '请跟读句子：I eat an apple.', readAloud: { segments: [{ key: 'target', text: i ? 'rain' : 'I eat an apple.', lang: 'en-US' }] }, autoPlay: ['target'], id: `q${i}`, setId: 'm1' }))
const db = {
 exercise_sets: [{ id: 'm1', user_id: user, name: '今日英语练习 | ai 发音 + 词组', active: true, created_at: now }, { id: 'm2', user_id: user, name: '一般现在时', active: true, created_at: now }],
 exercise_questions: questions.map((q, i) => ({ ...encodeExerciseContent(q), id: q.id, set_id: q.setId, user_id: user, stem: q.stem, explanation: q.explanation, source_order: i, active: true, created_at: now })),
 exercise_study_cards: [], exercise_attempts: [], exercise_daily_records: [], exercise_daily_reviews: []
}
let profile = null, assessmentScore = 75, failScore = false, assessments = []
const browser = await chromium.launch({ channel: process.env.STUDY_BROWSER_CHANNEL || 'msedge', headless: true, args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] })
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'Asia/Shanghai', permissions: ['microphone'] })
await context.addInitScript(user => {
 window.__vite_plugin_react_preamble_installed__ = true
 window.$RefreshReg$ = () => {}
 window.$RefreshSig$ = () => type => type
 window.__exerciseAudioUrls = []
 window.Audio = class {
  constructor(url) { if (url) this.src = url }
  set src(url) { this.url = url; if (url) window.__exerciseAudioUrls.push(url) }
  get src() { return this.url }
  play() {
   const playing = this.onplaying, ended = this.onended, error = this.onerror
   setTimeout(() => playing?.(), 0)
   if (window.__failWordAudio) setTimeout(() => error?.(), 5)
   else if (!window.__holdWordAudio) setTimeout(() => ended?.(), 15)
   return Promise.resolve()
  }
  pause() { window.__audioPauses = (window.__audioPauses || 0) + 1 }
  removeAttribute() {}
  load() {}
 }
 localStorage.setItem('study-helper-session', user)
 localStorage.setItem(`study-growth-session:${user}`, JSON.stringify({ token: 'test-only', expires_at: '2099-01-01' }))
}, user)
await context.route('https://**/*', async route => {
  const request = route.request(), url = new URL(request.url())
  if (manifest && url.href.startsWith(manifest.baseUrl)) {
    const key = url.href.slice(manifest.baseUrl.length)
    const file = manifest.files.find(f => f.key === key)
    assert(file, key)
    let body = readFileSync(manifest.release + '/' + key)
    if (key === 'assets/index-CPayKPxF.js') body = Buffer.from(body.toString() + '\nexport{we as __testReactDOM};')
    return route.fulfill({ body, contentType: file.contentType, headers: { 'Access-Control-Allow-Origin': '*' } })
  }
  if (url.pathname === '/v1/functions/study-ise') {
    const body = request.postDataJSON()
    assessments.push(body)
    if (failScore) return route.fulfill({ json: { ok: false, message: '评分暂时不可用' } })
    return route.fulfill({ json: { ok: true, score: assessmentScore, category: body.text === 'rain' ? 'read_word' : 'read_sentence', words: body.text === 'rain' ? [{ text: 'rain', score: 90 }] : [{ text: 'I', score: 95 }, { text: 'eat', score: 40 }, { text: 'an', score: 65 }, { text: 'apple', score: 90 }] } })
  }
  if (!url.pathname.startsWith('/v1/rdb/rest/')) return route.abort()
  const table = url.pathname.split('/').at(-1)
  if (table === 'verify_login') return route.fulfill({ json: true })
  if (table === 'get_study_growth' || table === 'get_study_growth_since') return route.fulfill({ json: profile })
  if (table === 'save_study_growth_changes') {
    const body = request.postDataJSON()
    if ((profile?.revision || 0) !== body.p_revision) return route.fulfill({ json: false })
    profile = { revision: body.p_revision + 1, data: applyGrowthChangesModel(profile?.data || {}, body.p_changes) }
    return route.fulfill({ json: true })
  }
  if (table === 'save_study_growth_secure') {
    const body = request.postDataJSON()
    if ((profile?.revision || 0) !== body.p_revision) return route.fulfill({ json: false })
    profile = { revision: body.p_revision + 1, data: body.p_data }
    return route.fulfill({ json: true })
  }
  if (table === 'get_daily_word_candidates') return route.fulfill({ json: { words: [], newQueue: [], reviewQueue: [], logs: [], reviewTotal: 0 } })
  if (table === 'get_study_room') return route.fulfill({ json: { members: [], messages: [] } })
  if (!db[table]) return route.fulfill({ json: [] })
  const matches = row => [...url.searchParams].every(([key, value]) => {
    if (['select', 'order', 'limit', 'offset', 'on_conflict'].includes(key)) return true
    if (value.startsWith('eq.')) return String(row[key]) === value.slice(3)
    if (value.startsWith('in.')) return value.slice(4, -1).split(',').includes(String(row[key]))
    if (value.startsWith('gte.')) return String(row[key]) >= value.slice(4)
    if (value.startsWith('lte.')) return String(row[key]) <= value.slice(4)
    return true
  })
  if (request.method() === 'POST') {
    const body = request.postDataJSON(), rows = Array.isArray(body) ? body : [body]
    for (const row of rows) if (!db[table].some(existing => existing.id === row.id)) db[table].push({ ...row, created_at: row.created_at || now })
    return route.fulfill({ status: 201, json: rows })
  }
  if (request.method() === 'PATCH') { db[table].filter(matches).forEach(row => Object.assign(row, request.postDataJSON())); return route.fulfill({ json: [] }) }
  if (request.method() === 'DELETE') { db[table] = db[table].filter(row => !matches(row)); return route.fulfill({ json: [] }) }
  const rows = db[table].filter(matches).sort((a, b) => a.source_order - b.source_order)
  return route.fulfill({ json: request.headers().accept?.includes('vnd.pgrst.object') ? rows[0] || null : rows })
})
const productionHarness = manifest ? `<!doctype html><html lang="zh"><head><meta name="viewport" content="width=device-width,initial-scale=1">${manifest.files.filter(f => /^assets\/(App|Admin|ExerciseCenter|ExercisePractice|AnswerFeedback)-.*\.css$/.test(f.key)).map(f => `<link rel="stylesheet" href="${manifest.baseUrl + f.key}">`).join('')}</head><body><div id="root" style="display:none"></div><div id="recording-root"></div><script type="module">
import{c as React,__testReactDOM as ReactDOM}from'${manifest.baseUrl}assets/index-CPayKPxF.js';import Quiz from'${manifest.baseUrl}assets/ExerciseCenter-D7I42681.js';import Admin from'${manifest.baseUrl}assets/exercise-recording-admin.js';import{database}from'${manifest.baseUrl}assets/cloudbase-CWi2zanm.js';
database.storage.from=bucket=>({upload:async(path,blob)=>{const response=await fetch('/test-audio-upload',{method:'POST',body:blob,headers:{'X-Object-Path':encodeURIComponent(path)}});return response.ok?{data:{},error:null}:{error:new Error('upload failed')};},getPublicUrl:path=>({data:{publicUrl:'https://audio.test/'+path}})});
const root=ReactDOM.createRoot(document.getElementById('recording-root'));const date=${JSON.stringify(date)};window.showQuiz=()=>root.render(React.createElement(Quiz,{key:'quiz',dateKey:date,onClose:window.showQuiz}));window.showAdmin=()=>root.render(React.createElement(Admin,{key:'admin',dateKey:date}));window.showQuiz();</script></body></html>` : null
await context.route(`${base}/framework-test`, route => route.fulfill({ contentType: 'text/html', headers: { 'Permissions-Policy': 'microphone=(self)' }, body: productionHarness || `<!doctype html><html lang="zh"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module">
import React from '/.tmp/vite-recording/deps/react.js'; import ReactDOM from '/.tmp/vite-recording/deps/react-dom_client.js'; import Quiz from '/src/components/ExerciseCenter.jsx'; import Admin from '/src/components/ExerciseAdmin.jsx'; import { database } from '/src/lib/cloudbase.js'; database.storage.from = bucket => ({upload: async (path, blob) => { const response = await fetch('/test-audio-upload', {method:'POST',body:blob,headers:{'X-Object-Path':encodeURIComponent(path)}}); return response.ok ? {data:{},error:null} : {error:new Error('upload failed')}; }, getPublicUrl: path => ({data:{publicUrl:'https://audio.test/'+path}})}); import '/src/index.css'; import '/src/kids-colorful.css'; import '/src/learning-layout.css'; import '/src/learning-theme.css'; import '/src/management.css'; import '/src/home-theme.css';
await (await import('/src/lib/browserStorage.js')).browserStorage.ready();
const root=ReactDOM.createRoot(document.getElementById('root')); const date=${JSON.stringify(date)};
window.showQuiz=()=>root.render(React.createElement(Quiz,{key:'quiz',dateKey:date,onClose:window.showQuiz})); window.showAdmin=()=>root.render(React.createElement(Admin,{key:'admin',dateKey:date})); window.showQuiz();
</script></body></html>` }))
const page = await context.newPage(), errors = []
page.setDefaultTimeout(15000)
page.on('pageerror', e => errors.push(e.message))
page.on('dialog', dialog => dialog.accept())
mkdirSync('docs/preview', { recursive: true })
const shot = name => page.screenshot({ path: `docs/preview/recording-${name}.png`, fullPage: true })
const noOverflow = async () => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
let uploads = [], failUpload = false, failAnswer = false, releaseUpload = null, holdUpload = false
let holdAnswer = false, releaseAnswer = null, answerBlocked = null
await context.route(`${base}/test-audio-upload`, async route => {
  if (holdUpload) await new Promise(resolve => { releaseUpload = resolve })
  if (failUpload) { failUpload = false; return route.fulfill({ status: 503, body: 'unavailable' }) }
  uploads.push({ path: decodeURIComponent(route.request().headers()['x-object-path']), body: route.request().postDataBuffer(), contentType: route.request().headers()['content-type'] })
  await new Promise(resolve => setTimeout(resolve, 120))
  return route.fulfill({ json: { ok: true } })
})
await context.route('https://audio.test/**', route => {
  const clip = uploads.find(upload => new URL(route.request().url()).pathname.slice(1) === upload.path)
  return clip ? route.fulfill({ contentType: clip.contentType, body: clip.body }) : route.abort()
})
await context.route('https://**/v1/rdb/rest/exercise_attempts*', async route => {
  if (holdAnswer && route.request().method() === 'POST') {
    await new Promise(resolve => { releaseAnswer = resolve; answerBlocked() })
  }
  if (failAnswer && route.request().method() === 'POST') {
    failAnswer = false
    return route.fulfill({ status: 400, json: { message: 'test save failure' } })
  }
  return route.fallback()
})
await context.addInitScript(() => {
  const originalRead = AnalyserNode.prototype.getFloatTimeDomainData
  AnalyserNode.prototype.getFloatTimeDomainData = function (array) { if (window.__volume != null) array.fill(window.__volume); else originalRead.call(this, array) }
  const nativeGetUserMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
  window.__recordingStreams = []
  navigator.mediaDevices.getUserMedia = async options => {
    if (window.__permissionMode === 'deny') throw new DOMException('Denied', 'NotAllowedError')
    const stream = await nativeGetUserMedia(options)
    window.__recordingStreams.push(stream)
    if (window.__permissionMode === 'delay') await new Promise(resolve => { window.__releasePermission = resolve })
    return stream
  }
  const revoke = URL.revokeObjectURL.bind(URL)
  window.__revokedRecordings = []
  URL.revokeObjectURL = url => { window.__revokedRecordings.push(url); revoke(url) }
})
const button = name => page.getByRole('button', { name, exact: true })
const stopped = async () => assert(await page.evaluate(() => window.__recordingStreams.every(stream => stream.getTracks().every(track => track.readyState === 'ended'))))
const down = async () => {
  const orb = page.locator('.practice-record-orb'), bounds = await orb.boundingBox()
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2); await page.mouse.down()
}
const recording = () => page.waitForFunction(() => document.querySelector('.practice-record-orb')?.classList.contains('recording'))
const orbGeometry = () => page.locator('.practice-record-orb').evaluate(el => {
  const rect = el.getBoundingClientRect(), transform = new DOMMatrixReadOnly(getComputedStyle(el).transform)
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2, width: rect.width, scale: transform.a, translateY: transform.f }
})
const assertOrbCentered = async origin => {
  const current = await orbGeometry()
  assert(Math.abs(current.x - origin.x) < .5 && Math.abs(current.y - origin.y) < .5,
    `Microphone center moved: ${JSON.stringify({ origin, current })}`)
  assert.equal(current.translateY, 0, 'Holding must not apply the global button press translation')
  assert(current.scale >= 1, 'Holding must retain the volume-driven scale')
  return current
}
const record = async () => {
  await down(); await recording(); await page.waitForTimeout(950); await page.mouse.up()
  await page.getByLabel('试听本题录音').waitFor()
  await page.waitForFunction(() => !document.querySelector('.practice-record-orb').disabled)
  await stopped()
}
try {
  await page.goto(`${base}/framework-test`, {waitUntil:'domcontentloaded',timeout:60000})
  await page.getByRole('button', { name: /开始今日练习/ }).click()
  await page.getByRole('heading', { name: questions[0].stem, exact: true }).waitFor()
  assert.equal(await page.locator('.readaloud-panel, .practice-instruction, .readaloud-text').count(), 0)
  assert.deepEqual(await page.locator('.practice-prompt-word').allTextContents(), ['I', 'eat', 'an', 'apple'])
  const readWord = async word => {
    const before = await page.evaluate(() => window.__exerciseAudioUrls.length)
    await button(`朗读单词 ${word}`).click()
    await page.waitForFunction(count => window.__exerciseAudioUrls.length > count, before)
    assert.equal(await page.evaluate(() => new URL(window.__exerciseAudioUrls.at(-1)).searchParams.get('audio')), word)
    await page.waitForFunction(() => !document.querySelector('.practice-prompt-word[data-playing="true"]'))
  }
  for (const word of ['I', 'eat', 'an', 'apple']) await readWord(word)
  assert.equal(await page.getByRole('checkbox', { name: '自动播放' }).isChecked(), false)
  // New taps interrupt existing playback, and keyboard activation reads one word.
  await page.evaluate(() => { window.__holdWordAudio = true })
  await button('朗读单词 I').click()
  await button('朗读单词 apple').click()
  assert.equal(await page.locator('.practice-prompt-word[data-playing="true"]').innerText(), 'apple')
  assert(await page.evaluate(() => window.__audioPauses > 0))
  await page.evaluate(() => { window.__holdWordAudio = false })
  await button('朗读单词 eat').focus(); await page.keyboard.press('Enter')
  await page.waitForFunction(() => !document.querySelector('.practice-prompt-word[data-playing="true"]'))
  assert.equal(await page.evaluate(() => new URL(window.__exerciseAudioUrls.at(-1)).searchParams.get('audio')), 'eat')
  await page.evaluate(() => { window.__failWordAudio = true })
  await button('朗读单词 an').click()
  await page.getByRole('status').filter({ hasText: '暂无朗读音频' }).waitFor()
  await page.evaluate(() => { window.__failWordAudio = false })
  await readWord('an')
  assert.equal(await page.getByText('暂无朗读音频', { exact: true }).count(), 0)
  await page.evaluate(() => { window.__exerciseAudioUrls = [] })
  await noOverflow(); await shot('idle-mobile')
  await page.getByRole('checkbox', { name: '自动播放' }).check()
  await page.waitForFunction(() => window.__exerciseAudioUrls.length > 0)
  assert(await page.evaluate(() => window.__exerciseAudioUrls.every(url => new URL(url).searchParams.get('audio') === 'I eat an apple.')))
  assert(await button('下一个').isDisabled())
  await page.evaluate(() => { window.__permissionMode = 'deny' })
  await button('按住录音').click()
  await page.getByRole('alert').filter({ hasText: '麦克风权限未开启' }).waitFor()
  assert.equal(db.exercise_attempts.length, 0)
  await page.evaluate(() => { window.__permissionMode = 'delay' })
  await down()
  await page.waitForFunction(() => !!window.__releasePermission)
  await page.mouse.up()
  await page.evaluate(() => { window.__permissionMode = ''; window.__releasePermission() })
  await page.waitForFunction(() => window.__recordingStreams.every(stream => stream.getTracks().every(track => track.readyState === 'ended')))
  assert(await button('下一个').isDisabled())
  await down(); await recording()
  assert(await button('朗读单词 apple').isDisabled())
  await page.evaluate(() => window.dispatchEvent(new Event('blur'))); await page.mouse.up()
  await stopped()
  assert.equal(db.exercise_attempts.length, 0)
  // Microphone amplitude drives the circle size; release also works outside it.
  const idleCenter = await orbGeometry()
  await down(); await recording()
  await page.evaluate(() => { window.__volume = 0 }); await page.waitForTimeout(180)
  const quietGeometry = await assertOrbCentered(idleCenter)
  const quiet = await page.locator('.practice-record-orb').evaluate(el => Number(el.style.getPropertyValue('--record-scale')))
  await page.evaluate(() => { window.__volume = .15 }); await page.waitForTimeout(180)
  const loudGeometry = await assertOrbCentered(idleCenter)
  const loud = await page.locator('.practice-record-orb').evaluate(el => Number(el.style.getPropertyValue('--record-scale')))
  assert(loud > quiet + .2, `${quiet} -> ${loud}`)
  assert(loudGeometry.width > quietGeometry.width + 20, 'Rendered microphone must grow with volume while held')
  await shot('holding-mobile')
  await page.waitForTimeout(650); await page.mouse.move(10, 10); await page.mouse.up()
  await page.waitForFunction(() => !document.querySelector('.practice-record-orb').disabled)
  await page.evaluate(() => { window.__volume = null })
  await stopped()
  await record()
  assert.equal(assessments.at(-1).text, 'I eat an apple.')
  assert.deepEqual(await page.locator('.practice-word-score').evaluateAll(nodes => nodes.map(el => [el.textContent, el.classList[1]])), [['I', 'good'], ['eat', 'poor'], ['an', 'fair'], ['apple', 'good']])
  await page.getByLabel('朗读总分 75 分').waitFor()
  assert.equal(await page.locator('.readaloud-words').count(), 0)
  await page.waitForTimeout(300) // Let the word-color transition settle before visual QA.
  assert.deepEqual(await page.locator('.practice-word-score').evaluateAll(nodes => nodes.map(el => getComputedStyle(el).color)), ['rgb(32, 154, 99)', 'rgb(223, 79, 89)', 'rgb(223, 136, 28)', 'rgb(32, 154, 99)'])
  for (const word of ['I', 'eat', 'an', 'apple']) await readWord(word)
  assert.equal(db.exercise_attempts.length, 0, 'Word playback never submits an answer')
  const firstUrl = await page.getByLabel('试听本题录音').getAttribute('src')
  // Include browser chrome reducing the viewport, plus the real two-line module title.
  for (const viewport of [{ width: 390, height: 744 }, { width: 360, height: 740 }, { width: 320, height: 740 }]) {
    await page.setViewportSize(viewport)
    await page.evaluate(() => window.scrollTo(0, 0))
    const next = await button('下一个').boundingBox()
    assert(next && next.y >= 0 && next.y + next.height <= viewport.height - 12, `Next button must fit without scrolling: ${JSON.stringify({ viewport, next })}`)
    await noOverflow()
    await shot(`ready-${viewport.width}-visible`)
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await noOverflow(); await shot('ready-mobile')
  await page.setViewportSize({ width: 1280, height: 1000 }); await noOverflow(); await shot('ready-desktop')
  await page.setViewportSize({ width: 320, height: 740 }); await noOverflow(); await shot('ready-small-mobile')
  const retryCenter = await orbGeometry()
  await down(); await recording()
  await assertOrbCentered(retryCenter)
  assert.equal(await page.getByLabel('试听本题录音').count(), 0)
  assert.equal(await page.locator('.practice-score-ring').count(), 0)
  await page.waitForTimeout(950); await page.mouse.up()
  await page.getByLabel('试听本题录音').waitFor()
  await page.waitForFunction(() => !document.querySelector('.practice-record-orb').disabled)
  assert(await page.evaluate(url => window.__revokedRecordings.includes(url), firstUrl))
  for (const score of [59, 60, 79, 80]) {
    assessmentScore = score; await record()
    const ring = page.locator('.practice-score-ring')
    assert(await ring.evaluate((el, tone) => el.classList.contains(tone), score >= 80 ? 'good' : score >= 60 ? 'fair' : 'poor'))
    assert.equal(await ring.evaluate(el => getComputedStyle(el).backgroundColor), 'rgba(0, 0, 0, 0)')
  }
  failScore = true; await record()
  await page.getByText(/评分暂时不可用/).waitFor()
  assert.equal(await page.locator('.practice-score-ring').count(), 0)
  failScore = false; await button('重试评分').click()
  await page.getByLabel('朗读总分 80 分').waitFor()
  await page.waitForFunction(() => !document.querySelector('.practice-record-orb').disabled)
  await record()
  await page.waitForTimeout(1400)
  assert.equal(db.exercise_attempts.length, 0, 'Stopping never submits or auto advances')
  assert.equal(uploads.length, 0)
  failUpload = true
  holdUpload = true
  await button('下一个').click()
  await page.getByRole('heading', { name: questions[1].stem, exact: true }).waitFor()
  await page.getByText(/正在后台保存/).waitFor()
  assert.equal(db.exercise_attempts.length, 0, 'Next question appears while upload is blocked')
  assert(await button('按住录音').isEnabled(), 'Next question remains interactive during upload')
  await shot('background-save-mobile')
  const backgroundSaveCenter = await orbGeometry()
  assert(releaseUpload, 'Upload started in background')
  holdUpload = false; releaseUpload()
  await page.getByText(/录音保存失败/).waitFor()
  await assertOrbCentered(backgroundSaveCenter)
  assert.equal(db.exercise_attempts.length, 0)
  failAnswer = true
  await button('重试保存录音').click()
  await page.getByText(/test save failure/).waitFor()
  await assertOrbCentered(backgroundSaveCenter)
  assert.equal(uploads.length, 1)
  assert.equal(db.exercise_attempts.length, 0)
  // Reload recovers the durable outbox and resumes the next question.
  holdAnswer = true
  const blockedAnswer = new Promise(resolve => { answerBlocked = resolve })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.getByRole('button', { name: /开始今日练习/ }).click()
  await page.getByRole('heading', { name: questions[1].stem, exact: true }).waitFor()
  await blockedAnswer
  const recoveryCenter = await orbGeometry()
  holdAnswer = false; releaseAnswer()
  await page.waitForFunction(() => !document.body.textContent.includes('正在后台保存'))
  await assertOrbCentered(recoveryCenter)
  assert.equal(uploads.length, 1, 'Reload retry reuses the persisted uploaded clip')
  assert(uploads[0].path.startsWith(user + '/exercise-recordings/'))
  assert(uploads[0].body.length > 0)
  assert.equal(uploads[0].contentType, 'audio/webm', 'Codec parameters are stripped for bucket MIME validation')
  assert.equal(db.exercise_attempts.length, 1)
  assert.equal(db.exercise_attempts[0].selected_option, null)
  assert(db.exercise_attempts[0].text_answer.startsWith('@exercise-recording/v1:'))
  assert.equal(db.exercise_daily_records.length, 1)
  assert(await button('完成练习').isDisabled())
  await stopped()
  // Leaving during recording releases the microphone, returning resumes q2.
  await down(); await recording()
  await button('返回练习首页').focus()
  await page.keyboard.press('Enter')
  await page.mouse.up()
  await stopped()
  await page.getByRole('button', { name: /开始今日练习/ }).click()
  await page.getByRole('heading', { name: questions[1].stem, exact: true }).waitFor()
  await record()
  assert.equal(assessments.at(-1).text, 'rain')
  assert.equal(await page.locator('.practice-word-score.good').innerText(), 'rain')
  await page.waitForTimeout(300); await shot('rain-mobile')
  // Keyboard users can hold Space and release to confirm, too.
  await page.locator('.practice-record-orb').focus(); await page.keyboard.down('Space')
  await recording(); await page.waitForTimeout(950); await page.keyboard.up('Space')
  await page.getByText('按住重新录制', { exact: true }).waitFor()
  assert.equal(assessments.at(-1).text, 'rain')
  holdUpload = true; releaseUpload = null
  await button('完成练习').click()
  await page.getByRole('heading', { name: '今日错题复习总览', exact: true }).waitFor()
  await page.getByText(/正在后台保存/).waitFor()
  assert.equal(db.exercise_attempts.length, 1, 'Summary appears before the last upload finishes')
  assert(releaseUpload)
  holdUpload = false; releaseUpload()
  await page.waitForFunction(() => !document.body.textContent.includes('正在后台保存'))
  assert.equal(db.exercise_attempts.length, 2)
  await stopped()
  await page.evaluate(() => window.showAdmin())
  await page.getByRole('button', { name: /学习记录/ }).click()
  await page.locator('.exercise-report-question').first().locator('summary').click()
  await page.getByLabel('回听学生录音').first().waitFor()
  assert.equal(await page.getByLabel('回听学生录音').first().getAttribute('src'), JSON.parse(db.exercise_attempts[0].text_answer.split('@exercise-recording/v1:')[1]).url)
  await page.getByLabel('回听学生录音').first().evaluate(async audio => { await audio.play(); audio.pause(); if (audio.error) throw new Error(audio.error.message) })
  await shot('report-mobile'); await noOverflow()
  assert.deepEqual(errors, [])
  console.log('PASS recording browser: real MediaRecorder, instant next/summary during blocked uploads, interactive next question, upload/write failure retry, durable reload recovery without reupload, private user paths, saved records, exit cleanup, report playback and mobile/desktop layout.')
} catch (error) {
  console.error(errors, (await page.locator('body').innerText()).slice(-4000))
  await shot('failure')
  throw error
} finally { await browser.close(); await server.close() }
