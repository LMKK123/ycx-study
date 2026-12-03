import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { createServer } from 'vite'
import { browserTestVite } from './browser-test-vite.mjs'
import { COLLECTIBLES, collectiblesForUser, QUALITIES } from '../src/data/collectibles.js'

const personalized = collectiblesForUser(' YcJ ')
assert.equal(personalized.find(item => item.id === 'phoenix').shape, 'golden-poop')
assert.equal(personalized.find(item => item.id === 'phoenix').quality, 'red')
assert.equal(QUALITIES.find(item => item.id === 'red').probability, 1)
assert.equal(collectiblesForUser('other-student'), COLLECTIBLES)
assert.equal(COLLECTIBLES.find(item => item.id === 'phoenix').name, '战术毛毛虫')
assert(personalized.every((item, index) => item.id === 'phoenix' || item === COLLECTIBLES[index]))

const require = createRequire(import.meta.url)
const { chromium } = require(process.env.STUDY_PLAYWRIGHT_PATH || '../.tmp/cloudbase-publish/browser-runtime/node_modules/playwright')
const server = await createServer({ ...browserTestVite('ycj-collectible'), server: { host: '127.0.0.1', port: 5187, strictPort: true, hmr: false } })
await server.listen()
const base = 'http://127.0.0.1:5187'
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
const errors = [], modelRequests = []
page.on('pageerror', error => errors.push(error.message))
page.on('request', request => { if (/\.glb(?:\?|$)/.test(request.url())) modelRequests.push(request.url()) })
await page.route('**/src/lib/auth*', route => route.fulfill({ contentType: 'text/javascript', body: `export const getCurrentUser=()=> 'ycj';` }))
const originalState = { days: {}, inventory: { phoenix: 3 }, slots: { 5: 'phoenix' }, lights: { phoenix: 2 }, draws: [{ id: 'legacy', itemId: 'phoenix', date: '2026-10-01', source: 'words' }] }
await page.route('**/src/store/growth*', route => route.fulfill({ contentType: 'text/javascript', body: `
  const state=window.testCollection=${JSON.stringify(originalState)};
  export const emptyGrowth=()=>state,getGrowth=async()=>state,availableTickets=()=>[],getStorageMode=()=> 'cloud';
  export const REWARDS=[{id:'words',short:'单词'}];export const drawReward=async()=>({state}),placeCollectible=async()=>({state}),upgradeCollectible=async()=>({state});
` }))
await page.route(`${base}/__ycj`, route => route.fulfill({ contentType: 'text/html', body: `
  <html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module">
  import RefreshRuntime from '/@react-refresh';RefreshRuntime.injectIntoGlobalHook(window);
  window.$RefreshReg$=()=>{};window.$RefreshSig$=()=>type=>type;window.__vite_plugin_react_preamble_installed__=true;
  import React from '/.tmp/vite-ycj-collectible/deps/react.js';import ReactDOM from '/.tmp/vite-ycj-collectible/deps/react-dom_client.js';
  import '/src/index.css';import '/src/kids-colorful.css';import '/src/learning-layout.css';import '/src/learning-theme.css';import '/src/management.css';import '/src/home-theme.css';
  const {default:Room}=await import('/src/components/CollectionRoom.jsx');
  ReactDOM.createRoot(document.getElementById('root')).render(React.createElement(Room,{onClose:()=>{}}));
  </script></body></html>
` }))
const output = '.tmp/ycj-collectible'
await mkdir(output, { recursive: true })
try {
  await page.goto(`${base}/__ycj`)
  await page.locator('.room-viewport canvas').waitFor()
  const smoke = await page.evaluate(async () => {
    const { createCollectionModel, animateCollectionModel } = await import('/src/lib/collectionModels.js')
    const { collectiblesForUser } = await import('/src/data/collectibles.js')
    const model = createCollectionModel(collectiblesForUser('ycj').find(item => item.id === 'phoenix'))
    const puff = model.children.find(child => child.name === 'rising-smoke')
    animateCollectionModel(model, .4)
    const before = puff.position.y
    animateCollectionModel(model, 1)
    return { puffs: model.children.filter(child => child.isSprite).length, rises: puff.position.y > before, opacity: puff.material.opacity, metallic: model.children[0].material.metalness }
  })
  assert.equal(smoke.puffs, 9)
  assert(smoke.rises && smoke.opacity > 0 && smoke.metallic > .8)
  await page.screenshot({ path: `${output}/room.png` })
  await page.getByRole('button', { name: /藏品仓库/ }).click()
  const card = page.locator('.inventory-item').filter({ hasText: '金色大便' })
  assert.equal(await card.count(), 1)
  assert.equal(await card.locator('.poop-smoke path').count(), 3)
  await card.click()
  await page.locator('.collectible-preview-canvas canvas').waitFor({ state: 'visible' })
  assert.match(await page.locator('.inventory-detail').textContent(), /拥有数量×3/)
  assert.match(await page.locator('.inventory-detail').textContent(), /展柜灯光黄灯/)
  await page.waitForTimeout(400)
  await page.screenshot({ path: `${output}/desktop.png` })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(300)
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.screenshot({ path: `${output}/mobile.png` })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  assert.equal(await card.locator('.poop-smoke path').first().evaluate(el => getComputedStyle(el).animationName), 'none')
  await page.getByRole('button', { name: '关闭仓库' }).click()
  await page.locator('.accessible-slots summary').click()
  assert.match(await page.getByRole('button', { name: '06 · 金色大便', exact: true }).textContent(), /金色大便/)
  await page.getByRole('button', { name: /查看概率与记录/ }).click()
  assert.match(await page.locator('.draw-history').textContent(), /金色大便/)
  assert.deepEqual(await page.evaluate(() => window.testCollection), originalState)
  assert.deepEqual(modelRequests, [], 'YCJ never downloads the old model')
  assert.deepEqual(errors, [])
  console.log('PASS: YCJ-only override; existing save/count/slot/lights/history; metallic model and rising smoke; warehouse and 3D preview; desktop/mobile; reduced motion; no backend writes.')
} catch (error) {
  console.error({ errors, body: await page.locator('body').innerText() })
  await page.screenshot({ path: `${output}/failure.png` })
  throw error
} finally { await browser.close(); await server.close() }
