import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFileSync, mkdirSync } from 'node:fs'
import { createServer } from 'vite'
import { browserTestVite } from './browser-test-vite.mjs'
import { parseExerciseInput, validateExerciseRows } from '../src/lib/exerciseImport.js'

const require = createRequire(import.meta.url)
const { chromium } = require(process.env.STUDY_PLAYWRIGHT_PATH || 'C:/Users/15899/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright')
const question = validateExerciseRows(parseExerciseInput(readFileSync('public/exercise-templates/phonics-matching.example.json', 'utf8')))[0]
assert(question.valid)
const server = await createServer({ ...browserTestVite('reusable-match'), server: { host: '127.0.0.1', port: 5197, strictPort: true } })
await server.listen()
const browser = await chromium.launch({ channel: process.env.STUDY_BROWSER_CHANNEL || 'msedge', headless: true })
const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
await context.addInitScript(() => {
  window.__vite_plugin_react_preamble_installed__ = true
  window.$RefreshReg$ = () => {}
  window.$RefreshSig$ = () => type => type
})
// Pure component harness: no cloud reads or writes, only a local IndexedDB draft.
await context.route('https://**/*', route => route.abort())
await context.route('http://127.0.0.1:5197/matching-test', route => route.fulfill({ contentType: 'text/html; charset=utf-8', body: `<!doctype html><html lang="zh"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module">
import React from '/.tmp/vite-reusable-match/deps/react.js';
import ReactDOM from '/.tmp/vite-reusable-match/deps/react-dom_client.js';
import ExerciseQuestion from '/src/components/ExerciseQuestion.jsx';
import { evaluateExerciseAnswer } from '/src/lib/exerciseTypes.js';
import { browserStorage } from '/src/lib/browserStorage.js';
import '/src/index.css'; import '/src/components/ExercisePractice.css';
await browserStorage.ready();
const q = ${JSON.stringify(question)};
const saved = JSON.parse(browserStorage.getItem('matching-test-draft') || 'null');
const saveDraft = draft => { window.__matchingDraft = draft; window.__matchingSaved = browserStorage.setItem('matching-test-draft', JSON.stringify(draft)); };
function Harness() {
  const [selected, setSelected] = React.useState(null), [result, setResult] = React.useState(null), [round, setRound] = React.useState(0);
  return React.createElement('main', {className: 'exercise-page practice-redesign'}, React.createElement('div', {className: 'exercise-page-main'}, React.createElement(ExerciseQuestion, {
    key: round, question: q, selected, result, busy: false, initialDraft: round ? null : saved, onDraftChange: saveDraft,
    onSubmit: answer => { window.__matchingAnswer = evaluateExerciseAnswer(q, answer); setSelected('submitted'); setResult(window.__matchingAnswer.correct); },
    onNext: () => { setSelected(null); setResult(null); setRound(value => value + 1); }
  })));
}
ReactDOM.createRoot(document.getElementById('root')).render(React.createElement(Harness));
</script></body></html>` }))
const page = await context.newPage(), errors = []
page.on('pageerror', error => errors.push(error.message))
page.setDefaultTimeout(60000)
mkdirSync('docs/preview', { recursive: true })
const leftButtons = () => page.locator('.practice-match-columns>div').first().getByRole('button')
const rightButtons = () => page.locator('.practice-match-columns>div').last().getByRole('button')
const pick = async (word, sound) => {
  await leftButtons().filter({ has: page.locator('span', { hasText: new RegExp(`^${word}$`) }) }).click()
  await rightButtons().filter({ has: page.locator('span', { hasText: sound }) }).click()
}
const noOverflow = async () => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
const shot = name => page.screenshot({ path: `docs/preview/practice-reusable-match-${name}.png`, fullPage: true, animations: 'disabled' })
try {
  await page.goto('http://127.0.0.1:5197/matching-test', { waitUntil: 'domcontentloaded', timeout: 60000 })
  await page.getByRole('heading', { name: question.stem, exact: true }).waitFor()
  assert.equal(await leftButtons().count(), 6)
  assert.equal(await rightButtons().count(), 2, 'Five repeated sounds become one option')
  assert(await page.getByRole('button', { name: '检查答案', exact: true }).isDisabled())
  await shot('mobile'); await noOverflow()
  await pick('rain', '/eɪ/'); await pick('train', '/eɪ/')
  await page.getByText('已配对 2 / 6', { exact: true }).waitFor()
  await page.evaluate(() => window.__matchingSaved)
  await page.reload()
  await page.getByText('已配对 2 / 6', { exact: true }).waitFor()
  assert.equal(await rightButtons().count(), 2)
  assert.equal(await rightButtons().filter({ hasText: '/eɪ/' }).locator('b').count(), 2, 'Shared matches survive refresh')
  await pick('rain', '/e/'); await page.getByText('已配对 2 / 6', { exact: true }).waitFor()
  assert.equal(await rightButtons().filter({ hasText: '/eɪ/' }).locator('b').innerText(), '2', 'Reassigning rain preserves train')
  await pick('rain', '/eɪ/')
  for (const word of ['paint', 'wait', 'mail', 'said']) await pick(word, '/eɪ/')
  await page.getByRole('button', { name: '检查答案', exact: true }).click()
  await page.locator('.exercise-feedback.no').waitFor()
  assert.equal(await page.locator('.practice-match-columns>div:first-child .pair-correct').count(), 5)
  assert.equal(await page.locator('.practice-match-columns>div:first-child .pair-wrong').count(), 1)
  assert.equal(await rightButtons().filter({ hasText: '/eɪ/' }).locator('b.pair-wrong').count(), 1)
  await shot('wrong-mobile'); await noOverflow()
  await page.getByRole('button', { name: '继续', exact: true }).click()
  for (const pair of question.pairs) await pick(pair.left, pair.right)
  await page.getByRole('button', { name: '重新配对', exact: true }).click()
  await page.getByText('已配对 0 / 6', { exact: true }).waitFor()
  assert.equal(await page.locator('.practice-match-columns b').count(), 0)
  // Simulate a saved draft from the original renderer, with separate equivalent indices.
  await page.evaluate(async () => {
    const { browserStorage } = await import('/src/lib/browserStorage.js')
    await window.__matchingSaved
    await browserStorage.setItem('matching-test-draft', JSON.stringify({ rightOrder: [4, 5, 3, 2, 1, 0], matches: [0, 1, 2, 3, 4, 5], activeLeft: null }))
  })
  await page.reload()
  await page.getByText('已配对 6 / 6', { exact: true }).waitFor()
  assert.equal(await rightButtons().filter({ hasText: '/eɪ/' }).locator('b').count(), 5)
  await page.getByRole('button', { name: '检查答案', exact: true }).click()
  await page.locator('.exercise-feedback.ok').waitFor()
  assert.equal(await page.locator('.practice-match-columns>div:first-child .pair-correct').count(), 6)
  assert.equal(await page.evaluate(() => window.__matchingAnswer.text), 'rain → /eɪ/；train → /eɪ/；paint → /eɪ/；wait → /eɪ/；mail → /eɪ/；said → /e/')
  await page.setViewportSize({ width: 320, height: 740 }); await shot('correct-small-mobile'); await noOverflow()
  await page.setViewportSize({ width: 1280, height: 1000 }); await shot('correct-desktop'); await noOverflow()
  assert.deepEqual(errors, [])
  console.log('PASS reusable matching: duplicate import, two sound options, shared selections, independent reassignment, refresh, reset, wrong/correct feedback, legacy drafts and mobile/desktop layout.')
} catch (error) {
  await shot('failure')
  console.error('Page errors:', errors)
  throw error
} finally { await browser.close(); await server.close() }
