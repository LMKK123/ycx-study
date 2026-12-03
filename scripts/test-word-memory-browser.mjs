import assert from 'node:assert/strict'
import { readFile, mkdir } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { buildWordInsights } from '../src/lib/wordInsights.js'
import { scheduleWordMemory } from '../src/lib/wordMemory.js'
const require = createRequire(import.meta.url)
const { chromium } = require(process.env.STUDY_PLAYWRIGHT_PATH || 'playwright')
const base = process.env.STUDY_PREVIEW_URL || 'http://127.0.0.1:5175'
const history = JSON.parse(await readFile('.tmp/memory-validation/history-all.json','utf8'))
const logs = history.filter(log => ['ocean','example','green'].includes(log.spelling))
const words = [...new Map(logs.map(log=>[log.word_id,{id:log.word_id,spelling:log.spelling,chinese:{ocean:'海洋',example:'例子；实例',green:'绿色的'}[log.spelling]}])).values()]
let reviewed = scheduleWordMemory(null,{learner_id:'preview',word_id:'reviewed'},true,0,'2026-10-10T02:00:00Z')
reviewed = scheduleWordMemory(reviewed.card,reviewed.state,true,0,'2026-10-11T02:00:00Z')
words.push({id:'reviewed',spelling:'remember',chinese:'记得'})
const data = buildWordInsights(words,[],logs,'2026-10-17',{now:'2026-10-17T15:00:00Z',cards:{reviewed:reviewed.card}})
const browser = await chromium.launch({channel:'msedge',headless:true})
const context = await browser.newContext({viewport:{width:1440,height:1100},timezoneId:'Asia/Shanghai'})
await context.addInitScript(data=>{window.__memoryData=data},data)
await context.route('https://**/*',route=>route.abort())
await context.route(`${base}/memory-metrics-test`,route=>route.fulfill({contentType:'text/html',body:`<div id="root"></div><script type="module">
import RefreshRuntime from '/@react-refresh';RefreshRuntime.injectIntoGlobalHook(window);window.$RefreshReg$=()=>{};window.$RefreshSig$=()=>type=>type;window.__vite_plugin_react_preamble_installed__=true;
</script><script type="module" src="/@vite/client"></script><script type="module">
import React from '/node_modules/.vite/deps/react.js';import ReactDOM from '/node_modules/.vite/deps/react-dom_client.js';
import WordInsights from '/src/components/WordInsights.jsx';import '/src/index.css';import '/src/kids-colorful.css';import '/src/learning-layout.css';import '/src/learning-theme.css';import '/src/management.css';import '/src/home-theme.css';import '/src/classroom.css';
ReactDOM.createRoot(document.getElementById('root')).render(React.createElement('main',{className:'studio-main'},React.createElement(WordInsights,{data:window.__memoryData})));
</script>`}))
const page = await context.newPage(), errors=[]
page.on('pageerror',error=>errors.push(error.message))
await mkdir('docs/preview',{recursive:true})
try {
  await page.goto(`${base}/memory-metrics-test`)
  await page.getByRole('heading',{name:'单词巩固排行'}).waitFor()
  const ocean=page.locator('.word-insight-row').filter({has:page.getByText('ocean',{exact:true})})
  assert.match(await ocean.innerText(),/重新学习/)
  assert.match(await ocean.innerText(),/稳定性.*小时/)
  assert.doesNotMatch(await ocean.innerText(),/%/,'Relearning is shown as a phase, not a tiny mastery percentage')
  assert.match(await page.locator('.word-insight-row').filter({has:page.getByText('remember',{exact:true})}).innerText(),/预计回忆.*%/)
  await page.screenshot({path:'docs/preview/word-memory-desktop.png',fullPage:true})
  await page.setViewportSize({width:390,height:844})
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
  await page.getByRole('button',{name:/查看全部单词记忆状态/}).click()
  await page.getByRole('heading',{name:'全部单词记忆状态'}).waitFor()
  assert.equal(await page.locator('[role="dialog"]').evaluate(el=>{const box=el.getBoundingClientRect();return box.left>=0 && box.right<=innerWidth && el.scrollWidth<=el.clientWidth}),true,'The dialog and its content must fit, not merely hide page overflow')
  assert.match(await page.locator('.word-insight-explain').innerText(),/90%.*今日过关进度独立/)
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
  await page.screenshot({path:'docs/preview/word-memory-mobile.png',fullPage:true})
  await page.getByLabel('选择记忆状态日期').fill('2026-10-16')
  await page.getByRole('button',{name:/只看稳定性提高/}).click()
  assert.ok(await page.locator('.word-insight-all-list .word-insight-row').count())
  assert.deepEqual(errors,[])
  console.log('Memory UI passed: real-history relearning phases, time-unit stability, review recall probability, historical date view and 390px/1440px layout.')
} finally { await browser.close() }
