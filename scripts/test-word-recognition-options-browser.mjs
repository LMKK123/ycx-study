import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdir } from 'node:fs/promises'
import { buildRecognitionChoice, RECOGNITION_NONE_OPTION } from '../src/lib/twoPassWords.js'
import { browserTestVite } from './browser-test-vite.mjs'

const require = createRequire(import.meta.url)
const { chromium } = require(process.env.STUDY_PLAYWRIGHT_PATH || 'C:/Users/15899/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright')
const server = await (await import('vite')).createServer({ ...browserTestVite('recognition-options'), server: { host: '127.0.0.1', port: 0, hmr: false } })
await server.listen()
const base = `http://127.0.0.1:${server.httpServer.address().port}`
let browser
try {
  browser = await chromium.launch({ channel: 'msedge', headless: true })
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' })
  const errors = []
  page.on('pageerror', error => { errors.push(error.message); console.error(error.message) })
  await page.route('https://**/*', route => route.abort())
  await page.route('**/src/store/wordAnswerOutbox.js', route => route.fulfill({ contentType: 'application/javascript', body: 'export async function recordWordRecall() {}' }))
  await page.route(`${base}/options-test`, route => route.fulfill({ contentType: 'text/html', body: `
    <meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div>
    <script type="module">
      import RefreshRuntime from '/@react-refresh';
      RefreshRuntime.injectIntoGlobalHook(window); window.$RefreshReg$=()=>{}; window.$RefreshSig$=()=>type=>type; window.__vite_plugin_react_preamble_installed__=true;
    </script>
    <script type="module" src="/@vite/client"></script>
    <script type="module">
      import React from '/.tmp/vite-recognition-options/deps/react.js';
      import ReactDOM from '/.tmp/vite-recognition-options/deps/react-dom_client.js';
      import Choices from '/src/components/WordRecognitionChoices.jsx';
      import '/src/index.css'; import '/src/studio.css'; import '/src/learning-theme.css'; import '/src/components/WordLearningUI.css';
      const root = ReactDOM.createRoot(document.getElementById('root'));
      function Test({ question }) {
        const [feedback, setFeedback] = React.useState(null);
        return React.createElement('main', {className:'word-learning-page'}, React.createElement('section', {className:'recognition-quiz'},
          React.createElement('h1', null, question.word.spelling),
          React.createElement(Choices, { question, feedback, onChoose: index => {
            window.result = { index, correct: index === question.correctIndex };
            setFeedback(window.result);
          }, onNext: () => { window.nextClicked = true } })));
      }
      window.show = question => root.render(React.createElement(Test, {key:question.id,question}));
    </script>` }))
  await page.goto(`${base}/options-test`)
  await page.waitForFunction(() => typeof window.show === 'function')
  const words = ['海洋', '河流', '山峰', '森林', '天空'].map((chinese, n) => ({ id: `w-${n}`, spelling: n ? `word-${n}` : 'ocean', chinese }))
  const examples = []
  for (let n = 0; examples.length < 2 && n < 100; n++) {
    const question = { id: `q-${n}`, word: words[0], ...buildRecognitionChoice(words[0], words, `ui-${n}`) }
    if (!examples.some(q => q.noneIsCorrect === question.noneIsCorrect)) examples.push(question)
  }
  assert.equal(examples.length, 2)
  await mkdir('.tmp/word-recognition-options', { recursive: true })
  for (const width of [390, 1280]) for (const question of examples) for (const chooseCorrect of [true, false]) {
    await page.setViewportSize({ width, height: 844 })
    await page.evaluate(q => { window.result = null; window.show(q) }, { ...question, id: `${question.id}-${width}-${chooseCorrect}` })
    await page.getByRole('button', { name: '想好了，显示选项' }).click()
    const buttons = page.locator('.meaning-options button')
    assert.equal(await buttons.count(), 4)
    assert.equal(await buttons.filter({ hasText: RECOGNITION_NONE_OPTION }).count(), 1)
    assert.deepEqual(await page.locator('.meaning-option-text').allTextContents(), question.options)
    if (chooseCorrect) await page.screenshot({ path: `.tmp/word-recognition-options/choices-${width}-${question.noneIsCorrect}.png`, fullPage: true })
    await buttons.nth(chooseCorrect ? question.correctIndex : (question.correctIndex + 1) % 4).click()
    await page.locator('.recognition-correction').waitFor()
    assert.equal((await page.evaluate(() => window.result)).correct, chooseCorrect)
    assert.equal(await page.locator('.recognition-correction-text').innerText(), words[0].chinese, 'Reveal the actual meaning even when none is correct')
    if (!chooseCorrect) await page.getByRole('button', { name: '下一词 →' }).waitFor()
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'No horizontal overflow')
  }
  assert.deepEqual(errors, [])
  console.log('Recognition UI passed: mobile/desktop, both answer types, correct/incorrect selection, reveal and real meaning feedback.')
} finally {
  await browser?.close()
  await server.close()
}
