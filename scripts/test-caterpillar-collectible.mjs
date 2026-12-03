import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import { COLLECTIBLES, collectibleOf, drawCollectible, QUALITIES } from '../src/data/collectibles.js'

const red = COLLECTIBLES.filter(item => item.quality === 'red')
assert.equal(red.length, 1)
assert.equal(red[0].id, 'phoenix', 'Existing saves keep their permanent collectible key')
assert.equal(collectibleOf('phoenix').name, '战术毛毛虫')
assert.equal(QUALITIES.find(q => q.id === 'red').probability, 1)
assert.equal(drawCollectible(() => .999).id, 'phoenix')
const glb = await fs.readFile(new URL(`../public${red[0].modelUrl}`, import.meta.url))
assert.equal(glb.toString('utf8', 0, 4), 'glTF')
const json = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12)))
assert(json.images.length >= 3, 'The model includes its color, normal and surface textures')
assert(json.images.every(image => Number.isInteger(image.bufferView)), 'All textures are embedded')
assert.deepEqual(json.extensionsRequired, ['EXT_meshopt_compression'])
const triangles = json.meshes.flatMap(mesh => mesh.primitives).reduce((sum, primitive) => sum + json.accessors[primitive.indices].count / 3, 0)
assert.equal(triangles, 667123, 'Retain every triangle of the original Blender mesh')
assert(json.images.every(image => ['image/png', 'image/jpeg'].includes(image.mimeType)), 'Retain the embedded source images without texture downsampling')

