// Real native HTMLAudioElement playback. Deliberate request failures are labelled.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdirSync, writeFileSync } from 'node:fs'
import { createServer } from 'vite'
import { browserTestVite } from './browser-test-vite.mjs'
const require = createRequire(import.meta.url)
const { chromium } = require('C:/Users/15899/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright')
const server = await createServer({ ...browserTestVite('real-audio'), server: { host: '127.0.0.1', port: 5208, strictPort: true, hmr: false } })
await server.listen()
const channel = process.argv.find(arg=>arg.startsWith('--channel='))?.split('=')[1] || 'msedge'
const browser = await chromium.launch({ channel, headless: !process.argv.includes('--headed') })
const page = await browser.newPage({ viewport: { width: 1000, height: 850 } })
page.setDefaultTimeout(15000)
let blocked = new Set(), blockAll = false
const results = [], failures = [], pageErrors = []
page.on('pageerror',error=>pageErrors.push(error.message))
await page.addInitScript(() => {
 window.__vite_plugin_react_preamble_installed__=true;window.$RefreshReg$=()=>{};window.$RefreshSig$=()=>type=>type
 window.__actualAudio=[];window.__synthesisCalls=0
 const NativeAudio=window.Audio
 window.Audio=function(url) {const audio=new NativeAudio(url);for(const event of ['playing','ended','error'])audio.addEventListener(event,()=>window.__actualAudio.push({url:audio.currentSrc||audio.src,event,at:performance.now()}));return audio}
 for(const name of ['speechSynthesis','SpeechSynthesisUtterance'])Object.defineProperty(window,name,{get(){window.__synthesisCalls++;throw Error('Synthesis forbidden')}})
})
await page.route('https://dict.youdao.com/**',route=>{
 const text=new URL(route.request().url()).searchParams.get('audio')
 return blockAll||blocked.has(text)?route.abort('failed'):route.continue()
})
await page.route('https://**.api.tcloudbasegateway.com/**',route=>route.fulfill({json:{ok:true,configured:false}}))
await page.route('http://127.0.0.1:5208/audio-test',route=>route.fulfill({contentType:'text/html',body:`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module">
import React from '/.tmp/vite-real-audio/deps/react.js';import ReactDOM from '/.tmp/vite-real-audio/deps/react-dom_client.js';import Panel from '/src/components/ReadAloudPanel.jsx';import WordSpeaker from '/src/components/WordSpeaker.jsx';import {readAloudSnapshot} from '/src/lib/readAloud.js';import {browserStorage} from '/src/lib/browserStorage.js';import '/src/components/ReadAloudPanel.css';
await browserStorage.ready();window.snapshot=readAloudSnapshot;const root=ReactDOM.createRoot(document.getElementById('root'));let version=0;
window.show=(segment,kind='panel')=>{const item={id:'real-'+(++version),questionType:'recording',readAloud:{segments:[{key:'sample',label:'测试段',...segment}]}};window.owner='readaloud:'+item.id;root.render(kind==='word'?React.createElement(WordSpeaker,{word:{id:'real-word',spelling:segment.text}}):React.createElement(Panel,{key:version,item}));};window.show({text:'apple'});
</script></body></html>`}))
mkdirSync('docs/validation',{recursive:true});mkdirSync('docs/preview',{recursive:true})
try {
 await page.goto('http://127.0.0.1:5208/audio-test',{waitUntil:'domcontentloaded',timeout:60000})
 const samples=[
  {name:'单词按钮',text:'apple',kind:'word'},
  {name:'音标对应词',text:'/ˈæpəl/',word:'apple'},
  {name:'英文句子',text:'I love apples.',lang:'en-US'},
  {name:'中文词语',text:'苹果',lang:'zh-CN'},
  {name:'此前失败的长中文提示',text:'先读句子，再选择答案。',lang:'zh-CN'},
  {name:'强制整段失败后英文分词',text:'I love apples.',lang:'en-US',block:['I love apples.'],expected:'words'},
  {name:'强制词语失败后中文分字',text:'你好',lang:'zh-CN',block:['你好'],expected:'characters'},
  {name:'强制全部音源不可用',text:'先读句子，再选择答案。',lang:'zh-CN',blockAll:true,expected:'unavailable'}
 ]
 for(const sample of samples) {
  blocked=new Set(sample.block||[]);blockAll=sample.blockAll||false
  const start=await page.evaluate(()=>window.__actualAudio.length)
  await page.evaluate(({text,word,lang,kind})=>window.show({text,word,lang},kind),sample)
  const button=sample.kind==='word'?page.getByRole('button',{name:'朗读 apple',exact:true}):page.getByRole('button',{name:'朗读此段',exact:true})
  await button.click()
  await page.waitForFunction(kind=>{const s=window.snapshot();return !s.playing&&s.results.length&&s.resultOwner===(kind==='word'?'word-speaker:real-word':window.owner)},sample.kind,{timeout:90000})
  const state=await page.evaluate(()=>window.snapshot())
  const events=await page.evaluate(start=>window.__actualAudio.slice(start),start)
  const unavailable=state.results[0].error==='暂无朗读音频'
  const visible=unavailable?await page.getByText(/暂无朗读音频/).isVisible():false
  const result={name:sample.name,text:sample.text,word:sample.word,forced:!!sample.block||!!sample.blockAll,status:unavailable?'unavailable':'audio',visibleUnavailable:visible,...state.results[0],events}
  results.push(result)
  try {
   if(unavailable)assert(visible,'Missing audio must be visible')
   else {assert.equal(state.error,'');assert(events.some(e=>e.event==='playing'));assert(events.some(e=>e.event==='ended'))}
   if(sample.expected==='unavailable')assert(unavailable)
   else if(sample.expected)assert.equal(result.mode,sample.expected)
   else if(sample.lang!=='zh-CN')assert(!unavailable,'English word / IPA / sentence must play real audio')
  } catch(error) {failures.push({name:sample.name,message:error.message})}
  if(sample.name==='此前失败的长中文提示'||sample.blockAll)await page.screenshot({path:'docs/preview/youdao-real-'+(sample.blockAll?'unavailable':'long-hint')+'.png',fullPage:true})
  console.log(JSON.stringify({name:sample.name,status:result.status,mode:result.mode,error:result.error,clips:result.clips}))
 }
 assert.deepEqual(pageErrors,[])
 assert.equal(await page.evaluate(()=>window.__synthesisCalls),0)
} catch(error) {failures.push({message:error.message})}
finally {
 const report={at:new Date().toISOString(),channel,headed:process.argv.includes('--headed'),pass:failures.length===0,results,failures,pageErrors,synthesisCalls:await page.evaluate(()=>window.__synthesisCalls).catch(()=>null),listening:'Native playing/ended events; no mocked successful audio and no human sound-quality judgment. Forced network failures are labelled separately.'}
 writeFileSync('docs/validation/readaloud-real-audio.json',JSON.stringify(report,null,2)+'\n')
 await browser.close();await server.close()
}
assert.equal(failures.length,0,JSON.stringify(failures))
console.log('PASS real Youdao audio and visible unavailable states; no synthesis access.')
