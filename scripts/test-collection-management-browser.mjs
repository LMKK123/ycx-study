import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdir } from 'node:fs/promises'
import { createServer } from 'vite'
import { browserTestVite } from './browser-test-vite.mjs'
import { applyGrowthChangesModel } from './word-batch-test-model.mjs'

const require = createRequire(import.meta.url)
const { chromium } = require('../.tmp/cloudbase-publish/browser-runtime/node_modules/playwright')
const server = await createServer({ ...browserTestVite('collection-management'), server: { host: '127.0.0.1', port: 5188, strictPort: true, hmr: false } })
await server.listen()
const base = 'http://127.0.0.1:5188'
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--disable-features=LocalNetworkAccessChecks,LocalNetworkAccessChecksWebSockets'] })
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
page.setDefaultTimeout(15000)
const original = { inventory: { phoenix: 3, voyager: 1 }, slots: { 5: 'phoenix', 9: 'voyager' }, lights: { phoenix: 2 }, draws: [{ id: 'earned', itemId: 'phoenix' }], days: { today: { learned: 4 } } }
const profiles = new Map([['ycj', { revision: 1, data: structuredClone(original) }], ['other', { revision: 0, data: {} }]])
const writes = [], errors = []
let conflict = false, loseResponse = false, failRead = false
page.on('pageerror', error => errors.push(error.message))
await page.route('https://**/*', route => route.abort())
await page.route(/\/src\/lib\/cloudbase(?:\.js)?(?:\?.*)?$/, route => route.fulfill({ contentType: 'text/javascript', body: `
  export const MEDIA_BUCKET='fixture';
  export const database={rpc:async(name,args)=>{const response=await fetch('/__rpc/'+name,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(args)});const body=await response.json();return response.ok?{data:body,error:null}:{data:null,error:body}}};
` }))
await page.route('**/src/store/students*', route => route.fulfill({ contentType: 'text/javascript', body: `
  export const listStudents=async()=>[{username:'ycj'},{username:'other'}],getStudentStats=async()=>({});
  export const createStudent=async()=>{},resetStudentPassword=async()=>{},deleteStudent=async()=>{};
` }))
await page.route(`${base}/__rpc/**`, async route => {
  const body = route.request().postDataJSON(), name = new URL(route.request().url()).pathname.split('/').at(-1)
  if (name === 'verify_login') return route.fulfill({ json: body.candidate_username === 'ycj' && body.candidate_password === 'fixture-parent-password' })
  if (body.p_token !== 'fixture-admin-token' && !(body.p_user === 'ycj' && body.p_token === 'fixture-ycj-token')) return route.fulfill({ status: 401, json: { code: '28000', message: 'Access denied' } })
  if (name === 'get_study_avatar') return route.fulfill({ json: null })
  if (name === 'get_collection_catalog') return route.fulfill({ json: [] })
  const row = profiles.get(body.p_user)
  if (!row) { console.error('Unexpected fixture RPC', name, body.p_user); return route.fulfill({ status: 400, json: { message: 'Unexpected fixture RPC ' + name } }) }
  if (name === 'get_study_growth_since') {
    if (failRead) return route.fulfill({ status: 503, json: { message: 'fixture read failure' } })
    return route.fulfill({ json: row })
  }
  assert.equal(name, 'save_study_growth_changes')
  writes.push(structuredClone(body))
  assert(body.p_changes.every(change => ['inventory', 'slots', 'lights'].includes(change.path[0])))
  if (conflict) { conflict = false; row.data.inventory.phoenix++; row.data.days.concurrent = { learned: 1 }; row.revision++; return route.fulfill({ json: false }) }
  if (row.revision !== body.p_revision) return route.fulfill({ json: false })
  row.data = applyGrowthChangesModel(row.data, body.p_changes); row.revision++
  if (loseResponse) { loseResponse = false; return route.fulfill({ status: 503, json: { message: 'fixture lost receipt' } }) }
  return route.fulfill({ json: true })
})
await page.route(`${base}/__collection-admin`, route => route.fulfill({ contentType: 'text/html', body: `
  <html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module">
  import RefreshRuntime from '/@react-refresh';RefreshRuntime.injectIntoGlobalHook(window);
  window.$RefreshReg$=()=>{};window.$RefreshSig$=()=>type=>type;window.__vite_plugin_react_preamble_installed__=true;
  import React from '/.tmp/vite-collection-management/deps/react.js';import ReactDOM from '/.tmp/vite-collection-management/deps/react-dom_client.js';
  import '/src/index.css';import '/src/kids-colorful.css';import '/src/learning-layout.css';import '/src/learning-theme.css';import '/src/management.css';import '/src/home-theme.css';
  const {browserStorage}=await import('/src/lib/browserStorage.js');await browserStorage.ready();
  const auth=await import('/src/lib/auth.js');await auth.saveAdminSession('teacher');await auth.saveGrowthSession('teacher',{token:'fixture-admin-token',expires_at:'2099-01-01'});
  const {default:Console}=await import('/src/components/StudentConsole.jsx');
  const root=ReactDOM.createRoot(document.getElementById('root'));
  root.render(React.createElement(Console,{adminUser:'teacher',onActAs:()=>{},onExit:()=>{}}));
  window.showStudentAdmin=async()=>{await auth.saveSession('ycj');const {default:Admin}=await import('/src/components/Admin.jsx');root.render(React.createElement(Admin,{today:new Date(),username:'ycj',initialTab:'collection',onClose:()=>{},onChanged:()=>{}}));};
  window.showParentAdmin=async()=>{await browserStorage.removeItem('study-helper-admin-session');await auth.saveSession('ycj');await auth.saveGrowthSession('ycj',{token:'fixture-ycj-token',expires_at:'2099-01-01'});const {default:Admin}=await import('/src/components/Admin.jsx');root.render(React.createElement(Admin,{key:'parent',today:new Date(),username:'ycj',onClose:()=>{},onChanged:()=>{}}));};
  </script></body></html>
` }))
const output = '.tmp/collection-management'
await mkdir(output, { recursive: true })
const row = name => page.getByRole('article', { name, exact: true })
const waitCount = (name, count) => page.waitForFunction(({ name, count }) => [...document.querySelectorAll('.student-collectible')].find(el => el.getAttribute('aria-label') === name)?.querySelector('b')?.textContent === String(count), { name, count })
try {
  await page.goto(`${base}/__collection-admin`, { waitUntil: 'domcontentloaded', timeout: 60000 })
  await page.locator('.sc-card').first().waitFor({ timeout: 60000 })
  await page.locator('.sc-card').filter({ hasText: 'ycj' }).getByRole('button', { name: '管理藏品', exact: true }).click()
  await waitCount('金色大便', 3)
  assert.equal(await row('金色大便').getByRole('button', { name: '移除金色大便', exact: true }).isEnabled(), true)
  for (const count of [2, 1, 0]) {
    await row('金色大便').getByRole('button', { name: '移除金色大便', exact: true }).click()
    await waitCount('金色大便', count)
    if (count === 2) assert.equal(profiles.get('ycj').data.lights.phoenix, 1)
    if (count === 1) assert.equal(profiles.get('ycj').data.lights.phoenix, 0)
  }
  assert.equal(profiles.get('ycj').data.slots[5], undefined)
  assert.equal(profiles.get('ycj').data.slots[9], 'voyager')
  assert.equal(await row('金色大便').getByRole('button', { name: '移除金色大便', exact: true }).isDisabled(), true)
  await page.getByRole('spinbutton', { name: '每次调整数量' }).fill('3')
  await row('金色大便').getByRole('button', { name: '添加金色大便', exact: true }).click()
  await waitCount('金色大便', 3)
  assert.equal(profiles.get('ycj').data.lights.phoenix, undefined)
  await page.getByRole('spinbutton', { name: '每次调整数量' }).fill('1')
  conflict = true
  const beforeWrites = writes.length
  await row('金色大便').getByRole('button', { name: '添加金色大便', exact: true }).click()
  await waitCount('金色大便', 5)
  assert.equal(writes.length - beforeWrites, 2, 'CAS conflict reads latest state and retries')
  assert.deepEqual(profiles.get('ycj').data.days, { ...original.days, concurrent: { learned: 1 } })
  assert.deepEqual(profiles.get('ycj').data.draws, original.draws)
  loseResponse = true
  await row('金色大便').getByRole('button', { name: '添加金色大便', exact: true }).click()
  await page.getByRole('alert').filter({ hasText: '刷新核对数量' }).waitFor()
  assert.equal(profiles.get('ycj').data.inventory.phoenix, 6)
  assert.equal(await row('金色大便').getByRole('button', { name: '添加金色大便', exact: true }).isDisabled(), true)
  await page.getByRole('button', { name: '刷新藏品', exact: true }).click()
  await waitCount('金色大便', 6)
  await page.getByRole('spinbutton', { name: '每次调整数量' }).fill('0')
  assert.equal(await row('金色大便').getByRole('button', { name: '添加金色大便', exact: true }).isDisabled(), true)
  await page.getByRole('spinbutton', { name: '每次调整数量' }).fill('1')
  await page.screenshot({ path: `${output}/desktop.png` })
  await page.setViewportSize({ width: 390, height: 844 })
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.screenshot({ path: `${output}/mobile.png` })
  await page.getByRole('button', { name: '关闭藏品管理', exact: true }).click()
  await page.locator('.sc-card').filter({ hasText: 'other' }).getByRole('button', { name: '管理藏品', exact: true }).click()
  await waitCount('战术毛毛虫', 0)
  await row('战术毛毛虫').getByRole('button', { name: '添加战术毛毛虫', exact: true }).click()
  await waitCount('战术毛毛虫', 1)
  assert.equal(profiles.get('ycj').data.inventory.phoenix, 6)
  failRead = true
  await page.getByRole('button', { name: '刷新藏品', exact: true }).click()
  await page.getByRole('alert').filter({ hasText: 'fixture read failure' }).waitFor()
  assert.equal(await row('战术毛毛虫').getByRole('button', { name: '添加战术毛毛虫', exact: true }).isDisabled(), true)
  failRead = false
  assert.equal(await page.evaluate(async () => (await import('/src/lib/auth.js')).getCurrentUser()), null, 'The console entry never impersonates a student')
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.evaluate(() => window.showStudentAdmin())
  await page.getByRole('navigation', { name: '后台功能' }).getByRole('button', { name: /藏品管理/ }).waitFor()
  await waitCount('金色大便', 6)
  await page.locator('.admin-panel').evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)))
  await page.screenshot({ path: `${output}/student-admin.png` })
  const denial = await page.evaluate(async () => {
    const auth = await import('/src/lib/auth.js')
    const before = auth.getCurrentUser()
    const {browserStorage}=await import('/src/lib/browserStorage.js')
    await browserStorage.removeItem('study-helper-admin-session')
    try { await (await import('/src/store/growth.js')).adjustStudentCollectible('other', 'phoenix', 1); return null }
    catch(e) { return { before, message: e.message } }
  })
  assert.equal(denial.before, 'ycj')
  assert.match(denial.message, /管理员/)
  await page.evaluate(() => window.showParentAdmin())
  await page.getByLabel('管理密码', { exact: true }).fill('wrong')
  await page.getByRole('button', { name: '进入管理台 →' }).click()
  await page.getByText('密码不对哦，再试试～').waitFor()
  assert.equal(await page.getByRole('button', { name: '管理藏品', exact: true }).count(), 0)
  await page.getByLabel('管理密码', { exact: true }).fill('fixture-parent-password')
  await page.getByRole('button', { name: '进入管理台 →' }).click()
  await page.getByRole('button', { name: '管理藏品', exact: true }).click()
  await page.getByRole('navigation', { name: '后台功能' }).getByRole('button', { name: /藏品管理/ }).waitFor()
  await waitCount('金色大便', 6)
  await row('金色大便').getByRole('button', { name: '添加金色大便', exact: true }).click()
  await waitCount('金色大便', 7)
  await row('金色大便').getByRole('button', { name: '移除金色大便', exact: true }).click()
  await waitCount('金色大便', 6)
  await page.locator('.admin-panel').evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)))
  await page.locator('.admin-panel').evaluate(el => { el.scrollTop = 0 })
  await page.screenshot({ path: `${output}/parent-admin-desktop.png` })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: '管理藏品', exact: true }).waitFor({ state: 'visible' })
  await page.locator('.admin-panel').evaluate(el => { el.scrollTop = 0 })
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.screenshot({ path: `${output}/parent-admin-mobile.png` })
  await page.setViewportSize({ width: 320, height: 700 })
  await page.locator('.admin-panel').evaluate(element => { element.scrollTop = 0; element.scrollLeft = 0 })
  const entryBounds = await page.locator('.admin-header-actions').getByRole('button', { name: '新增奖池', exact: true }).boundingBox()
  assert(entryBounds && entryBounds.x >= 0 && entryBounds.x + entryBounds.width <= 320)
  assert.equal(profiles.get('other').data.inventory.phoenix, 1)
  assert.deepEqual(errors, [])
  console.log('PASS: master console and parent password-gated backend entries; parent adds/removes own items; cross-student access denied; counts/lights/slots; CAS retries; lost receipt; desktop/mobile; no real backend writes.')
} catch (error) {
  console.error({ errors, body: await page.locator('body').innerText() })
  await page.screenshot({ path: `${output}/failure.png` })
  throw error
} finally { await browser.close(); await server.close() }
