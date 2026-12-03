import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdirSync, readdirSync } from 'node:fs'
import { createServer } from 'vite'
const require = createRequire(import.meta.url)
const { chromium } = require(process.env.STUDY_PLAYWRIGHT_PATH || 'C:/Users/15899/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright')
const server = await createServer({ server: { host: '127.0.0.1', port: 5198, strictPort: true } })
await server.listen()
const browser = await chromium.launch({ channel: process.env.STUDY_BROWSER_CHANNEL || 'msedge', headless: true })
const production = process.env.STUDY_KEYBOARD_PRODUCTION_URL?.replace(/\/$/, '')
const assets = production ? readdirSync('dist-cloudbase/assets') : []
const productionIndex = assets.find(file => /^index-.*\.js$/.test(file))
const productionQuestion = assets.find(file => /^ExerciseQuestion-.*\.js$/.test(file))
const productionStyles = assets.filter(file => /^(App|ExerciseQuestion|ExercisePractice)-.*\.css$/.test(file))
try {
  for (const width of [320, 390, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: 844 }, isMobile: width <= 390, hasTouch: width <= 390 })
    const errors = []
    page.on('pageerror', error => { errors.push(error.message); console.error(error.message) })
    await page.addInitScript(() => { window.__vite_plugin_react_preamble_installed__ = true; window.$RefreshReg$ = () => {}; window.$RefreshSig$ = () => type => type })
    if (production) {
      await page.route('https://**/*', async route => {
        const url = route.request().url()
        if (!url.startsWith(production + '/assets/')) return route.abort()
        if (url === `${production}/assets/${productionIndex}`) {
          const response = await route.fetch()
          const code = await response.text()
          const reactDom = code.match(/const \w+=(\w+)\.createRoot\(document\.getElementById\("root"\)\)/)?.[1]
          assert(reactDom, 'Find ReactDOM export in deployed bundle')
          return route.fulfill({ response, body: code + `\nexport {${reactDom} as __testReactDOM};`, headers: { ...response.headers(), 'access-control-allow-origin': '*' } })
        }
        return route.continue()
      })
    }
    const imports = production ? `import {d as React,__testReactDOM as ReactDOM} from '${production}/assets/${productionIndex}';import {E as Question} from '${production}/assets/${productionQuestion}';` : `import React from '/node_modules/.vite/deps/react.js';import ReactDOM from '/node_modules/.vite/deps/react-dom_client.js';import Question from '/src/components/ExerciseQuestion.jsx';import '/src/index.css';import '/src/kids-colorful.css';import '/src/learning-layout.css';import '/src/learning-theme.css';import '/src/components/ExercisePractice.css';`
    await page.route('http://127.0.0.1:5198/keyboard-test', route => route.fulfill({ contentType: 'text/html', body: `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">${productionStyles.map(file => `<link rel="stylesheet" href="${production}/assets/${file}">`).join('')}</head><body><div id="root" style="display:none"></div><div id="keyboard-root"></div><script type="module">
${imports}
window.submitted=[];window.drafts={};const root=ReactDOM.createRoot(document.getElementById('keyboard-root'));
window.renderQuestions=(generation=0,multi=false)=>root.render(React.createElement('div',{className:'exercise-page practice-redesign'},React.createElement('main',{className:'exercise-page-main'},React.createElement(Question,{key:generation,question:{id:generation,questionType:'fill',stem:multi?'I ___ with ___':'Keyboard',textAnswer:multi?'play guitar':'A b?b|other',setQuestionNumber:generation+1},selected:null,result:null,busy:false,onSubmit:value=>window.submitted.push({index:generation,value}),onDraftChange:draft=>window.drafts[generation]=draft}))));window.renderQuestions();</script></body></html>` }))
    await page.goto('http://127.0.0.1:5198/keyboard-test')
    await page.locator('.exercise-fill-slot').first().waitFor()
    assert.equal(await page.getByRole('group', { name: '英文键盘' }).count(), 1, 'Keyboard is ready as soon as the question opens')
    assert.deepEqual(errors, [], 'No browser errors')
    assert.equal(await page.locator('#keyboard-root input, #keyboard-root textarea').count(), 0, 'Answer is not an editable or focusable field')
    const key = name => page.getByRole('button', { name, exact: true })
    const slots = page.locator('.exercise-fill-slot')
    await slots.first().click()
    assert.equal(await page.evaluate(() => document.activeElement === document.body), true, 'Clicking an answer display does not focus an editor')
    await page.keyboard.type('中文abc')
    assert.equal(await slots.first().innerText(), '　', 'Physical keyboard input cannot change the display-only answer')
    await key('大小写切换').click(); await key('输入 A').click()
    await key('大小写切换').click(); await key('空格').click(); await key('输入 b').click()
    await key('输入 ?').click(); await key('输入 b').click(); await key('输入 z').click(); await key('退格').click()
    assert.equal(await slots.first().innerText(), 'A b?b')
    assert.equal(await key('输入 |').count(), 0)
    await key('提交').click()
    assert.deepEqual(await page.evaluate(() => window.submitted), [{ index: 0, value: 'A b?b' }])
    await page.evaluate(() => window.renderQuestions(1, true))
    await page.waitForFunction(() => document.querySelectorAll('#keyboard-root .exercise-fill-slot').length === 2)
    assert.equal(await key('下一个空').count(), 1, 'Multi-blank question provides a next-blank key')
    assert.equal(await key('输入 ?').count(), 0, 'No unnecessary punctuation on plain answers')
    const multiSlots = page.locator('.exercise-fill-slot')
    for (const character of 'play') await key(`输入 ${character}`).click()
    await key('下一个空').click()
    for (const character of 'guitar') await key(`输入 ${character}`).click()
    for (let index = 0; index < 6; index++) await key('退格').click()
    await key('退格').click()
    assert.equal(await multiSlots.nth(1).innerText(), '　', 'Backspace from an empty blank returns to the previous blank')
    assert.equal(await multiSlots.first().innerText(), 'pla')
    await key('输入 y').click()
    await key('下一个空').click()
    for (const character of 'guitar') await key(`输入 ${character}`).click()
    await key('提交').click()
    assert.deepEqual(await page.evaluate(() => window.submitted), [{ index: 0, value: 'A b?b' }, { index: 1, value: 'play guitar' }])
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'Keyboard fits viewport')
    assert.equal(await page.locator('.exercise-english-keyboard button').evaluateAll(buttons => buttons.every(button => { const bounds = button.getBoundingClientRect(); return bounds.left >= 0 && bounds.right <= innerWidth })), true, 'Every key stays inside viewport')
    mkdirSync('docs/preview', { recursive: true })
    await page.screenshot({ path: `docs/preview/exercise-keyboard-${production ? 'production-' : ''}${width}.png`, fullPage: true, animations: 'disabled', timeout: 60000 })
    await page.evaluate(() => window.renderQuestions(2))
    await page.waitForFunction(() => document.querySelector('#keyboard-root .exercise-fill-slot'))
    assert.equal(await page.locator('#keyboard-root .exercise-fill-slot').first().innerText(), '　', 'New question does not inherit the previous answer')
    assert.equal(await page.getByRole('group', { name: '英文键盘' }).count(), 1)
    await page.close()
  }
  console.log('PASS keyboard: mobile/desktop readonly entry, case, space, backspace, punctuation, submit, multiple inputs, question reset, viewport.')
} finally { await browser.close(); await server.close() }
