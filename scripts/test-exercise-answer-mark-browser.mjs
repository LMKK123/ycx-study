import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdirSync } from 'node:fs'
import { createServer } from 'vite'
import { browserTestVite } from './browser-test-vite.mjs'

const require = createRequire(import.meta.url)
const { chromium } = require(process.env.STUDY_PLAYWRIGHT_PATH || 'C:/Users/15899/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright')
const server = await createServer({ ...browserTestVite('answer-mark'), server: { host: '127.0.0.1', port: 5217, strictPort: true } })
await server.listen()
const browser = await chromium.launch({ channel: process.env.STUDY_BROWSER_CHANNEL || 'msedge', headless: true })
try {
  for (const width of [320, 390, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: 1000 } })
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.addInitScript(() => { window.__vite_plugin_react_preamble_installed__ = true; window.$RefreshReg$ = () => {}; window.$RefreshSig$ = () => type => type })
    // No backend access is needed for presentation/answer feedback tests.
    await page.route('https://**/*', route => route.abort())
    await page.route('http://127.0.0.1:5217/answer-mark-test', route => route.fulfill({ contentType: 'text/html', body: `<!doctype html><html lang="zh"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module">
import React from '/.tmp/vite-answer-mark/deps/react.js';import ReactDOM from '/.tmp/vite-answer-mark/deps/react-dom_client.js';
import Question from '/src/components/ExerciseQuestion.jsx';import {evaluateExerciseAnswer} from '/src/lib/exerciseTypes.js';
import '/src/index.css';import '/src/kids-colorful.css';import '/src/learning-layout.css';import '/src/learning-theme.css';import '/src/components/ExercisePractice.css';
const root=ReactDOM.createRoot(document.getElementById('root'));let generation=0;window.submissions=[];window.advanced=0;
function Preview({question,draft}){const[selected,setSelected]=React.useState(null);const[result,setResult]=React.useState(null);return React.createElement('div',{className:'exercise-page practice-redesign'},React.createElement('main',{className:'exercise-page-main'},React.createElement('section',{className:'exercise-question-card'},React.createElement(Question,{question,initialDraft:draft,selected,result,busy:false,onSubmit:value=>{window.submissions.push(value);setResult(evaluateExerciseAnswer(question,value).correct);setSelected(question.questionType==='fill'?'submitted':value)},onNext:()=>window.advanced++}))))}
window.show=(question,draft)=>root.render(React.createElement(Preview,{key:++generation,question,draft}));
</script></body></html>` }))
    await page.goto('http://127.0.0.1:5217/answer-mark-test')
    await page.waitForFunction(() => !!window.show)
    const show = (question, draft) => page.evaluate(({ question, draft }) => window.show(question, draft), { question, draft })
    await show({ id: 'fill', questionType: 'fill', stem: 'My mother loves ___. (I)', textAnswer: 'me' }, { fill: ['we'] })
    await page.getByRole('button', { name: '检查答案', exact: true }).waitFor()
    assert.equal(await page.locator('.exercise-inline-correct-answer').count(), 0, 'Answers stay hidden until submission')
    await page.getByRole('button', { name: '检查答案', exact: true }).click()
    await page.locator('.exercise-feedback.no').waitFor()
    assert.equal(await page.locator('h1').innerText(), 'My mother loves me. (I)')
    assert.equal(await page.locator('.exercise-fill-slot').innerText(), 'me', 'Original answer slot shows the correct answer')
    assert.equal(await page.locator('.exercise-fill-slot').evaluate(el => getComputedStyle(el).color), 'rgb(39, 132, 87)')
    await page.getByText('你的答案：we', { exact: true }).waitFor()
    assert.equal(await page.getByRole('group', { name: '英文键盘' }).count(), 0)
    mkdirSync('docs/preview', { recursive: true })
    await page.screenshot({ path: `docs/preview/answer-mark-fill-${width}.png`, fullPage: true })
    await page.getByRole('button', { name: '继续', exact: true }).click()
    assert.equal(await page.evaluate(() => window.advanced), 1)
    await show({ id: 'multi', questionType: 'fill', stem: 'I ___ with ___.', textAnswer: 'play guitar|played piano' }, { fill: ['plays', 'drum'] })
    await page.getByRole('button', { name: '检查答案', exact: true }).click()
    await page.locator('.exercise-feedback.no').waitFor()
    assert.deepEqual(await page.locator('.exercise-inline-correct-answer').allTextContents(), ['play', 'guitar'])
    await show({ id: 'phrase', questionType: 'fill', stem: 'I like （ ）.', textAnswer: 'ice cream|an ice cream' }, { fill: ['cake'] })
    await page.getByRole('button', { name: '检查答案', exact: true }).click()
    await page.locator('.exercise-feedback.no').waitFor()
    assert.equal(await page.locator('.exercise-inline-correct-answer').innerText(), 'ice cream', 'A phrase stays together; accepted alternatives do not become extra blanks')
    await show({ id: 'choice', questionType: 'choice', stem: 'She ___ to school every day.', options: ['go', 'goes', 'going'], correctIndex: 1 })
    await page.getByRole('button', { name: 'go', exact: true }).waitFor()
    assert.equal(await page.locator('.exercise-ink-circle').count(), 0)
    await page.getByRole('button', { name: 'go', exact: true }).click()
    await page.locator('.exercise-feedback.no').waitFor()
    const correctLetter = page.locator('button.answer .exercise-choice-letter')
    assert.equal((await correctLetter.innerText()).trim(), 'B', 'Mark the displayed correct letter')
    assert.equal(await correctLetter.locator('.exercise-ink-circle').count(), 1)
    assert(await correctLetter.locator('path').evaluateAll(paths => paths.every(path => !/[zZ]/.test(path.getAttribute('d')))), 'Ink arcs remain open')
    assert.equal(await page.locator('button.selected-wrong .exercise-ink-circle').count(), 0)
    assert.equal(await page.locator('.practice-choices button').evaluateAll(buttons => buttons.every(button => button.disabled)), true)
    await page.screenshot({ path: `docs/preview/answer-mark-choice-${width}.png`, fullPage: true })
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'Annotations fit the viewport')
    assert.deepEqual(errors, [])
    await page.close()
  }
  console.log('PASS answer annotations: hidden before submission, green inline/slot fill answers, preserved wrong answers, phrases/alternatives/multiple blanks, open ink circles on the correct displayed choice, desktop/mobile.')
} finally { await browser.close(); await server.close() }
