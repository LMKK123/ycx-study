import { createRequire } from 'node:module'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
const require = createRequire(import.meta.url)
const { chromium } = require(process.env.STUDY_PLAYWRIGHT_PATH || 'playwright')
const { PNG } = createRequire(require.resolve(process.env.STUDY_PLAYWRIGHT_PATH || 'playwright'))('pngjs')
function difference(left, right) {
  const a = PNG.sync.read(left), b = PNG.sync.read(right)
  assert.equal(a.width, b.width)
  assert.equal(a.height, b.height)
  let sum = 0, count = 0
  // Ignore the keyboard focus ring at the edge of the canvas.
  for (let y = 4; y < a.height - 4; y++) for (let x = 4; x < a.width - 4; x++) {
    const offset = (y * a.width + x) * 4
    for (let c = 0; c < 3; c++) { sum += Math.abs(a.data[offset + c] - b.data[offset + c]); count++ }
  }
  return sum / count
}
const base = process.env.STUDY_PREVIEW_URL || 'http://127.0.0.1:5175'
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
const errors = []
page.on('pageerror', error => errors.push(error.message))
const ids = ['voyager', 'little-planet', 'memory-book', 'forest-vase', 'explorer', 'ocean-crystal', 'moon-clock', 'sun-instrument', 'golden-cup', 'phoenix']
await page.route('**/src/components/CollectionRoom3D*', route => route.fulfill({ contentType: 'text/javascript', body: 'export default function Room(){return null}' }))
// Exercise the real warehouse UI without login, network access or saved-data changes.
await page.route('**/src/store/growth*', route => route.fulfill({ contentType: 'text/javascript', body: `
  const state={inventory:Object.fromEntries(${JSON.stringify(ids)}.map(id=>[id,3])),slots:{22:'memory-book'},lights:{},draws:[]};
  export const emptyGrowth=()=>state, getGrowth=async()=>state, availableTickets=()=>[],getStorageMode=()=> 'cloud';
  export const REWARDS=[];export const drawReward=async()=>({state}),placeCollectible=async()=>({state}),upgradeCollectible=async()=>({state});
` }))
await page.route(`${base}/__collectible-preview`, route => route.fulfill({ contentType: 'text/html', body: `
  <html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module">
  import RefreshRuntime from '/@react-refresh';RefreshRuntime.injectIntoGlobalHook(window);
  window.$RefreshReg$=()=>{};window.$RefreshSig$=()=>type=>type;window.__vite_plugin_react_preamble_installed__=true;
  import React from '/node_modules/.vite/deps/react.js';import ReactDOM from '/node_modules/.vite/deps/react-dom_client.js';
  import '/src/index.css';import '/src/kids-colorful.css';import '/src/learning-layout.css';import '/src/learning-theme.css';import '/src/management.css';import '/src/home-theme.css';
  const {default:Room}=await import('/src/components/CollectionRoom.jsx');
  ReactDOM.createRoot(document.getElementById('root')).render(React.createElement(React.StrictMode,null,React.createElement(Room,{onClose:()=>{}})));
  </script></body></html>
` }))
const preview = page.locator('.collectible-preview-canvas canvas')
const shot = async () => { await page.waitForTimeout(350); return preview.screenshot() }
try {
  await page.goto(`${base}/__collectible-preview`)
  await page.getByRole('button', { name: /藏品仓库/ }).click()
  await page.locator('.inventory-item').filter({ hasText: '记忆之书' }).click()
  await preview.waitFor()
  await page.waitForTimeout(400)
  const original = await shot()
  const box = await preview.boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + 65, box.y + box.height / 2 + 15, { steps: 12 })
  await page.mouse.up()
  assert.ok(!original.equals(await shot()), 'Dragging must change the model view')
  await page.getByRole('button', { name: '复位 3D 预览视角' }).click()
  const restored = await shot()
  fs.writeFileSync(new URL('../docs/preview/preview-original.png', import.meta.url), original)
  fs.writeFileSync(new URL('../docs/preview/preview-restored.png', import.meta.url), restored)
  console.log('Reset pixel difference:', difference(original, restored))
  assert.ok(difference(original, restored) < 1, 'Reset must restore the initial view')
  await preview.hover()
  await page.mouse.wheel(0, -180)
  assert.ok(!original.equals(await shot()), 'Wheel must zoom the model')
  await page.getByRole('button', { name: '复位 3D 预览视角' }).click()
  await preview.focus()
  await page.keyboard.press('ArrowRight')
  assert.ok(!original.equals(await shot()), 'Arrow keys must rotate the view')
  await page.keyboard.press('Home')
  const home = await shot()
  fs.writeFileSync(new URL('../docs/preview/preview-original.png', import.meta.url), original)
  fs.writeFileSync(new URL('../docs/preview/preview-home.png', import.meta.url), home)
  console.log('Home reset pixel difference:', difference(original, home))
  assert.ok(difference(original, home) < 1, 'Home must reset the view')
  for (const name of ['远行手提箱', '桌上行星', '林间陶瓶', '探索者望远镜', '深海晶簇', '月相时计', '日曜天球仪', '曙光奖杯', '战术毛毛虫', '记忆之书']) {
    await page.locator('.inventory-item').filter({ hasText: name }).click()
    await page.waitForFunction(name => document.querySelector('.collectible-preview canvas')?.getAttribute('aria-label')?.startsWith(name), name)
    assert.equal(await preview.count(), 1, 'Switching must leave only one preview canvas')
    assert.equal(await page.locator('.collectible-preview-fallback').count(), 0)
  }
  fs.mkdirSync(new URL('../docs/preview/', import.meta.url), { recursive: true })
  await page.screenshot({ path: fileURLToPath(new URL('../docs/preview/collectible-preview-desktop.png', import.meta.url)) })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(300)
  assert.ok((await preview.boundingBox()).width > 280, 'Mobile preview must span the detail panel')
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  await page.screenshot({ path: fileURLToPath(new URL('../docs/preview/collectible-preview-mobile.png', import.meta.url)) })
  await page.getByRole('button', { name: '返回藏品列表' }).click()
  assert.equal(await preview.count(), 0, 'Leaving details must remove the renderer')
  await page.locator('.inventory-item').filter({ hasText: '记忆之书' }).click()
  await preview.waitFor()
  await page.evaluate(() => {
    const canvas = document.querySelector('.collectible-preview canvas')
    canvas.getContext('webgl2').getExtension('WEBGL_lose_context').loseContext()
  })
  await page.locator('.collectible-preview-fallback').waitFor()
  assert.equal(await page.locator('.inventory-detail h3').textContent(), '记忆之书')
  assert.deepEqual(errors, [])
  console.log('PASS: 10 models, rotation, zoom, reset, keyboard, mobile layout, unmount and WebGL fallback; no browser errors.')
} finally { await browser.close() }
