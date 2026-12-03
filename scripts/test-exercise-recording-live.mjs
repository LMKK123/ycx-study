import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
const manifest = JSON.parse(await readFile('.tmp/exercise-recording-release/manifest.json', 'utf8'))
const { chromium } = createRequire(import.meta.url)(process.env.STUDY_PLAYWRIGHT_PATH || 'C:/Users/15899/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright')
const proxyUrl = process.env.https_proxy || process.env.HTTPS_PROXY || process.env.http_proxy || process.env.HTTP_PROXY
const proxy = proxyUrl ? new URL(proxyUrl) : null
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'], ...(proxy ? { proxy: { server: proxy.origin } } : {}) })
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, permissions: ['microphone'] })
  const page = await context.newPage(), errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto('https://ycx.lununl.cn/?recording-release=' + manifest.version, { waitUntil: 'domcontentloaded', timeout: 45000 })
  await page.getByRole('button', { name: /登录|进入学习|开始学习|开始今天/ }).first().waitFor({ timeout: 25000 })
  const result = await page.evaluate(async base => {
    const policy = document.permissionsPolicy || document.featurePolicy
    if (policy && !policy.allowsFeature('microphone')) throw new Error('Live policy blocks microphone')
    const [quiz, admin, model] = await Promise.all([import(base + 'assets/ExerciseCenter-D7I42681.js'), import(base + 'assets/exercise-recording-admin.js'), import(base + 'assets/exercise-recording-model.js')])
    if (!model.EXERCISE_TYPES.recording) throw new Error('Recording type is missing')
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    try {
      const recorder = new MediaRecorder(stream), chunks = []
      recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data) }
      const stopped = new Promise((resolve, reject) => { recorder.onstop = resolve; recorder.onerror = reject })
      recorder.start()
      await new Promise(resolve => setTimeout(resolve, 650))
      recorder.stop(); await stopped
      if (!new Blob(chunks).size) throw new Error('Live MediaRecorder produced no audio')
      return { quiz: typeof quiz.default, admin: typeof admin.default, recordingType: model.EXERCISE_TYPES.recording.label, microphoneAllowed: true, captureBytes: new Blob(chunks).size }
    } finally { stream.getTracks().forEach(track => track.stop()) }
  }, manifest.baseUrl)
  assert.equal(result.quiz, 'function'); assert.equal(result.admin, 'function')
  assert.deepEqual(errors, [])
  await page.screenshot({ path: 'docs/preview/recording-live-login-mobile.png', fullPage: true })
  await writeFile(manifest.root + '/live-browser-verification.json', JSON.stringify({ version: manifest.version, verifiedAt: new Date().toISOString(), result, errors, isolatedMicrophone: true, cloudWrites: false }, null, 2))
  console.log(JSON.stringify({ result: 'PASS', checks: result, errors }))
} finally { await browser.close() }