const require = createRequire(import.meta.url)
const { chromium } = require(process.env.STUDY_PLAYWRIGHT_PATH || 'playwright')
const server = process.env.STUDY_PREVIEW_URL ? null : await createServer({ server: { host: '127.0.0.1', port: 5179, strictPort: true, hmr: false } })
if (server) await server.listen()
const base = process.env.STUDY_PREVIEW_URL || 'http://127.0.0.1:5179'
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
const errors = []
const requests = []
let heldPreview, modelRequests = 0
await page.route('**/collectibles/tactical-caterpillar-original-v2.glb', route => {
  if (++modelRequests === 2) { heldPreview = route; return }
  return route.continue()
})
page.on('request', request => { if (/GLTF|collectible|CollectionRoom3D/.test(request.url())) requests.push(request.url()) })
page.on('pageerror', error => errors.push(error.message))
page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
page.on('requestfailed', request => errors.push(`${request.url()} ${request.failure()?.errorText}`))
page.on('response', response => { if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`) })
// Keep Vite's CSS injection without opening a development-only HMR WebSocket.
await page.route('**/@vite/client', route => route.fulfill({ contentType: 'text/javascript', body: `
  const styles=new Map();
  export function updateStyle(id,content){let el=styles.get(id);if(!el){el=document.createElement('style');document.head.append(el);styles.set(id,el)}el.textContent=content}
  export function removeStyle(id){styles.get(id)?.remove();styles.delete(id)}
  export function createHotContext(){return {accept(){},prune(){},dispose(){},invalidate(){},on(){},off(){},send(){},data:{}}}
  export const injectQuery=(url)=>url;
` }))
await page.route('**/three_addons_loaders_GLTFLoader__js.js*', async route => {
  const response = await route.fetch()
  await route.fulfill({ response, body: `${await response.text()}
    const originalLoad=GLTFLoader.prototype.load;
    GLTFLoader.prototype.load=function(url,onLoad,...args){return originalLoad.call(this,url,gltf=>{let triangles=0,sizes=[];gltf.scene.traverse(object=>{if(object.isMesh){triangles+=(object.geometry.index?.count||object.geometry.attributes.position.count)/3;for(const value of Object.values(object.material)){if(value?.isTexture&&value.image)sizes.push([value.image.width,value.image.height])}}});(window.loadedTextureSizes||=[]).push(sizes);(window.loadedTriangleCounts||=[]).push(triangles);(window.loadedModels||=[]).push(url);onLoad(gltf)},...args)};
  ` })
})
await page.route('**/src/store/growth*', route => route.fulfill({ contentType: 'text/javascript', body: `
  const state=window.legacyCollection={days:{},inventory:{phoenix:3},slots:{5:'phoenix'},lights:{phoenix:2},draws:[{id:'old-red-draw',itemId:'phoenix',date:'2026-10-01',source:'words'}]};
  export const emptyGrowth=()=>state,getGrowth=async()=>state,availableTickets=()=>[],getStorageMode=()=> 'cloud';
  export const REWARDS=[{id:'words',short:'单词'}];export const drawReward=async()=>({state}),placeCollectible=async()=>({state}),upgradeCollectible=async()=>({state});
` }))
await page.route(`${base}/__caterpillar`, route => route.fulfill({ contentType: 'text/html', body: `
  <html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module">
  import RefreshRuntime from '/@react-refresh';RefreshRuntime.injectIntoGlobalHook(window);
  window.$RefreshReg$=()=>{};window.$RefreshSig$=()=>type=>type;window.__vite_plugin_react_preamble_installed__=true;
  import React from '/node_modules/.vite/deps/react.js';import ReactDOM from '/node_modules/.vite/deps/react-dom_client.js';
  window.loadedModels=[];
  import '/src/index.css';import '/src/kids-colorful.css';import '/src/learning-layout.css';import '/src/learning-theme.css';import '/src/management.css';import '/src/home-theme.css';
  const {default:Room}=await import('/src/components/CollectionRoom.jsx');
  ReactDOM.createRoot(document.getElementById('root')).render(React.createElement(Room,{onClose:()=>{}}));
  </script></body></html>
` }))
const output = new URL('../docs/preview/', import.meta.url)
await fs.mkdir(output, { recursive: true })
const capture = name => page.screenshot({ path: fileURLToPath(new URL(name, output)) })
try {
  // Warm Vite's dependency optimizer through the real entry after lockfile changes.
  await page.goto(base)
  await page.getByPlaceholder('请输入账号').waitFor()
  await page.goto(`${base}/__caterpillar`)
  await page.waitForFunction(() => window.loadedModels?.length === 1)
  await page.waitForTimeout(600)
  await capture('caterpillar-room.png')
  await page.getByRole('button', { name: /藏品仓库/ }).click()
  assert.equal(await page.locator('.inventory-item').count(), 1, 'Previously owned red item remains owned')
  const card = page.locator('.inventory-item').filter({ hasText: '战术毛毛虫' })
  const image = card.locator('img')
  await image.evaluate(img => img.decode())
  assert.equal(await image.getAttribute('src'), red[0].imageUrl)
  await card.click()
  await page.getByRole('status').filter({ hasText: '原模型加载中' }).waitFor()
  assert.equal(await page.locator('.collectible-preview-canvas').isHidden(), true, 'Never present procedural geometry as the original while downloading')
  assert.equal(await page.locator('.collectible-preview-fallback img').getAttribute('src'), red[0].imageUrl)
  assert(heldPreview)
  await heldPreview.continue()
  await page.waitForFunction(() => window.loadedModels?.length === 2)
  assert.deepEqual(await page.evaluate(() => window.loadedTriangleCounts), [667123,667123], 'Both the cabinet and preview render the full original geometry')
  const textureSizes=await page.evaluate(() => window.loadedTextureSizes.flat())
  assert(textureSizes.length >= 6)
  assert(textureSizes.every(([width,height]) => width === 2048 && height === 2048), 'Retain the original 2048px textures in both views')
  assert.match(await page.locator('.inventory-detail').textContent(), /拥有数量×3/)
  assert.match(await page.locator('.inventory-detail').textContent(), /展柜灯光黄灯/)
  await page.waitForTimeout(500)
  await capture('caterpillar-warehouse-desktop.png')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(300)
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  await capture('caterpillar-warehouse-mobile.png')
  await page.getByRole('button', { name: '关闭仓库' }).click()
  await page.getByRole('button', { name: /概率|规则/ }).click()
  assert.match(await page.locator('.draw-history').textContent(), /战术毛毛虫/)
  assert(!await page.getByText('赤焰之心', { exact: true }).count())
  assert.deepEqual(await page.evaluate(() => window.legacyCollection), {
    days: {}, inventory: { phoenix: 3 }, slots: { 5: 'phoenix' }, lights: { phoenix: 2 },
    draws: [{ id: 'old-red-draw', itemId: 'phoenix', date: '2026-10-01', source: 'words' }],
  }, 'Displaying the replacement never rewrites earned counts, placements, lights or draw history')
  assert.deepEqual(errors, [])
  console.log('PASS: complete 667123-triangle original in cabinet and preview; lossless textures; source thumbnail during download; old ownership/count/lights/slot/history; desktop and mobile.')
} catch (error) {
  console.error('Browser errors:', errors, 'Requests:', requests, 'State:', await page.evaluate(() => ({ models: window.loadedModels, body: document.body.innerText.slice(0, 700), canvas: document.querySelectorAll('canvas').length })))
  await capture('caterpillar-test-debug.png')
  throw error
} finally { await browser.close(); await server?.close() }
