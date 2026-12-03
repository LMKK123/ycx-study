import { createRequire } from 'node:module'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
const require=createRequire(import.meta.url)
const {chromium}=require(process.env.STUDY_PLAYWRIGHT_PATH || 'playwright')
const base=process.env.STUDY_PREVIEW_URL || 'http://127.0.0.1:5175'
const output=new URL('../docs/preview/',import.meta.url)
fs.mkdirSync(output,{recursive:true})
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']})
const page=await browser.newPage({viewport:{width:1440,height:620},deviceScaleFactor:1})
const errors=[]
page.on('pageerror',error=>errors.push(error.message))
page.on('console',message=>{if(message.type()==='error')errors.push(message.text())})
// Isolated component fixture: no login, API requests or real collection changes.
await page.route(`${base}/__room-lighting`,route=>route.fulfill({contentType:'text/html',body:`
  <html><head><style>body{margin:0;background:#141715}.room-viewport{width:100vw;height:100vh}canvas{display:block}</style></head>
  <body><div id="root"></div><script type="module">
  import RefreshRuntime from '/@react-refresh';
  RefreshRuntime.injectIntoGlobalHook(window);
  window.$RefreshReg$=()=>{};window.$RefreshSig$=()=>type=>type;
  window.__vite_plugin_react_preamble_installed__=true;
  import React from '/node_modules/.vite/deps/react.js';
  import ReactDOM from '/node_modules/.vite/deps/react-dom_client.js';
  const {default:Room}=await import('/src/components/CollectionRoom3D.jsx');
  const root=ReactDOM.createRoot(document.getElementById('root'));
  const ids=['voyager','little-planet','memory-book','forest-vase','explorer','ocean-crystal','moon-clock','sun-instrument','golden-cup','phoenix'];
  window.showRoom=(mode='mixed')=>root.render(React.createElement(Room,{
    slots:mode==='empty'?{}:Object.fromEntries(ids.map((id,i)=>[[0,3,5,9,13,17,23,29,33,38][i],id])),
    inventory:Object.fromEntries(ids.map(id=>[id,3])),
    lights:Object.fromEntries(ids.map((id,i)=>[id,mode==='off'?0:mode==='white'?1:mode==='gold'?2:i%3])),
    onSlot:id=>window.selectedSlot=id
  }));
  window.showRoom();
  </script></body></html>`}))
try {
  await page.goto(`${base}/__room-lighting`)
  await page.locator('canvas').waitFor()
  const capture=async name=>{
    await page.waitForTimeout(1800)
    assert.equal(await page.locator('.webgl-fallback').count(),0)
    const shot=await page.screenshot({path:fileURLToPath(new URL(name,output))})
    return shot
  }
  await capture('room-lighting-mixed.png')
  await page.evaluate(()=>window.showRoom('off'))
  const unlit=await capture('room-lighting-off.png')
  await page.evaluate(()=>window.showRoom('white'))
  const white=await capture('room-lighting-white.png')
  await page.evaluate(()=>window.showRoom('gold'))
  const gold=await capture('room-lighting-gold.png')
  assert.ok(!unlit.equals(white) && !white.equals(gold),'Light upgrades must change the rendered scene')
  const canvas=page.locator('canvas')
  for(const y of [200,260,320,380]) {
    await page.mouse.move(650,y)
    if(await canvas.evaluate(el=>el.style.cursor==='pointer')) {await page.mouse.click(650,y);break}
  }
  assert.equal(await page.evaluate(()=>Number.isInteger(window.selectedSlot)),true,'Cabinets remain selectable')
  await page.evaluate(()=>window.showRoom('empty'))
  await capture('room-lighting-empty.png')
  await page.setViewportSize({width:390,height:390})
  await page.evaluate(()=>window.showRoom('mixed'))
  await capture('room-lighting-mobile.png')
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth===innerWidth),true)
  assert.deepEqual(errors,[])
  console.log('Room lighting checks passed: empty, unlit, white, gold, mixed, mobile and picking; no browser errors.')
} catch(error) {console.error('Browser errors:',errors);throw error} finally { await browser.close() }
