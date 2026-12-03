import assert from 'node:assert/strict'
import {mkdir} from 'node:fs/promises'
import {createRequire} from 'node:module'
import {createServer} from 'vite'
import {browserTestVite} from './browser-test-vite.mjs'
const require=createRequire(import.meta.url)
const {chromium}=require('../.tmp/cloudbase-publish/browser-runtime/node_modules/playwright')
const server=await createServer({...browserTestVite('collection-seasons'),server:{host:'127.0.0.1',port:5194,strictPort:true,hmr:false}})
await server.listen()
let browser
try{
browser=await chromium.launch({channel:'msedge',headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']})
const page=await browser.newPage({viewport:{width:1440,height:1000}})
await page.clock.setFixedTime(new Date('2026-11-02T00:00:00Z'))
const errors=[];page.on('pageerror',e=>errors.push(e.message))
await page.route('**/src/lib/auth*',r=>r.fulfill({contentType:'text/javascript',body:"export const getCurrentUser=()=> 'me'"}))
await page.route('**/src/store/growth*',r=>r.fulfill({contentType:'text/javascript',body:`
 const state=window.fixture={days:{},inventory:{voyager:1,rocket:3,dragon:1},slots:{0:'voyager',5:'rocket'},lights:{rocket:2},draws:[]};
 export const emptyGrowth=()=>state,getGrowth=async()=>state,availableTickets=()=>[],getStorageMode=()=> 'cloud',REWARDS=[];
 export const drawReward=async()=>{throw Error('unexpected write')},placeCollectible=async()=>{throw Error('unexpected write')},upgradeCollectible=async()=>{throw Error('unexpected write')};`}))
await page.route('**/src/store/classmates*',r=>r.fulfill({contentType:'text/javascript',body:`export const getCollectionRoom=async()=>({members:[{username:'friend',collection:{inventory:{rocket:1,'phoenix-bird':2},slots:{7:'rocket'},lights:{}}}]})`}))
await page.route('**/src/components/CollectiblePreview3D*',r=>r.fulfill({contentType:'text/javascript',body:`import React from '/.tmp/vite-collection-seasons/deps/react.js';export default function Preview(){return React.createElement('div',{style:{height:240}},'3D preview')}`}))
await page.route('**/@vite/client',r=>r.fulfill({contentType:'text/javascript',body:`const styles=new Map();export const createHotContext=()=>({accept(){},dispose(){},prune(){},on(){},data:{}});export const injectQuery=x=>x;export const updateStyle=(id,css)=>{let e=styles.get(id);if(!e){e=document.createElement('style');styles.set(id,e);document.head.append(e)}e.textContent=css};export const removeStyle=id=>styles.get(id)?.remove();`}))
await page.route('http://127.0.0.1:5194/__season',r=>r.fulfill({contentType:'text/html',body:`<div id="root"></div><script type="module">
import RefreshRuntime from '/@react-refresh';RefreshRuntime.injectIntoGlobalHook(window);window.$RefreshReg$=()=>{};window.$RefreshSig$=()=>type=>type;window.__vite_plugin_react_preamble_installed__=true;
import React from '/.tmp/vite-collection-seasons/deps/react.js';import ReactDOM from '/.tmp/vite-collection-seasons/deps/react-dom_client.js';
import '/src/index.css';import '/src/kids-colorful.css';import '/src/learning-layout.css';import '/src/learning-theme.css';import '/src/management.css';import '/src/home-theme.css';
const {default:Room}=await import('/src/components/CollectionRoom.jsx');ReactDOM.createRoot(document.getElementById('root')).render(React.createElement(Room,{onClose(){}}));</script>`}))
await page.goto('http://127.0.0.1:5194/__season')
await page.locator('.room-viewport canvas').waitFor()
await page.waitForTimeout(600)
assert.equal(await page.locator('.webgl-fallback').count(),0)
await mkdir('docs/preview',{recursive:true})
await page.screenshot({path:'docs/preview/season-room-s2.png'})
await page.getByRole('button',{name:'上一赛季'}).click()
await page.waitForFunction(()=>document.querySelector('.room-shell').dataset.phase==='lit'&&document.querySelector('.room-shell').dataset.season==='1')
await page.locator('.room-viewport canvas').waitFor()
await page.waitForTimeout(600)
assert.equal(await page.locator('.webgl-fallback').count(),0)
await page.screenshot({path:'docs/preview/season-room-s1.png'})
assert.deepEqual(errors,[])
console.log('PASS: real Three.js seasonal rooms render and switch with no WebGL fallback or page errors.')
}finally{await browser?.close();await server.close()}
