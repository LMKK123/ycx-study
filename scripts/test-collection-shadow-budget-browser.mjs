import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdir } from 'node:fs/promises'
import { createServer } from 'vite'
import { browserTestVite } from './browser-test-vite.mjs'

const require = createRequire(import.meta.url)
const { chromium } = require(process.env.STUDY_PLAYWRIGHT_PATH || '../.tmp/cloudbase-publish/browser-runtime/node_modules/playwright')
const server = await createServer({ ...browserTestVite('room-model'), server: { host: '127.0.0.1', port: 5197, strictPort: true, hmr: false } })
await server.listen()
let browser
try {
  browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-features=LocalNetworkAccessChecks,LocalNetworkAccessChecksWebSockets'] })
  const page = await browser.newPage({ viewport: { width: 1440, height: 620 } })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => {
    if (message.type() === 'error' || /texture units|Shader Error/.test(message.text())) errors.push(message.text())
  })
  // No account or backend access: exercise the real room with in-memory props.
  await page.route('https://**/*', route => route.abort())
  await page.route('**/src/components/CollectionRoom3D.jsx', async route => {
    const response = await route.fetch()
    let body = await response.text()
    body = body.replace('const scene = new THREE.Scene()', 'const scene = window.roomScene = new THREE.Scene(); window.roomRenderer = renderer')
    body = body.replace('const camera = new THREE.PerspectiveCamera', 'const camera = window.roomCamera = new THREE.PerspectiveCamera')
    body = body.replace('wrapper.traverse(registerModel)', 'window.loadedWrapper = wrapper; wrapper.traverse(registerModel)')
    // Keep software rendering responsive while the full source GLB downloads.
    body = body.replace('frame = requestAnimationFrame(render)', 'frame = setTimeout(()=>requestAnimationFrame(render), 500)')
    await route.fulfill({ response, body })
  })
  await page.route('http://127.0.0.1:5197/__shadow-budget', route => route.fulfill({ contentType: 'text/html', body: `<!doctype html>
    <style>body{margin:0}.room-viewport{width:100vw;height:100vh}</style><div id="root"></div><script type="module">
    import RefreshRuntime from '/@react-refresh';RefreshRuntime.injectIntoGlobalHook(window);
    window.$RefreshReg$=()=>{};window.$RefreshSig$=()=>type=>type;window.__vite_plugin_react_preamble_installed__=true;
    import React from '/.tmp/vite-room-model/deps/react.js';import ReactDOM from '/.tmp/vite-room-model/deps/react-dom_client.js';
    const {COLLECTION_SLOTS}=await import('/src/lib/collectionSlots.js');
    const {default:Room}=await import('/src/components/CollectionRoom3D.jsx');
    ReactDOM.createRoot(document.getElementById('root')).render(React.createElement(Room,{
      username:'shadow-budget-fixture',slots:Object.fromEntries(COLLECTION_SLOTS.map(({id})=>[id,id===5?'phoenix':'voyager'])),
      inventory:{phoenix:3,voyager:48},lights:{phoenix:2,voyager:1},onSlot:id=>window.selectedSlot=id
    }));</script>` }))
  await mkdir('.tmp/room-model', { recursive: true })
  await page.goto('http://127.0.0.1:5197/__shadow-budget')
  await page.waitForFunction(() => window.loadedWrapper, null, { timeout: 120000 })
  const inspect = () => page.evaluate(() => {
    const renderer = window.roomRenderer, scene = window.roomScene, camera = window.roomCamera
    const model = window.loadedWrapper, gl = renderer.getContext()
    const pixels = () => {
      renderer.render(scene, camera)
      const data = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4)
      gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, data)
      return data
    }
    const visible = pixels()
    // Cached shadows stay fixed: this comparison measures the body, not its shadow.
    model.visible = false
    const hidden = pixels()
    model.visible = true
    renderer.render(scene, camera)
    let changed = 0, triangles = 0
    for (let i = 0; i < visible.length; i += 4) {
      if (Math.abs(visible[i] - hidden[i]) + Math.abs(visible[i+1] - hidden[i+1]) + Math.abs(visible[i+2] - hidden[i+2]) > 20) changed++
    }
    model.traverse(object => { if (object.isMesh) triangles += (object.geometry.index?.count || object.geometry.attributes.position.count) / 3 })
    const spots = []
    scene.traverse(object => { if (object.isSpotLight) spots.push(object) })
    return { changed, triangles, lights: spots.length, shadows: spots.filter(light => light.castShadow).length, maxTextures: renderer.capabilities.maxTextures }
  })
  const desktop = await inspect()
  assert.equal(desktop.lights, 48, 'Every occupied bay keeps its upgraded light')
  assert(desktop.shadows <= 4, 'Only a bounded number of spotlights allocate shadow textures')
  assert.equal(desktop.triangles, 667123, 'Render the complete original model')
  assert(desktop.changed > 100, `The model body must be visible, not just its shadow: ${JSON.stringify(desktop)}`)
  await page.screenshot({ path: '.tmp/room-model/full-cabinet-desktop.png' })
  await page.setViewportSize({ width: 390, height: 390 })
  await page.waitForFunction(() => window.roomRenderer.domElement.width === 390)
  const mobile = await inspect()
  assert(mobile.changed > 3, `The model remains visible on mobile: ${JSON.stringify(mobile)}`)
  await page.screenshot({ path: '.tmp/room-model/full-cabinet-mobile.png' })
  assert.deepEqual(errors, [])
  console.log('PASS: all 48 cabinet lights, bounded shadow textures, full original caterpillar body visible on desktop/mobile, no shader errors.', { desktop, mobile })
} finally {
  await browser?.close()
  await server.close()
}
