import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { createServer } from 'vite'
import { browserTestVite } from './browser-test-vite.mjs'
import { mkdirSync, writeFileSync } from 'node:fs'
import { applyGrowthChangesModel } from './word-batch-test-model.mjs'
import { toStudyKey } from '../src/utils/date.js'
const require = createRequire(import.meta.url)
const { chromium } = require(process.env.STUDY_PLAYWRIGHT_PATH || 'C:/Users/15899/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright')
const server = await createServer({ ...browserTestVite('readaloud-ui'), server: { host: '127.0.0.1', port: 5207, strictPort: true, hmr: false } })
await server.listen()
const base = 'http://127.0.0.1:5207', date = toStudyKey(), user = 'readaloud-test'
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] })
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, permissions: ['microphone'], timezoneId: 'Asia/Shanghai' })
let configured = true, calls = [], failSave = false, failScore = false, profile = { revision: 0, data: { days: {} } }
const scoreFixture = { ok: true, score: 75, category: 'read_sentence', sid: 'fixture-only', words: [{ text: 'I', score: 95 }, { text: 'love', score: 65 }, { text: 'apples', score: 40 }, { text: '.', score: null }] }
await context.addInitScript(() => {
  window.__vite_plugin_react_preamble_installed__ = true
  window.$RefreshReg$ = () => {}; window.$RefreshSig$ = () => type => type
  window.__synthesisCalls = 0; window.__readEvents = []; window.__dictionary = []; window.__streams = []
  Object.defineProperty(window, 'speechSynthesis', { configurable: true, get() { window.__synthesisCalls++; throw new Error('Browser synthesis must not be used') } })
  window.Audio = class { constructor(url) { if (url) this.src = url } set src(url) { this.url = url; window.__dictionary.push(url); const params = new URL(url).searchParams; window.__readEvents.push({ text: params.get('audio'), lang: params.get('le') === 'zh' ? 'zh-CN' : 'en-US' }) } get src() { return this.url } play() { if (window.__blockAudio) return Promise.reject(new DOMException('Gesture required', 'NotAllowedError')); const ended = this.onended; this.onplaying?.(); if (!window.__slowAudio) setTimeout(() => ended?.(), 25); return Promise.resolve() } pause() {} removeAttribute() {} load() {} }
  const native = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
  navigator.mediaDevices.getUserMedia = async options => {
    if (window.__mic === 'deny') throw new DOMException('Denied', 'NotAllowedError')
    if (window.__mic === 'missing') throw new DOMException('Missing', 'NotFoundError')
    const stream = await native(options); window.__streams.push(stream)
    if (window.__mic === 'delay') await new Promise(resolve => { window.__releaseMic = resolve })
    return stream
  }
})
await context.route('https://**.api.tcloudbasegateway.com/**', async route => {
  const url = new URL(route.request().url()), body = route.request().postDataJSON()
  if (url.pathname === '/v1/functions/study-ise') {
    if (body.action === 'status') return route.fulfill({ json: { ok: true, configured, message: configured ? 'ready' : '未配置评分服务' } })
    calls.push(body)
    if (failScore) return route.fulfill({ json: { ok: false, code: 'ISE_ERROR', message: '评分连接中断，未获得分数' } })
    return route.fulfill({ json: { ...scoreFixture, sid: 'fixture-' + calls.length, category: body.text.includes(' ') ? 'read_sentence' : 'read_word', score: calls.length === 1 ? 75 : 85 } })
  }
  const name = url.pathname.split('/').at(-1)
  if (name === 'get_study_growth_since') return route.fulfill({ json: structuredClone(profile) })
  if (name === 'save_study_growth_changes') {
    if (failSave) { failSave = false; return route.fulfill({ status: 503, json: { message: 'fixture save failure' } }) }
    assert.equal(body.p_revision, profile.revision)
    profile = { revision: profile.revision + 1, data: applyGrowthChangesModel(profile.data, body.p_changes) }
    return route.fulfill({ json: true })
  }
  return route.fulfill({ json: [] })
})
const harness = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module">
import React from '/.tmp/vite-readaloud-ui/deps/react.js';import ReactDOM from '/.tmp/vite-readaloud-ui/deps/react-dom_client.js';
import Panel from '/src/components/ReadAloudPanel.jsx';import Card from '/src/components/ExerciseStudyCard.jsx';import Question from '/src/components/ExerciseQuestion.jsx';import Admin from '/src/components/ExerciseAdmin.jsx';
import PhoneticSpeaker,{wordReadAloudItem} from '/src/components/WordReadAloud.jsx';
import '/src/index.css';import '/src/management.css';import '/src/components/ExercisePractice.css';
import {browserStorage} from '/src/lib/browserStorage.js';await browserStorage.ready();
import {setReadAloudAutoPlay,readAloudSnapshot} from '/src/lib/readAloud.js';window.readState=readAloudSnapshot;
await browserStorage.setItem('study-helper-session',${JSON.stringify(user)});await browserStorage.setItem('study-growth-session:'+${JSON.stringify(user)},JSON.stringify({token:'a'.repeat(64),expires_at:'2099-01-01'}));
const root=ReactDOM.createRoot(document.getElementById('root'));let version=0;
const old={id:'old',questionType:'choice',stem:'I love apples.',options:['apple','pear'],correctIndex:0,explanation:'喜欢苹果'};
const partial={...old,id:'partial',instruction:'Read the sentence.',readAloud:{segments:[{key:'sentence',text:'I love apples.',label:'题干',lang:'en-US'},{key:'hint',text:'Read the sentence.',label:'提示',lang:'en-US'}]},autoPlay:['hint']};
window.showQuestion=({type,configured})=>root.render(React.createElement(Question,{key:++version,question:{...partial,id:'ordinary-'+type,questionType:type,stem:type==='fill'?'My sister likes __ (swim).':partial.stem,tokens:['I','swim.'],answerTokens:['I','swim.'],pairs:[{left:'good',right:'at swimming'},{left:'afraid',right:'of swimming'}],textAnswer:'swimming',readAloud:configured?partial.readAloud:undefined,autoPlay:true},selected:null,onSubmit:()=>{},onNext:()=>{}}));
const card={id:'card',itemType:'study_card',caption:'认识苹果',wordPairs:[{left:'apple',right:'apples',chinese:'苹果',phonetic:'/ˈæpəl/',readAloud:{segments:[{key:'word',text:'apple',label:'单词',word:'apple'},{key:'ipa',text:'/ˈæpəl/',label:'音标',word:'apple'},{key:'meaning',text:'苹果',label:'中文',lang:'zh-CN'}]},autoPlay:['word']}]};
window.showCard=(overrides={})=>{window.__cardComplete=false;root.render(React.createElement(Card,{key:'custom'+(++version),item:{...card,...overrides},durationMs:800,onComplete:()=>window.__cardComplete=true}));};
window.showCardPanel=()=>root.render(React.createElement(Panel,{key:'panel'+(++version),item:card}));
window.disableAuto=()=>setReadAloudAutoPlay(false);
window.showCompact=()=>root.render(React.createElement(Panel,{key:'compact'+(++version),compact:true,item:{...partial,questionType:'recording'}}));
window.show=(mode)=>{version++;const props={key:mode+version,item:mode==='old'?old:partial};if(mode==='wordcard'){const word={id:'word-apple',spelling:'apple',phonetic:'/ˈæpəl/',chinese:'苹果'};root.render(React.createElement(Card,{key:version,item:wordReadAloudItem(word),durationMs:3000,onComplete:()=>window.__cardComplete=true},React.createElement(PhoneticSpeaker,{word})));}else if(mode==='card')root.render(React.createElement(Card,{key:'card'+version,item:card,durationMs:5000,onComplete:()=>window.__cardComplete=true}));else if(mode==='question')root.render(React.createElement(Question,{key:version,question:partial,selected:null,onSubmit:()=>{},onNext:()=>{}}));else if(mode==='admin')root.render(React.createElement(Admin,{key:version,dateKey:${JSON.stringify(date)}}));else root.render(React.createElement(Panel,props));};window.show(new URLSearchParams(location.search).get('mode')||'partial');
if(new URLSearchParams(location.search).get('mode')==='compact')window.showCompact();
</script></body></html>`
await context.route(`${base}/readaloud-test**`, route => route.fulfill({ contentType: 'text/html', body: harness }))
const page = await context.newPage(), errors = []
page.setDefaultTimeout(12000); page.on('pageerror', error => errors.push(error.message))
mkdirSync('docs/preview', { recursive: true })
const shot = name => page.screenshot({ path: `docs/preview/readaloud-${name}.png`, fullPage: true })
const holdButton = () => page.getByRole('button', { name: '按住录音评分', exact: true })
const down = async () => { const bounds = await holdButton().boundingBox(); await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2); await page.mouse.down() }
const hold = async () => { await down(); await page.waitForFunction(() => document.querySelector('.readaloud-hold')?.classList.contains('recording')); await page.waitForTimeout(950); await page.mouse.up() }
const stopped = () => page.waitForFunction(() => window.__streams.every(stream => stream.getTracks().every(track => track.readyState === 'ended')))
try {
  await page.goto(`${base}/readaloud-test`, { waitUntil: 'domcontentloaded', timeout: 60000 })
  await holdButton().waitFor(); await page.waitForFunction(() => !document.querySelector('.readaloud-hold').disabled)
  assert.equal(await page.locator('select option').count(), 2)
  assert.deepEqual(await page.evaluate(() => window.__readEvents), [])
  assert.equal(await page.getByRole('checkbox', { name: '自动朗读' }).isChecked(), false)
  await page.getByRole('button', { name: '朗读此段', exact: true }).click()
  await page.waitForFunction(() => window.__readEvents.length === 1)
  assert.equal(await page.evaluate(() => window.__readEvents[0].text), 'I love apples.')
  await page.getByRole('checkbox', { name: '自动朗读' }).check()
  await page.waitForFunction(() => window.__readEvents.length === 2)
  assert.equal(await page.evaluate(() => window.__readEvents[1].text), 'Read the sentence.')
  await page.waitForFunction(() => window.__studyIndexedStorageV1.getItem('study-readaloud-autoplay-v1:readaloud-test') === 'true')
  const beforeOrdinary = await page.evaluate(() => window.__readEvents.length)
  for (const type of ['choice', 'fill', 'sentence_order', 'preposition_match', 'phrase_meaning']) {
    for (const configured of [true, false]) {
      await page.evaluate(input => window.showQuestion(input), { type, configured })
      await page.locator(`.practice-content.type-${type}`).waitFor()
      assert.equal(await page.locator('.readaloud-panel, .practice-prompt-audio, .readaloud-assessment').count(), 0, `${type} has no reading panel or recording controls`)
      await page.waitForTimeout(200)
      assert.equal(await page.evaluate(() => window.__readEvents.length), beforeOrdinary, `${type} stays silent with global autoplay enabled and autoPlay:true`)
    }
    if (type === 'fill' || type === 'choice') await shot(`ordinary-${type}-mobile`)
  }
  await page.evaluate(() => window.show('partial'))
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 })
  await page.waitForFunction(() => window.__readEvents.length === 1 && !window.readState().playing)
  assert.deepEqual(await page.evaluate(() => window.__readEvents.map(row => row.text)), ['Read the sentence.'], 'Saved autoplay plays only the configured segment after reload without a second gesture')
  assert.equal(await page.getByRole('checkbox', { name: '自动朗读' }).isChecked(), true)
  await page.goto(`${base}/readaloud-test?mode=compact`, { waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => window.__readEvents.length === 1 && !window.readState().playing)
  assert.equal(await page.getByRole('checkbox', { name: '自动播放' }).isChecked(), true)
  assert.deepEqual(await page.evaluate(() => window.__readEvents.map(row => row.text)), ['Read the sentence.'], 'Recording bubble honors saved autoplay after reopening')
  await page.getByRole('checkbox', { name: '自动播放' }).uncheck()
  await page.waitForTimeout(100)
  assert.equal(await page.evaluate(() => window.__readEvents.length), 1, 'Disabling autoplay stays silent')
  await page.evaluate(() => { window.__blockAudio = true })
  await page.getByRole('checkbox', { name: '自动播放' }).check()
  await page.getByRole('status').filter({ hasText: '浏览器阻止了播放，请点击播放按钮后重试' }).waitFor()
  assert.equal(await page.evaluate(() => window.__readEvents.length), 2, 'Re-enabling retries the current configured audio once')
  await page.waitForTimeout(200)
  assert.equal(await page.evaluate(() => window.__readEvents.length), 2, 'Blocked audio does not loop')
  await page.evaluate(() => { window.__blockAudio = false })
  await page.getByRole('button', { name: '播放示范朗读' }).click()
  await page.waitForFunction(() => !window.readState().playing)
  assert.equal(await page.getByRole('status').count(), 0, 'Manual replay clears the playback rejection')
  await shot('recording-autoplay-restored-mobile')
  await page.getByRole('checkbox', { name: '自动播放' }).uncheck()
  await page.evaluate(() => window.show('partial'))
  await page.getByRole('checkbox', { name: '自动朗读' }).uncheck()
  await page.evaluate(() => { window.__slowAudio = true })
  await page.getByRole('button', { name: '朗读此段', exact: true }).click()
  await page.getByRole('button', { name: '■ 停止朗读' }).click()
  await page.evaluate(() => { window.__slowAudio = false })
  await page.evaluate(() => { window.__mic = 'deny' }); await down(); await page.mouse.up()
  await page.getByText(/麦克风权限被拒绝/).waitFor(); assert.equal(calls.length, 0)
  await page.evaluate(() => { window.__mic = 'missing' }); await down(); await page.mouse.up()
  await page.getByText(/未找到麦克风/).waitFor()
  await page.evaluate(() => { window.__mic = 'delay' }); await down()
  await page.waitForFunction(() => !!window.__releaseMic); await page.mouse.up()
  await page.evaluate(() => { window.__mic = ''; window.__releaseMic() }); await stopped()
  await down(); await page.waitForFunction(() => document.querySelector('.readaloud-hold').classList.contains('recording')); await page.mouse.up()
  await page.getByText(/录音太短/).waitFor(); assert.equal(calls.length, 0)
  await down(); await page.waitForFunction(() => document.querySelector('.readaloud-hold').classList.contains('recording'))
  await page.mouse.move(1, 1); await page.mouse.up(); await page.getByText(/已取消录音/).waitFor(); await stopped(); assert.equal(calls.length, 0)
  await down(); await page.waitForFunction(() => document.querySelector('.readaloud-hold').classList.contains('recording'))
  await page.waitForTimeout(350); await shot('recording-mobile'); await page.waitForTimeout(600); await page.mouse.up()
  await page.getByText('评分已保存，可在家长管理中查看').waitFor(); await stopped()
  assert.equal(calls.length, 1); assert.equal(calls[0].sampleRate, 16000)
  assert(Buffer.from(calls[0].audio, 'base64').length > 19200)
  assert.equal(Buffer.from(calls[0].audio, 'base64').length % 2, 0)
  assert.equal(await page.locator('.readaloud-words .good').count(), 1)
  assert.equal(await page.locator('.readaloud-words .fair').count(), 1)
  assert.equal(await page.locator('.readaloud-words .poor').count(), 1)
  assert.equal(await page.locator('.readaloud-words .unknown').count(), 1)
  await shot('score-mobile')
  failSave = true; await hold(); await page.getByText(/记录保存失败/).waitFor()
  await page.getByRole('button', { name: '重试保存分数', exact: true }).click()
  await page.getByText('评分已保存，可在家长管理中查看').waitFor()
  assert.equal(calls.length, 2, 'Save retry must not bill another assessment')
  failScore = true; await hold(); await page.getByText(/评分连接中断/).waitFor(); failScore = false
  assert.equal(Object.keys(profile.data.days[date].pronunciationRecords).length, 2)
  await page.evaluate(() => window.showCardPanel())
  await page.getByLabel('选择朗读部分').selectOption('pair0.ipa')
  await page.getByRole('button', { name: '朗读此段', exact: true }).click()
  await page.waitForFunction(() => window.__dictionary.some(url => url.includes('audio=apple')))
  await hold(); await page.getByText('评分已保存，可在家长管理中查看').waitFor()
  assert.equal(calls.at(-1).text, 'apple')
  await page.getByLabel('选择朗读部分').selectOption('pair0.meaning')
  await page.getByRole('button', { name: '朗读此段', exact: true }).click()
  await page.waitForFunction(() => window.__readEvents.some(row => row.text === '苹果' && row.lang === 'zh-CN'))
  await page.evaluate(() => { window.__slowAudio = true; window.__readEvents = []; return window.disableAuto() })
  await page.evaluate(() => window.showCard())
  await page.waitForFunction(() => window.__readEvents.length === 1)
  assert.deepEqual(await page.evaluate(() => window.__readEvents.map(row => row.text)), ['apple'], 'Per-pair JSON autoplay works with the global switch off')
  assert.equal(await page.locator('.readaloud-panel, .readaloud-toolbar, .readaloud-segment, .readaloud-text, .readaloud-assessment, select, input[type=checkbox]').count(), 0)
  await page.waitForTimeout(1000)
  assert.equal(await page.evaluate(() => window.__cardComplete), false, 'The card stays visible while configured audio plays')
  await page.getByRole('button', { name: '暂停预学卡' }).click()
  await page.waitForFunction(() => !window.readState().playing)
  await page.waitForTimeout(900)
  assert.equal(await page.evaluate(() => window.__cardComplete), false, 'Pause stops audio and the countdown')
  await shot('study-card-mobile')
  await page.evaluate(() => { window.__slowAudio = false })
  await page.getByRole('button', { name: '继续预学卡' }).click()
  await page.waitForFunction(() => window.__cardComplete)
  assert.deepEqual(await page.evaluate(() => window.__readEvents.map(row => row.text)), ['apple', 'apple'], 'Continue restarts only the interrupted configured audio')
  const custom = { readAloud: { segments: [{ key: 'target', text: 'Britain', lang: 'en-US' }, { key: 'unused', text: 'mountain', lang: 'en-US' }] }, autoPlay: ['target'] }
  await page.evaluate(() => { window.__readEvents = [] })
  await page.evaluate(value => window.showCard(value), custom)
  await page.waitForFunction(() => window.__cardComplete)
  assert.deepEqual(await page.evaluate(() => window.__readEvents.map(row => row.text)), ['Britain'], 'Card-level JSON overrides the caption and pair defaults, and only selected keys play')
  for (const config of [{ readAloud: false, autoPlay: true }, { readAloud: { segments: [] }, autoPlay: true }, { ...custom, autoPlay: false }, { ...custom, autoPlay: [] }, { wordPairs: [] }]) {
    await page.evaluate(() => { window.__readEvents = [] })
    await page.evaluate(value => window.showCard(value), config)
    await page.waitForFunction(() => window.__cardComplete)
    assert.deepEqual(await page.evaluate(() => window.__readEvents), [], 'Disabled or absent JSON autoplay stays silent')
  }
  await page.evaluate(() => { window.__slowAudio = true; window.showCard() })
  await page.waitForFunction(() => window.readState().playing)
  await page.evaluate(() => window.showQuestion({ type: 'choice', configured: false }))
  await page.waitForFunction(() => !window.readState().playing)
  await page.evaluate(() => { window.__slowAudio = false })
  await page.evaluate(() => window.show('wordcard')); await page.getByRole('button', { name: '暂停预学卡' }).click()
  const dictionaryCount = await page.evaluate(() => window.__dictionary.length)
  await page.getByRole('button', { name: '朗读音标对应单词 apple' }).click()
  await page.waitForFunction(count => window.__dictionary.length > count, dictionaryCount)
  assert.equal(await page.locator('.readaloud-panel, select, input[type=checkbox]').count(), 0, 'New word cards also have no reading panel')
  const autoStart = await page.evaluate(() => ({ dictionary: window.__dictionary.length, events: window.__readEvents.length }))
  await page.evaluate(() => window.show('wordcard'))
  await page.waitForFunction(start => window.__readEvents.length >= start.events + 3, autoStart)
  assert.deepEqual(await page.evaluate(start => window.__readEvents.slice(start.events).map(row => row.text), autoStart), ['apple', 'apple', '苹果'])
  await page.getByRole('button', { name: '暂停预学卡' }).click()
  await shot('new-word-card-mobile')
  await page.evaluate(() => window.show('old')); assert((await page.locator('select option').count()) >= 6)
  configured = false; await page.evaluate(() => window.show('partial'))
  await page.getByText('未配置评分服务', { exact: true }).waitFor(); assert(await holdButton().isDisabled())
  await page.getByRole('button', { name: '朗读此段', exact: true }).click()
  await shot('unconfigured-mobile')
  await page.evaluate(() => window.show('admin')); await page.getByRole('button', { name: '🎙️ 朗读评分' }).click()
  await page.locator('.pronunciation-word-score').first().waitFor()
  assert.equal(await page.getByRole('list', { name: '单词评分' }).count(), 1)
  assert.equal(await page.locator('.pronunciation-word-score').count(), 12, 'All word scores share one wrapping box')
  assert.equal(await page.locator('.pronunciation-report-summary strong').first().innerText(), '3')
  assert((await page.locator('.pronunciation-word-score').first().getAttribute('title')).includes('apple'), 'Record details remain available on hover')
  assert.equal(await page.locator('.pronunciation-report-summary strong').nth(1).innerText(), '81.7')
  await shot('parent-mobile'); assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
  await page.setViewportSize({ width: 1440, height: 1000 }); await shot('parent-desktop')
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
  assert.deepEqual(errors, [])
  writeFileSync('docs/validation/readaloud-browser-result.json', JSON.stringify({ at: new Date().toISOString(), pass: true, assessments: calls.length, stored: 3, scoreSource: 'Explicit isolated fixtures, not live ISE', realAudio: 'MediaRecorder + browser AudioContext 16k PCM conversion', screenshots: 'docs/preview/readaloud-*.png' }, null, 2))
  assert.equal(await page.evaluate(() => window.__synthesisCalls), 0, 'Browser synthesis must remain unused')
  console.log('PASS readaloud browser: segments, legacy, English/Chinese/IPA word playback, autoplay gesture/toggle/stop, real MediaRecorder PCM, short/deny/missing/delayed/cancel, score colors, retry without duplicate scoring, parent records/average, mobile/desktop. Scoring API is isolated fixture data; not live ISE.')
} catch (error) { await shot('failure'); throw error }
finally { await context.close(); await browser.close(); await server.close() }
