import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdirSync, writeFileSync } from 'node:fs'
import { createServer } from 'vite'
import { browserTestVite } from './browser-test-vite.mjs'
const require = createRequire(import.meta.url)
const { chromium } = require('C:/Users/15899/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright')
const server = await createServer({ ...browserTestVite('youdao'), server: { host: '127.0.0.1', port: 5209, strictPort: true, hmr: false } })
await server.listen()
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
const errors = []
page.on('pageerror', error => {errors.push(error.message); console.error('PAGEERROR',error.message)})
page.on('console', m=>{if(m.type()==='error')console.error('BROWSER',m.text())})
await page.addInitScript(() => {
  window.__vite_plugin_react_preamble_installed__ = true; window.$RefreshReg$ = () => {}; window.$RefreshSig$ = () => type => type
  window.__mode = 'whole'; window.__clips = []; window.__players = 0; window.__synthesisCalls = 0
  for (const name of ['speechSynthesis', 'SpeechSynthesisUtterance']) Object.defineProperty(window, name, { get() { window.__synthesisCalls++; throw Error('Synthesis forbidden') } })
  window.Audio = class {
    constructor() { window.__players++ }
    set src(url) { this.url = url; this.text = new URL(url).searchParams.get('audio'); window.__clips.push(this.text) }
    play() {
      const text = this.text, mode = window.__mode
      if (mode === 'interrupted') return Promise.reject(new DOMException('Media interrupted', 'AbortError'))
      if (mode === 'blocked') return Promise.reject(new DOMException('Blocked', 'NotAllowedError'))
      if (mode === 'slow') return Promise.resolve()
      const fail = mode === 'missing' || text === 'unavailable' || mode === 'words' && /\s/.test(text) || mode === 'characters' && [...text].length > 1
      setTimeout(() => { if (fail) this.onerror?.(); else { this.onplaying?.(); this.onended?.() } }, 10)
      return Promise.resolve()
    }
    pause() {} removeAttribute() {} load() {}
  }
})
await page.route('https://**.api.tcloudbasegateway.com/**', route => route.fulfill({ json: { ok: true, configured: false } }))
await page.route('http://127.0.0.1:5209/youdao-test', route => route.fulfill({ contentType: 'text/html', body: `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module">
import React from '/.tmp/vite-youdao/deps/react.js';import ReactDOM from '/.tmp/vite-youdao/deps/react-dom_client.js';
import Panel from '/src/components/ReadAloudPanel.jsx';import WordSpeaker,{playWord} from '/src/components/WordSpeaker.jsx';import {ExerciseSpeaker} from '/src/components/ExerciseQuestion.jsx';
import {readAloudSnapshot,playReadAloud,stopReadAloud} from '/src/lib/readAloud.js';import {browserStorage} from '/src/lib/browserStorage.js';import '/src/components/ReadAloudPanel.css';
await browserStorage.ready();window.snapshot=readAloudSnapshot;window.play=playReadAloud;window.stop=stopReadAloud;window.playWord=playWord;
const root=ReactDOM.createRoot(document.getElementById('root'));let version=0;
window.show=(kind='panel', segments=[{key:'sentence',label:'句子',text:'I love apples.',lang:'en-US'}], autoPlay=false)=>{
 const item={id:'fixture-'+(++version),questionType:'recording',readAloud:{segments},autoPlay};
 root.render(kind==='word'?React.createElement(WordSpeaker,{word:{id:'apple',spelling:'apple'}}):kind==='exercise'?React.createElement(ExerciseSpeaker,{text:'I love apples.'}):React.createElement(Panel,{key:version,item}));
};window.show();
</script></body></html>` }))
const done = () => page.waitForFunction(() => window.snapshot && !window.snapshot().playing && window.snapshot().results.length)
const mode = value => page.evaluate(value => { window.__mode = value; window.__clips = [] }, value)
const show = (text, autoPlay = false) => page.evaluate(({ text, autoPlay }) => window.show('panel', [{key:'hint',label:'提示',text,lang:/[\u4e00-\u9fff]/.test(text)?'zh-CN':'en-US'}],autoPlay), { text, autoPlay })
const play = () => page.getByRole('button', {name:'朗读此段',exact:true}).click()
const cases = []
mkdirSync('docs/preview', {recursive:true});mkdirSync('docs/validation',{recursive:true})
try {
 await page.goto('http://127.0.0.1:5209/youdao-test', {waitUntil:'domcontentloaded',timeout:60000});await page.getByRole('button',{name:'朗读此段',exact:true}).waitFor()
 await play();await done();assert.equal((await page.evaluate(()=>window.snapshot())).results[0].mode,'whole');cases.push('整段')
 await mode('words');await play();await done();assert.deepEqual((await page.evaluate(()=>window.snapshot())).results[0].clips,['I','love','apples']);cases.push('英文分词')
 await mode('characters');await show('苹果');await play();await done();assert.equal((await page.evaluate(()=>window.snapshot())).results[0].mode,'characters');assert.deepEqual((await page.evaluate(()=>window.snapshot())).results[0].clips,['苹','果']);cases.push('中文分字')
 await mode('missing');await show('先读句子，再选择答案。');await play();await done();await page.getByText('提示：暂无朗读音频',{exact:true}).waitFor();await page.screenshot({path:'docs/preview/youdao-unavailable-mobile.png',fullPage:true});cases.push('长中文无音频显示')
 await mode('whole');await page.evaluate(()=>window.show('panel',[{key:'bad',label:'失败段',text:'unavailable'},{key:'good',label:'后续段',text:'apple'}]));await page.getByRole('button',{name:'🔊 朗读全部',exact:true}).click();await done()
 const rows=await page.evaluate(()=>window.snapshot().results);assert.equal(rows[0].error,'暂无朗读音频');assert.equal(rows[1].mode,'whole');await page.getByText('失败段：暂无朗读音频',{exact:true}).waitFor();cases.push('失败段继续后续段')
 await page.getByLabel('选择朗读部分').selectOption('good');await play();await done();assert.equal((await page.evaluate(()=>window.snapshot())).results.length,1);assert.equal((await page.evaluate(()=>window.snapshot())).results[0].key,'good');cases.push('分段选择')
 await show('apple',['hint']);await page.getByRole('checkbox',{name:'自动朗读'}).check();await done();assert.equal((await page.evaluate(()=>window.snapshot())).results[0].key,'hint');await page.getByRole('checkbox',{name:'自动朗读'}).uncheck();await page.waitForFunction(()=>window.__studyIndexedStorageV1.getItem('study-readaloud-autoplay-v1:guest')==='false');cases.push('自动播放字段')
 await mode('missing');await page.getByRole('checkbox',{name:'自动朗读'}).check();await page.waitForFunction(()=>window.__studyIndexedStorageV1.getItem('study-readaloud-autoplay-v1:guest')==='true');await show('先读句子，再选择答案。',['hint']);await page.getByText('提示：暂无朗读音频',{exact:true}).waitFor();await page.getByRole('checkbox',{name:'自动朗读'}).uncheck();await page.waitForFunction(()=>window.__studyIndexedStorageV1.getItem('study-readaloud-autoplay-v1:guest')==='false');cases.push('自动播放失败明确显示')
 await mode('interrupted');await show('apple');await play();await done();await page.getByText('提示：暂无朗读音频',{exact:true}).waitFor();cases.push('媒体中断不得静默取消')
 await mode('slow');await play();await page.getByRole('button',{name:'■ 停止朗读',exact:true}).click();assert.equal(await page.evaluate(()=>window.snapshot().playing),false);cases.push('停止与取消')
 await mode('blocked');await play();await done();await page.getByText(/浏览器阻止了播放/).waitFor();assert.equal(await page.evaluate(()=>window.__clips.length),1);cases.push('手势阻止不降级')
 await mode('missing');await page.evaluate(()=>window.show('word'));await page.getByRole('button',{name:'朗读 apple',exact:true}).click();await done();await page.getByText('apple：暂无朗读音频',{exact:true}).waitFor();cases.push('单词按钮无音频显示')
 await mode('whole');await page.evaluate(()=>window.show('word'));await page.evaluate(()=>window.playWord({id:'apple',spelling:'apple'}));await done();assert.equal((await page.evaluate(()=>window.snapshot())).results[0].mode,'whole');cases.push('旧自动单词统一入口')
 await mode('missing');await page.evaluate(()=>window.show('exercise'));await page.getByRole('button',{name:'朗读句子',exact:true}).click();await done();await page.getByText('暂无朗读音频',{exact:true}).waitFor();cases.push('旧习题按钮无音频显示')
 assert.equal(await page.evaluate(()=>window.__players),1);assert.equal(await page.evaluate(()=>window.__synthesisCalls),0);assert.deepEqual(errors,[])
 writeFileSync('docs/validation/youdao-fallback-browser.json',JSON.stringify({at:new Date().toISOString(),pass:true,cases,source:'Controlled Audio fixtures for error branches; not real Youdao coverage',players:1,synthesisCalls:0},null,2))
 console.log('PASS Youdao browser fault branches: '+cases.join('、'))
} catch(error) {console.error({errors});await page.screenshot({path:'docs/preview/youdao-failure.png',fullPage:true});throw error} finally {await browser.close();await server.close()}

