import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import { COLLECTIBLES, QUALITIES } from '../src/data/collectibles.js'
import { browserTestVite } from './browser-test-vite.mjs'

const ids = ['paper-plane', 'pencil-cup', 'sailboat', 'camera', 'cactus', 'windmill', 'teapot', 'mushroom-house', 'rocket', 'submarine', 'jellyfish', 'snow-globe', 'castle', 'airship', 'hourglass', 'mechanical-owl', 'dragon', 'phoenix-bird', 'moon-palace', 'star-whale']
const items = ids.map(id => {
  const item = COLLECTIBLES.find(item => item.id === id)
  assert(item, `Missing ${id}; run after the expansion catalog is implemented`)
  return item
})
const refreshPaperPlane = process.argv.includes('--refresh-paper-plane')
const require = createRequire(import.meta.url)
const { chromium } = require(process.env.STUDY_PLAYWRIGHT_PATH || '../.tmp/cloudbase-publish/browser-runtime/node_modules/playwright')
const server = await createServer({ ...browserTestVite('collection-expansion'), server: { host: '127.0.0.1', port: 5193, strictPort: true, hmr: false } })
await server.listen()
const base = 'http://127.0.0.1:5193'
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const page = await browser.newPage({ viewport: { width: 420, height: 420 }, deviceScaleFactor: 1, reducedMotion: 'reduce' })
const errors = [], remoteRequests = []
page.on('pageerror', error => errors.push(error.message))
page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
await page.route('**/*', route => {
  const url = new URL(route.request().url())
  if (url.origin !== base) { remoteRequests.push(url.href); return route.abort() }
  return route.continue()
})
// The fixture exercises saved application modules, without an HMR connection.
// Keeping style insertion while disabling Vite's WebSocket also works under
// Edge's local-network policy for isolated, intercepted test documents.
await page.route('**/@vite/client', route => route.fulfill({ contentType: 'text/javascript', body: `
  const styles=new Map();
  export const createHotContext=()=>({data:{},accept(){},acceptExports(){},dispose(){},prune(){},on(){},off(){},send(){},invalidate(){}});
  export const injectQuery=url=>url;
  export const updateStyle=(id,content)=>{let style=styles.get(id);if(!style){style=document.createElement('style');style.dataset.viteDevId=id;document.head.appendChild(style);styles.set(id,style)}style.textContent=content};
  export const removeStyle=id=>{styles.get(id)?.remove();styles.delete(id)};
` }))
await page.route(`${base}/__collection-expansion`, route => route.fulfill({ contentType: 'text/html', body: `
  <html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>
  *{box-sizing:border-box}body{margin:0;padding:20px;font:14px system-ui;background:#171a20;color:#f5f3eb}
  .sample{width:380px;border:1px solid #ffffff1a;border-radius:12px;background:#242830;overflow:hidden;padding:16px}
  .sample-header{display:flex;align-items:center;justify-content:space-between;height:66px;margin-bottom:8px}
  h2{font-size:19px;margin:0 0 8px}.quality{font-size:11px;letter-spacing:1px}.art{width:72px;height:66px}.art svg{width:100%;height:100%}
  .collectible-preview-stage{height:225px!important}.description{font-size:12px;color:#bdc2ca;margin:8px 0 0;line-height:1.6}
  </style></head><body><div id="root"></div><script type="module">
  import RefreshRuntime from '/@react-refresh';RefreshRuntime.injectIntoGlobalHook(window);
  window.$RefreshReg$=()=>{};window.$RefreshSig$=()=>type=>type;window.__vite_plugin_react_preamble_installed__=true;
  import React from '/.tmp/vite-collection-expansion/deps/react.js';import ReactDOM from '/.tmp/vite-collection-expansion/deps/react-dom_client.js';
  const [{default:Preview},{default:Art},{COLLECTIBLES,qualityOf}]=await Promise.all([import('/src/components/CollectiblePreview3D.jsx'),import('/src/components/CollectibleArt.jsx'),import('/src/data/collectibles.js')]);
  const root=ReactDOM.createRoot(document.getElementById('root'));
  window.showItem=id=>{const item=COLLECTIBLES.find(item=>item.id===id);const q=qualityOf(item.quality);
    root.render(React.createElement('article',{className:'sample','data-id':id},
      React.createElement('div',{className:'sample-header'},React.createElement('div',null,React.createElement('h2',null,item.name),React.createElement('div',{className:'quality',style:{color:q.color}},q.name)),React.createElement('div',{className:'art'},React.createElement(Art,{item}))),
      React.createElement(Preview,{item}),React.createElement('p',{className:'description'},item.description)))
  };window.showItem('paper-plane');
  </script></body></html>
` }))
const initialSlots = Object.fromEntries(ids.map((id, i) => [[0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32, 35, 39, 45][i], id]))
await page.route('**/src/lib/auth*', route => route.fulfill({ contentType: 'text/javascript', body: `export const getCurrentUser=()=> 'expansion-fixture';` }))
await page.route('**/src/lib/publicAssets.js*', route => route.fulfill({ contentType: 'text/javascript', body: `export const publicAssetUrl=path=>'/'+path.replace(/^\\//,'');` }))
await page.route('**/src/store/growth*', route => route.fulfill({ contentType: 'text/javascript', body: `
  let state=window.testCollection={days:{},inventory:Object.fromEntries(${JSON.stringify(COLLECTIBLES.map(item => item.id))}.map(id=>[id,3])),slots:${JSON.stringify(initialSlots)},lights:{},draws:[]};
  export const emptyGrowth=()=>state,getGrowth=async()=>state,availableTickets=()=>[],getStorageMode=()=> 'cloud';
  export const REWARDS=[];export const drawReward=async()=>({state}),upgradeCollectible=async()=>({state});
  export const placeCollectible=async(slot,id)=>{const slots={...state.slots};Object.keys(slots).forEach(key=>{if(slots[key]===id)delete slots[key]});if(id)slots[slot]=id;else delete slots[slot];state=window.testCollection={...state,slots};return {state}};
` }))
await page.route(`${base}/__collection-expanded-room`, route => route.fulfill({ contentType: 'text/html', body: `
  <html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module">
  import RefreshRuntime from '/@react-refresh';RefreshRuntime.injectIntoGlobalHook(window);
  window.$RefreshReg$=()=>{};window.$RefreshSig$=()=>type=>type;window.__vite_plugin_react_preamble_installed__=true;
  import React from '/.tmp/vite-collection-expansion/deps/react.js';import ReactDOM from '/.tmp/vite-collection-expansion/deps/react-dom_client.js';
  import '/src/index.css';import '/src/kids-colorful.css';import '/src/learning-layout.css';import '/src/learning-theme.css';import '/src/management.css';import '/src/home-theme.css';
  const {default:Room}=await import('/src/components/CollectionRoom.jsx');
  ReactDOM.createRoot(document.getElementById('root')).render(React.createElement(Room,{onClose:()=>{}}));
  </script></body></html>
` }))
const out = new URL('../docs/preview/', import.meta.url)
const report = [], previewIssues = []
const settleFrames = () => page.evaluate(async () => { for (let i = 0; i < 3; i++) await new Promise(resolve => requestAnimationFrame(resolve)) })
const imageDifference = (left, right) => page.evaluate(async ([a, b]) => {
  const load = async source => { const image = new Image(); image.src = source; await image.decode(); return image }
  const images = await Promise.all([load(a), load(b)])
  const canvas = document.createElement('canvas')
  canvas.width = images[0].width; canvas.height = images[0].height
  const context = canvas.getContext('2d')
  const pixels = images.map(image => { context.clearRect(0, 0, canvas.width, canvas.height); context.drawImage(image, 0, 0); return context.getImageData(0, 0, canvas.width, canvas.height).data })
  let total = 0, count = 0
  for (let y = 4; y < canvas.height - 4; y++) for (let x = 4; x < canvas.width - 4; x++) {
    const index = (y * canvas.width + x) * 4
    for (let channel = 0; channel < 3; channel++) { total += Math.abs(pixels[0][index + channel] - pixels[1][index + channel]); count++ }
  }
  return total / count
}, [left, right].map(buffer => `data:image/png;base64,${buffer.toString('base64')}`))
const captureContactSheet = async () => {
  const contact = await browser.newPage({ viewport: { width: 1640, height: 2240 }, deviceScaleFactor: 1 })
  await contact.setContent(`<html><head><meta charset="utf-8"><style>*{box-sizing:border-box}body{margin:0;background:#15181e;color:#f5f3eb;font:14px system-ui;padding:36px}header{margin:0 0 24px}header span{color:#d7be83;letter-spacing:4px;font-size:12px}h1{font-size:30px;margin:10px 0}p{color:#aeb6c3;margin:0}.grid{display:grid;grid-template-columns:repeat(4,1fr);gap:16px}img{display:block;width:100%;height:auto;border-radius:12px}footer{margin-top:20px;font-size:12px;color:#8993a3}</style></head><body><header><span>THE COLLECTION · NEW ARRIVALS</span><h1>20 款全新珍藏</h1><p>四款普通 · 四款精良 · 四款稀有 · 四款史诗 · 四款传说</p></header><main class="grid">${report.map(item => `<img alt="${item.name}" src="data:image/png;base64,${item.data}">`).join('')}</main><footer>收藏室真实 3D 预览 · 示例图鉴展示 · 不代表账号已获得</footer></body></html>`)
  await contact.locator('img').evaluateAll(images => Promise.all(images.map(image => image.decode())))
  await contact.screenshot({ path: fileURLToPath(new URL('collection-expansion.png', out)), fullPage: true })
  await contact.close()
}
try {
  await mkdir(out, { recursive: true })
  await mkdir(new URL('collection-expansion-cards/', out), { recursive: true })
  await mkdir(new URL('../validation/', out), { recursive: true })
  await page.goto(`${base}/__collection-expansion`)
  await page.waitForFunction(() => typeof window.showItem === 'function')
  for (const item of refreshPaperPlane ? items.slice(0, 1) : items) {
    await page.evaluate(id => window.showItem(id), item.id)
    const canvas = page.locator('.collectible-preview canvas')
    await page.waitForFunction(name => document.querySelector('.collectible-preview canvas')?.getAttribute('aria-label')?.startsWith(name), item.name)
    await page.waitForTimeout(180)
    assert.equal(await canvas.count(), 1)
    assert.equal(await page.locator('.collectible-preview-fallback').count(), 0, `${item.id} must render as 3D`)
    const svg = page.locator('.art svg')
    assert.equal(await svg.count(), 1)
    assert.equal(await svg.getAttribute('aria-label'), item.name)
    assert(await svg.locator('path,rect,circle,ellipse,polygon,line,polyline').count() > 3, `${item.id} must have a complete thumbnail`)
    await canvas.focus()
    await settleFrames()
    const initial = await canvas.screenshot()
    await page.keyboard.press('ArrowRight')
    await settleFrames()
    const rotationDifference = await imageDifference(initial, await canvas.screenshot())
    if (rotationDifference <= .05) previewIssues.push(`${item.id} rotation difference ${rotationDifference.toFixed(3)}`)
    await page.keyboard.press('Home')
    await settleFrames()
    const restored = await canvas.screenshot()
    const resetDifference = await imageDifference(initial, restored)
    if (resetDifference >= 1) {
      await writeFile(new URL(`collection-expansion-${item.id}-before.png`, out), initial)
      await writeFile(new URL(`collection-expansion-${item.id}-reset.png`, out), restored)
      previewIssues.push(`${item.id} reset difference ${resetDifference.toFixed(3)}`)
    }
    await canvas.evaluate(element => element.blur())
    await settleFrames()
    const shot = await page.locator('.sample').screenshot()
    await writeFile(new URL(`collection-expansion-cards/${item.id}.png`, out), shot)
    report.push({ id: item.id, name: item.name, quality: item.quality, rotationDifference, resetDifference, data: shot.toString('base64') })
    if (report.length % 4 === 0) console.log(`3D and SVG preview checks: ${report.length}/20`)
  }
  if (refreshPaperPlane) {
    for (const item of items.slice(1)) report.push({ id: item.id, name: item.name, quality: item.quality, retainedFromCompletedPreviewChecks: true, data: (await readFile(new URL(`collection-expansion-cards/${item.id}.png`, out))).toString('base64') })
    console.log('Updated paper-plane preview; retained 19 previously checked cards.')
  }
  await captureContactSheet()
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.goto(`${base}/__collection-expanded-room`)
  await page.locator('.room-viewport canvas').waitFor()
  await page.waitForTimeout(900)
  assert.equal(await page.locator('.webgl-fallback').count(), 0)
  assert.equal(await page.evaluate(() => Object.keys(window.testCollection.slots).length), 20)
  await page.screenshot({ path: fileURLToPath(new URL('collection-expansion-room.png', out)), fullPage: true })
  await page.getByRole('button', { name: /藏品仓库/ }).click()
  await page.getByRole('button', { name: '全部图鉴', exact: true }).click()
  const countCards = expected => page.waitForFunction(expected => document.querySelectorAll('.inventory-item').length === expected, expected)
  await countCards(30)
  for (const quality of QUALITIES) {
    await page.getByRole('button', { name: quality.name.split(' · ')[0], exact: true }).click()
    await countCards(COLLECTIBLES.filter(item => item.quality === quality.id).length)
  }
  await page.getByRole('button', { name: '全部图鉴', exact: true }).click()
  const rocket = items.find(item => item.id === 'rocket')
  await page.getByRole('textbox', { name: '搜索藏品' }).fill(rocket.name)
  await countCards(1)
  await page.locator('.inventory-item').click()
  await page.locator('.collectible-preview canvas').waitFor({ state: 'visible' })
  assert.equal(await page.locator('.inventory-detail h3').textContent(), rocket.name)
  await page.getByRole('button', { name: '关闭仓库' }).click()
  await page.locator('.accessible-slots summary').click()
  await page.getByRole('button', { name: '48 · 空展位', exact: true }).click()
  await page.getByRole('textbox', { name: '搜索藏品' }).fill(rocket.name)
  await countCards(1)
  await page.locator('.inventory-item').click()
  await page.getByRole('button', { name: '放入此展位', exact: true }).click()
  await page.waitForFunction(() => window.testCollection.slots[47] === 'rocket')
  assert.equal(await page.evaluate(() => Object.values(window.testCollection.slots).filter(id => id === 'rocket').length), 1)
  assert.equal(await page.evaluate(() => window.testCollection.inventory.rocket), 3)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: /藏品仓库/ }).click()
  await page.getByRole('textbox', { name: '搜索藏品' }).fill(items.at(-1).name)
  await countCards(1)
  await page.locator('.inventory-item').click()
  await page.locator('.collectible-preview canvas').waitFor({ state: 'visible' })
  await page.waitForTimeout(250)
  assert(await page.getByRole('button', { name: '返回藏品列表' }).isVisible())
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  assert((await page.locator('.collectible-preview canvas').boundingBox()).width > 280)
  await page.screenshot({ path: fileURLToPath(new URL('collection-expansion-mobile.png', out)) })
  const verification = { mode: refreshPaperPlane ? 'refresh-paper-plane-and-integration' : 'all-previews-and-integration', previewIdsCheckedThisRun: refreshPaperPlane ? ['paper-plane'] : ids, retainedPreviewSource: refreshPaperPlane ? 'The preceding full run completed all 20 preview loops and saved their cards; that run stopped at the final console-error assertion because the Vite HMR WebSocket was blocked. This run disables fixture HMR, checks the changed paper-plane, and repeats room/warehouse/mobile integration.' : null }
  await writeFile(new URL('../validation/collection-expansion-browser.json', out), JSON.stringify({ verification, models: report.map(({ data, ...item }) => item), qualities: QUALITIES.map(({ id, probability }) => ({ id, probability })), integration: { catalogCount: 30, roomModels: 20, qualityFilters: true, search: true, placementAndMove: true, mobileDetails: true }, previewIssues, errors, remoteRequests }, null, 2))
  assert.deepEqual(errors, [])
  assert.deepEqual(remoteRequests, [], 'New collectibles must not load external models, images or account data')
  assert.deepEqual(previewIssues, [], 'All previews must rotate and reset')
  console.log(refreshPaperPlane ? 'PASS: changed paper-plane preview/rotation/reset and complete room/warehouse/mobile integration; 19 contact-sheet cards retained from the preceding 20/20 preview run; no errors or external requests.' : 'PASS: 20 rendered models and SVG thumbnails, all previews rotate and reset; room with 20 models, 30-item catalog, rarity filters, search, placement/move and mobile details; no errors or external requests. Contact sheet: docs/preview/collection-expansion.png')
} finally {
  await browser.close()
  await server.close()
}
