import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { toStudyKey } from '../src/utils/date.js'
import { wordExamples } from '../src/data/wordExamples.js'
const require = createRequire(import.meta.url)
const { chromium } = require(process.env.STUDY_PLAYWRIGHT_PATH || 'C:/Users/15899/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright')
const base = process.env.STUDY_PREVIEW_URL || 'http://127.0.0.1:5187'
const date = toStudyKey(), user = 'import-plan-test', groups = [], errors = []
const words = Object.entries(wordExamples).slice(0, 60).map(([spelling, example], n) => ({ id: `w${n}`, spelling, chinese: example.definitions[0], source_order: n }))
let profile = { revision: 1, data: { days: { [date]: {
  wordPlan: { ids: ['w0', 'w1'], newIds: [], groups: ['old-completed-session'], target: 55, policy: 'familiarity-first-v1' },
  wordProgress: { w0: { passed: true }, w1: { passed: true } },
  wordResults: { w0: { passed: true, synced: true }, w1: { passed: true, synced: true } }
} }, inventory: { preserved: { count: 2 } } } }
const browser = await chromium.launch({ channel: 'msedge', headless: true })
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'Asia/Shanghai' })
  await context.addInitScript(({ user }) => {
    localStorage.setItem('study-helper-session', user)
    localStorage.setItem(`study-growth-session:${user}`, JSON.stringify({ token: 'test', expires_at: '2099-01-01' }))
  }, { user })
  await context.route(`${base}/import-plan-test`, route => route.fulfill({ contentType: 'text/html', body: `<div id="root"></div><script type="module">
    import RefreshRuntime from '/@react-refresh'; RefreshRuntime.injectIntoGlobalHook(window); window.$RefreshReg$=()=>{}; window.$RefreshSig$=()=>type=>type; window.__vite_plugin_react_preamble_installed__=true;
    </script><script type="module" src="/@vite/client"></script><script type="module">
    import React from '/node_modules/.vite/deps/react.js'; import ReactDOM from '/node_modules/.vite/deps/react-dom_client.js';
    import LearningWords from '/src/components/LearningWords.jsx'; import '/src/learning-layout.css'; import '/src/studio.css';
    ReactDOM.createRoot(document.getElementById('root')).render(React.createElement(LearningWords,{dateKey:'${date}',onClose:()=>{}}));</script>` }))
  await context.route('https://**/*', async route => {
    const req = route.request(), name = new URL(req.url()).pathname.split('/').at(-1)
    if (name === 'get_study_growth') return route.fulfill({ json: profile })
    if (name === 'get_daily_word_candidates') return route.fulfill({ json: {
      words, new_ids: words.slice(2).map(w => w.id), review_ids: [], review_total: 0,
      logs: ['w0', 'w1'].map(word_id => ({ word_id, mode: 'review' }))
    } })
    if (name === 'save_study_growth_secure') {
      const body = req.postDataJSON()
      assert.equal(body.p_revision, profile.revision)
      profile = { revision: profile.revision + 1, data: body.p_data }
      return route.fulfill({ json: true })
    }
    if (name === 'start_daily_word_group') {
      const body = req.postDataJSON(), id = body.p_questions[0].session_id
      groups.push(body)
      profile.data.days[date].wordPlan.groups[body.p_group] = id
      profile.revision++
      const questions = body.p_questions.map(q => ({ id: q.id, sessionId: id, wordId: q.word_id, position: q.position,
        options: q.options, correctIndex: q.correct_option, selectedIndex: null,
        word: words.find(w => w.id === q.word_id), ...q.choice }))
      return route.fulfill({ json: { growth: profile, session: { id, date, questions, mode: 'review', status: 'open', memoryStates: {} } } })
    }
    if (name === 'word_quiz_sessions') throw new Error('The old completed session must not be reopened')
    return route.fulfill({ json: [] })
  })
  const page = await context.newPage()
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(`${base}/import-plan-test`)
  await page.getByRole('button', { name: '继续背诵 →' }).waitFor()
  assert.match(await page.locator('.learning-overview').innerText(), /2\s*\/ 55 个/)
  assert.match(await page.locator('.learning-overview').innerText(), /53 个新词 · 2 个复习词/)
  await page.getByRole('button', { name: '继续背诵 →' }).click()
  await page.locator('.recognition-word h1').waitFor()
  assert.equal(await page.locator('.recognition-word h1').innerText(), words[2].spelling)
  assert.equal(groups[0].p_questions.length, 18)
  assert(!groups[0].p_questions.some(q => ['w0', 'w1'].includes(q.word_id)))
  assert.equal(profile.data.inventory.preserved.count, 2)
  assert.equal(profile.data.days[date].wordProgress.w0.passed, true)
  assert.deepEqual(errors, [])
  await page.screenshot({ path: 'docs/preview/word-import-plan-mobile.png', fullPage: true })
  console.log('Browser passed: 2/55, continue action, nine added words in first group, completed records and inventory preserved.')
} finally { await browser.close() }
