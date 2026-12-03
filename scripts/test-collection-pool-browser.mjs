import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFile, mkdir } from 'node:fs/promises'
import { createServer } from 'vite'
import { browserTestVite } from './browser-test-vite.mjs'
import { applyGrowthChangesModel } from './word-batch-test-model.mjs'
import { COLLECTIBLES } from '../src/data/collectibles.js'

const require = createRequire(import.meta.url)
const { chromium } = require('../.tmp/cloudbase-publish/browser-runtime/node_modules/playwright')
const base = 'http://127.0.0.1:5191'
const vite = await createServer({ ...browserTestVite('collection-pool'), server: { host: '127.0.0.1', port: 5191, strictPort: true, hmr: false } })
await vite.listen()
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-features=LocalNetworkAccessChecks,LocalNetworkAccessChecksWebSockets'] })
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
page.setDefaultTimeout(25000)
const errors = [], catalog = [], writes = [], uploads = []
const builtins = COLLECTIBLES.map(item=>({...item,builtin:true,season:item.season||1,targets:null}))
const uploadedFiles = new Map()
const pendingRequests = new Set()
page.on('request', request => pendingRequests.add(request.url()))
page.on('requestfinished', request => pendingRequests.delete(request.url()))
page.on('requestfailed', request => { pendingRequests.delete(request.url()); console.error('request failed', request.url(), request.failure()) })
const state = { days: { '2026-10-30': { rewards: { words: { earnedAt: 'fixture' } } } }, inventory: { phoenix: 3 }, slots: { 5: 'phoenix' }, lights: { phoenix: 2 }, draws: [{ id: 'legacy', itemId: 'phoenix' }] }
const original = structuredClone(state)
const row = { revision: 1, data: state }
let loseReceipt = false, loseEditReceipt = false, editConflict = false, loseDeleteReceipt = false, deleteConflict = false, deletions = 0
page.on('pageerror', e => { errors.push(e.message); console.error(e.message) })
page.on('console', msg => { if (msg.type() === 'error') console.error(msg.text()) })
await page.route('https://**/*', route => route.abort())
await page.route(/\/src\/lib\/cloudbase(?:\.js)?(?:\?.*)?$/, route => route.fulfill({ contentType: 'text/javascript', body: `
  export const MEDIA_BUCKET='fixture';
  export const database={rpc:async(name,args)=>{const r=await fetch('/__rpc/'+name,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(args)});const data=await r.json();return r.ok?{data,error:null}:{data:null,error:data}},
  storage:{from:()=>({upload:async(path,bytes,options)=>{const r=await fetch('/__upload/'+path,{method:'POST',body:bytes});return {error:r.ok?null:{message:'upload failed'}}},getPublicUrl:path=>({data:{publicUrl:location.origin+'/__models/'+path}})})}};
` }))
await page.route('**/src/store/students*', route => route.fulfill({ contentType: 'text/javascript', body: `export const listStudents=async()=>[{username:'lzh'},{username:'ycx'}],getStudentStats=async()=>({}),createStudent=async()=>{},resetStudentPassword=async()=>{},deleteStudent=async()=>{};` }))
await page.route(`${base}/__upload/**`, route => { uploads.push(route.request().url()); uploadedFiles.set(route.request().url().split('/').at(-1), route.request().postDataBuffer()); return route.fulfill({ json: { ok: true } }) })
await page.route(`${base}/__models/**`, async route => route.fulfill({ body: await readFile(route.request().url().endsWith('.png') ? 'public/collectibles/fluffy-little-friend-v1.png' : 'public/collectibles/fluffy-little-friend-v1.glb'), contentType: route.request().url().endsWith('.png') ? 'image/png' : 'model/gltf-binary' }))
await page.route(`${base}/__rpc/**`, async route => {
  const args = route.request().postDataJSON(), method = route.request().url().split('/').at(-1)
  if (method === 'verify_login') return route.fulfill({ json: args.candidate_username === 'lzh' && args.candidate_password === 'fixture-parent' })
  if (method === 'get_collection_catalog') {
    assert.equal(args.p_include_builtin,true,'new client explicitly negotiates built-in metadata')
    return route.fulfill({ json: [...builtins,...catalog].filter(item => args.p_include_deleted || !item.deleted) })
  }
  if (method === 'delete_collection_item') {
    const source = builtins.some(item=>item.id===args.p_item_id) ? builtins : catalog
    const index = source.findIndex(item => item.id === args.p_item_id), item = source[index]
    if (args.p_user !== 'teacher' && (args.p_user !== 'lzh' || JSON.stringify(item.targets) !== '["lzh"]')) return route.fulfill({status:403,json:{message:'只能删除本账号专属的奖品'}})
    if (item.deleted) return route.fulfill({json:item})
    if (deleteConflict) { deleteConflict=false; source[index]={...item,name:item.name+'（他处已更新）'}; return route.fulfill({status:409,json:{message:'藏品信息已被其他页面修改，请刷新奖池后重新确认删除'}}) }
    if (JSON.stringify(item) !== JSON.stringify(args.p_expected)) return route.fulfill({status:409,json:{message:'请刷新奖池后重新确认删除'}})
    source[index]={...item,deleted:true,deletedAt:'fixture-only',deletedBy:args.p_user}; deletions++
    if (loseDeleteReceipt) { loseDeleteReceipt=false; return route.fulfill({status:503,json:{message:'模拟删除成功但回执丢失'}}) }
    return route.fulfill({json:source[index]})
  }
  if (method === 'update_collection_item') {
    const index = catalog.findIndex(item => item.id === args.p_item_id)
    const previous = catalog[index]
    const next = {...args.p_expected,...args.p_changes}
    if (args.p_user !== 'teacher' && (args.p_user !== 'lzh' || JSON.stringify(previous.targets) !== '["lzh"]' || JSON.stringify(next.targets) !== '["lzh"]')) return route.fulfill({ status:403, json:{message:'当前后台只能编辑本账号专属的奖品'} })
    if (editConflict) { editConflict=false; catalog[index] = {...previous,description:'其他页面更新的介绍'}; return route.fulfill({status:409,json:{message:'藏品信息已被其他页面修改，请刷新奖池后重新编辑'}}) }
    if (JSON.stringify(previous) !== JSON.stringify(args.p_expected) && JSON.stringify(previous) !== JSON.stringify(next)) return route.fulfill({ status:409,json:{message:'藏品信息已被其他页面修改，请刷新奖池后重新编辑'} })
    catalog[index] = next
    if (loseEditReceipt) { loseEditReceipt=false; return route.fulfill({status:503,json:{message:'模拟编辑成功但回执丢失'}}) }
    return route.fulfill({json:next})
  }
  if (method === 'authorize_collection_import') {
    if (args.p_user === 'teacher' && args.p_token === 'fixture-teacher') return route.fulfill({ json: true })
    if (args.p_user === 'lzh' && args.p_token === 'fixture-lzh' && JSON.stringify(args.p_targets) === '["lzh"]') return route.fulfill({ json: true })
    return route.fulfill({ status: 403, json: { message: '当前后台只能为本账号添加奖池' } })
  }
  if (method === 'publish_collection_item') {
    if (args.p_user === 'teacher') assert.equal(args.p_token, 'fixture-teacher')
    else { assert.equal(args.p_user, 'lzh'); assert.equal(args.p_token, 'fixture-lzh'); assert.deepEqual(args.p_item.targets, ['lzh']) }
    assert(args.p_item.modelUrl.includes('/' + args.p_user + '/' + args.p_item.id + '.glb'))
    if (!catalog.some(item => item.id === args.p_item.id)) catalog.push(args.p_item)
    if (loseReceipt) { loseReceipt = false; return route.fulfill({ status: 503, json: { message: '模拟保存成功但回执丢失' } }) }
    return route.fulfill({ json: args.p_item })
  }
  if (method === 'get_study_growth_since') return route.fulfill({ json: row })
  if (method === 'save_study_growth_changes') {
    writes.push(args)
    assert.equal(args.p_user, 'lzh')
    assert.equal(args.p_revision, row.revision)
    row.data = applyGrowthChangesModel(row.data, args.p_changes); row.revision++
    return route.fulfill({ json: true })
  }
  return route.fulfill({ json: null })
})
await page.route(`${base}/__pool`, route => route.fulfill({ contentType: 'text/html', body: `
<html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module">
import RefreshRuntime from '/@react-refresh';RefreshRuntime.injectIntoGlobalHook(window);window.$RefreshReg$=()=>{};window.$RefreshSig$=()=>type=>type;window.__vite_plugin_react_preamble_installed__=true;
import React from '/.tmp/vite-collection-pool/deps/react.js';import ReactDOM from '/.tmp/vite-collection-pool/deps/react-dom_client.js';import '/src/index.css';import '/src/management.css';
window.testStage='storage-import';const {browserStorage}=await import('/src/lib/browserStorage.js');window.testStage='storage-ready';await browserStorage.ready();window.testStage='auth';
const auth=await import('/src/lib/auth.js');await auth.saveAdminSession('teacher');await auth.saveGrowthSession('teacher',{token:'fixture-teacher',expires_at:'2099-01-01'});await auth.saveSession('lzh');
window.testStage='pool-import';const {default:Pool}=await import('/src/components/CollectionPoolAdmin.jsx');window.testStage='console-import';const {default:Console}=await import('/src/components/StudentConsole.jsx');window.testStage='admin-import';const {default:Admin}=await import('/src/components/Admin.jsx');window.testStage='room-import';const {default:Room}=await import('/src/components/CollectionRoom.jsx');window.testStage='render';
const root=ReactDOM.createRoot(document.getElementById('root'));window.showPool=()=>root.render(React.createElement(Pool,{username:'lzh'}));window.showConsole=()=>root.render(React.createElement(Console,{adminUser:'teacher'}));window.showAdmin=()=>root.render(React.createElement(Admin,{username:'lzh',today:new Date(),initialTab:'pool',onClose:()=>{}}));window.showRoom=()=>root.render(React.createElement(Room,{onClose:()=>{}}));window.showPool();
window.showParent=async()=>{await browserStorage.removeItem('study-helper-admin-session');await auth.saveGrowthSession('lzh',{token:'fixture-lzh',expires_at:'2099-01-01'});root.render(React.createElement(Admin,{key:'parent',username:'lzh',today:new Date(),onClose:()=>{}}))};
window.showAdminPool=async()=>{await auth.saveAdminSession('teacher');root.render(React.createElement(Pool,{key:'admin-edit',username:'lzh'}))};
</script></body></html>` }))
const output = '.tmp/collection-pool'
await mkdir(output, { recursive: true })
const source = 'public/collectibles/fluffy-little-friend-v1.glb'
let firstUpload = true
const prepare = async name => {
  if (firstUpload) {
    firstUpload = false
    const bytes = await readFile(source)
    await page.locator('.pool-dropzone').evaluate((element, base64) => {
      const transfer = new DataTransfer()
      transfer.items.add(new File([Uint8Array.from(atob(base64), char => char.charCodeAt(0))], 'fluffy-friend.glb'))
      element.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }))
    }, bytes.toString('base64'))
  } else await page.getByLabel('选择奖池模型', { exact: true }).setInputFiles(source)
  await page.getByLabel('奖池藏品名称', { exact: true }).fill(name)
  await page.getByRole('button', { name: '读取并预览', exact: true }).click()
  await page.getByRole('status').filter({ hasText: '模型已就绪' }).waitFor()
  await page.getByText('15,426 个三角面', { exact: true }).waitFor()
  await page.getByRole('img', { name: new RegExp(name + '的 3D 预览') }).waitFor()
}
try {
  await page.goto(base + '/__pool')
  await page.getByRole('heading', { name: '拖入模型，扩充奖池', exact: true }).waitFor({ timeout: 60000 })
  await page.getByLabel('选择奖池模型', { exact: true }).setInputFiles({ name: 'invalid.glb', mimeType: 'model/gltf-binary', buffer: Buffer.from('not-a-real-model') })
  await page.getByRole('button', { name: '读取并预览', exact: true }).click()
  await page.getByRole('alert').filter({ hasText: '有效' }).waitFor()
  assert(await page.getByRole('button', { name: '加入奖池 · 保持未解锁', exact: true }).isDisabled())
  assert.equal(uploads.length, 0)
  await page.getByLabel('奖池加入范围', { exact: true }).selectOption('student')
  await prepare('lzh 的绵羊伙伴')
  await page.screenshot({ path: output + '/desktop.png', fullPage: true })
  await page.setViewportSize({ width: 390, height: 844 })
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.screenshot({ path: output + '/mobile.png', fullPage: true })
  loseReceipt = true
  await page.getByRole('button', { name: '加入奖池 · 保持未解锁', exact: true }).click()
  await page.getByRole('alert').filter({ hasText: '回执丢失' }).waitFor()
  assert.equal(catalog.length, 1)
  await page.getByRole('button', { name: '加入奖池 · 保持未解锁', exact: true }).click()
  await page.getByRole('status').filter({ hasText: '已将 1 件藏品加入lzh' }).waitFor()
  assert.equal(catalog.length, 1, 'retry must not create another prize')
  assert.deepEqual(uploadedFiles.get(catalog[0].id + '.glb'), await readFile(source), 'upload original GLB bytes without conversion')
  const cover = uploadedFiles.get(catalog[0].id + '.png')
  assert.equal(cover.subarray(1, 4).toString(), 'PNG')
  assert.equal(cover.readUInt32BE(16), 512); assert.equal(cover.readUInt32BE(20), 512)
  assert(cover.length > 10000, 'local renderer produces a model thumbnail')
  assert.equal(catalog[0].quality, 'red'); assert.deepEqual(catalog[0].targets, ['lzh'])
  assert.deepEqual(row.data, original, 'publishing must not modify inventory, lights, tickets or history')
  assert.equal(writes.length, 0)
  await page.getByLabel('奖池加入范围', { exact: true }).selectOption('all')
  await page.getByLabel('奖池藏品品质', { exact: true }).selectOption('blue')
  await prepare('大家的绵羊伙伴')
  await page.getByRole('button', { name: '加入奖池 · 保持未解锁', exact: true }).click()
  await page.getByRole('status').filter({ hasText: '已将 1 件藏品加入所有学生' }).waitFor()
  assert.equal(catalog.length, 2); assert.equal(catalog[1].targets, null); assert.equal(catalog[1].quality, 'blue')
  assert.equal(uploads.length, 6)
  const eligible = await page.evaluate(async () => {
    const {collectiblesForUser}=await import('/src/data/collectibles.js')
    return Object.fromEntries(['lzh','ycx','future'].map(user=>[user,collectiblesForUser(user).map(item=>item.id)]))
  })
  assert(eligible.lzh.includes(catalog[0].id)); assert(!eligible.ycx.includes(catalog[0].id)); assert(eligible.future.includes(catalog[1].id))
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.evaluate(() => window.showRoom())
  await page.getByRole('button', { name: /藏品仓库/ }).click()
  await page.getByRole('button', { name: 'lzh 的绵羊伙伴 · 未解锁', exact: true }).waitFor()
  assert(await page.getByRole('button', { name: 'lzh 的绵羊伙伴 · 未解锁', exact: true }).isDisabled())
  await page.getByRole('button', { name: '毛绒小伙伴', exact: true }).click()
  await page.getByRole('img', { name: /毛绒小伙伴的 3D 预览/ }).waitFor()
  await page.screenshot({ path: output + '/lzh-red.png', fullPage: true })
  await page.getByRole('button', { name: '关闭仓库', exact: true }).click()
  const draw = await page.evaluate(async () => {
    const old = crypto.getRandomValues.bind(crypto)
    crypto.getRandomValues = bytes => { bytes.fill(4294967295); return bytes }
    try { return await (await import('/src/store/growth.js')).drawReward() } finally { crypto.getRandomValues = old }
  })
  assert.equal(draw.result.itemId, catalog[0].id)
  assert.equal(row.data.inventory[catalog[0].id], 1)
  assert.deepEqual(row.data.slots, original.slots); assert.deepEqual(row.data.lights, original.lights)
  await page.evaluate(id => import('/src/store/growth.js').then(g => g.placeCollectible(0,id)), catalog[0].id)
  assert.equal(row.data.seasonSlots['1']['0'], catalog[0].id)
  await page.evaluate(() => window.showConsole())
  await page.getByRole('button', { name: '◇ 新增奖池', exact: true }).click()
  await page.getByRole('dialog', { name: '新增奖池', exact: true }).waitFor()
  await page.getByRole('button', { name: '关闭新增奖池', exact: true }).click()
  await page.evaluate(() => window.showAdmin())
  await page.getByRole('heading', { name: '拖入模型，扩充奖池', exact: true }).waitFor()
  await page.evaluate(() => window.showParent())
  await page.getByLabel('管理密码', { exact: true }).fill('fixture-parent')
  assert.equal(await page.locator('.admin-header-actions').getByRole('button', { name: '新增奖池', exact: true }).count(), 0)
  await page.getByRole('button', { name: '进入管理台 →' }).click()
  await page.locator('.admin-header-actions').getByRole('button', { name: '新增奖池', exact: true }).click()
  await page.getByRole('heading', { name: '拖入模型，扩充奖池', exact: true }).waitFor()
  assert(await page.getByLabel('奖池加入范围', { exact: true }).isDisabled())
  assert.equal(await page.getByLabel('奖池目标学生', { exact: true }).inputValue(), 'lzh')
  assert.equal(await page.getByLabel('奖池加入范围', { exact: true }).locator('option[value="all"]').count(), 0)
  await prepare('家长新增的伙伴')
  const beforeParent = structuredClone(row.data)
  await page.getByRole('button', { name: '加入奖池 · 保持未解锁', exact: true }).click()
  await page.getByRole('status').filter({ hasText: '已将 1 件藏品加入lzh' }).waitFor()
  assert.equal(catalog.length, 3); assert.deepEqual(catalog[2].targets, ['lzh'])
  assert.deepEqual(row.data, beforeParent, 'parent publication expands pool without granting inventory')
  const unauthorized = await page.evaluate(async () => {
    const { publishCollectionItem } = await import('/src/store/collectionCatalog.js')
    const attempts = []
    for (const targets of [null, ['ycx']]) {
      try { await publishCollectionItem({ id: 'invalid-scope', targets }, new Blob(), new Blob()); attempts.push(null) }
      catch(error) { attempts.push(error.message) }
    }
    return attempts
  })
  assert(unauthorized.every(message => /本账号/.test(message)))
  assert.equal(uploads.length, 8, 'out-of-scope writes denied before uploading')
  await page.getByRole('button',{name:'编辑家长新增的伙伴',exact:true}).click()
  await page.getByLabel('编辑藏品名称',{exact:true}).fill('   ')
  assert(await page.getByRole('button',{name:'保存修改',exact:true}).isDisabled())
  await page.getByLabel('编辑藏品名称',{exact:true}).fill('家长改好的名字')
  await page.getByLabel('编辑藏品介绍',{exact:true}).fill('家长补充的介绍')
  await page.getByLabel('编辑藏品品质',{exact:true}).selectOption('gold')
  await page.getByLabel('编辑藏品赛季',{exact:true}).selectOption('2')
  const parentModelUrl = catalog[2].modelUrl
  loseEditReceipt = true
  await page.getByRole('button',{name:'保存修改',exact:true}).click()
  await page.getByRole('alert').filter({hasText:'编辑成功但回执丢失'}).waitFor()
  await page.getByRole('button',{name:'保存修改',exact:true}).click()
  await page.getByRole('status').filter({hasText:'「家长改好的名字」的信息已保存'}).waitFor()
  assert.equal(catalog[2].quality,'gold'); assert.equal(catalog[2].season,2)
  assert.equal(catalog[2].modelUrl,parentModelUrl); assert.equal(catalog.length,3)
  assert.deepEqual(row.data,beforeParent)
  assert.equal(await page.getByRole('button',{name:'编辑大家的绵羊伙伴',exact:true}).count(),0,'parent cannot edit a shared prize')
  await page.getByRole('button',{name:'编辑家长改好的名字',exact:true}).click()
  await page.getByLabel('编辑藏品名称',{exact:true}).fill('未保存的名字')
  await page.getByRole('button',{name:'取消编辑',exact:true}).click()
  assert.equal(catalog[2].name,'家长改好的名字')
  await page.getByRole('button',{name:'编辑家长改好的名字',exact:true}).click()
  await page.getByLabel('编辑藏品名称',{exact:true}).fill('冲突时不能覆盖')
  editConflict = true
  await page.getByRole('button',{name:'保存修改',exact:true}).click()
  await page.getByRole('alert').filter({hasText:'其他页面修改'}).waitFor()
  await page.getByRole('button',{name:'刷新奖池',exact:true}).click()
  await page.getByText('其他页面更新的介绍',{exact:true}).waitFor()
  assert.equal(catalog[2].name,'家长改好的名字')
  await page.screenshot({ path: output + '/parent-pool-desktop.png', fullPage: true })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.locator('.admin-header-actions').getByRole('button', { name: '新增奖池', exact: true }).waitFor()
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.screenshot({ path: output + '/parent-pool-mobile.png', fullPage: true })
  await page.setViewportSize({ width: 320, height: 700 })
  await page.locator('.admin-panel').evaluate(element => { element.scrollTop = 0; element.scrollLeft = 0 })
  const entryBounds = await page.locator('.admin-header-actions').getByRole('button', { name: '新增奖池', exact: true }).boundingBox()
  assert(entryBounds && entryBounds.x >= 0 && entryBounds.x + entryBounds.width <= 320, 'quick entry remains inside narrow phone viewport')
  await page.setViewportSize({width:1440,height:1000})
  await page.evaluate(() => window.showAdminPool())
  await page.getByRole('button',{name:'编辑lzh 的绵羊伙伴',exact:true}).click()
  await page.getByLabel('编辑藏品名称',{exact:true}).fill('改名后的绵羊')
  await page.getByLabel('编辑藏品介绍',{exact:true}).fill('更新后的藏品介绍')
  await page.getByLabel('编辑藏品品质',{exact:true}).selectOption('green')
  await page.getByLabel('编辑适用学生',{exact:true}).selectOption(['ycx'])
  await page.screenshot({path:output+'/edit-desktop.png',fullPage:true})
  await page.setViewportSize({width:390,height:844})
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.screenshot({path:output+'/edit-mobile.png',fullPage:true})
  const beforeEdit = structuredClone(row.data), originalModel = catalog[0].modelUrl
  await page.getByRole('button',{name:'保存修改',exact:true}).click()
  await page.getByRole('status').filter({hasText:'「改名后的绵羊」的信息已保存'}).waitFor()
  assert.deepEqual(row.data,beforeEdit); assert.equal(catalog[0].modelUrl,originalModel)
  assert.deepEqual(catalog[0].targets,['ycx'])
  assert.equal(uploads.length,8,'editing metadata does not upload or duplicate models')
  await page.evaluate(() => window.showRoom())
  await page.getByRole('button',{name:/藏品仓库/}).click()
  await page.getByRole('button',{name:'改名后的绵羊',exact:true}).click()
  await page.getByText('更新后的藏品介绍',{exact:true}).waitFor()
  const archived = await page.evaluate(id => import('/src/data/collectibles.js').then(data=>({eligible:data.collectiblesForUser('lzh').some(item=>item.id===id),owned:data.collectionItemsForUser('lzh',{[id]:1}).some(item=>item.id===id)})),catalog[0].id)
  assert.deepEqual(archived,{eligible:false,owned:true})
  await page.getByRole('button',{name:'关闭仓库',exact:true}).click()
  await page.getByRole('button',{name:'查看概率与记录 ↗',exact:true}).click()
  await page.getByRole('dialog',{name:'收藏概率与记录',exact:true}).getByText('改名后的绵羊',{exact:true}).waitFor()
  await page.evaluate(() => window.showParent())
  await page.getByLabel('管理密码',{exact:true}).fill('fixture-parent')
  await page.getByRole('button',{name:'进入管理台 →'}).click()
  await page.locator('.admin-header-actions').getByRole('button',{name:'新增奖池',exact:true}).click()
  await page.getByRole('button',{name:'删除家长改好的名字',exact:true}).click()
  await page.getByRole('group',{name:'确认删除家长改好的名字',exact:true}).waitFor()
  await page.getByRole('button',{name:'取消删除',exact:true}).click()
  assert.equal(deletions,0,'cancel never contacts deletion RPC')
  await page.getByRole('button',{name:'删除家长改好的名字',exact:true}).click()
  deleteConflict=true
  await page.getByRole('button',{name:'确认删除',exact:true}).click()
  await page.getByRole('alert').filter({hasText:'重新确认删除'}).waitFor()
  assert.equal(deletions,0)
  await page.getByRole('button',{name:'刷新奖池',exact:true}).click()
  await page.getByRole('button',{name:'删除家长改好的名字（他处已更新）',exact:true}).click()
  const beforeDelete = structuredClone(row.data), originalParentModel = catalog[2].modelUrl
  loseDeleteReceipt=true
  await page.getByRole('button',{name:'确认删除',exact:true}).click()
  await page.getByRole('alert').filter({hasText:'删除成功但回执丢失'}).waitFor()
  await page.getByRole('button',{name:'确认删除',exact:true}).click()
  await page.getByRole('status').filter({hasText:'已从奖池删除'}).waitFor()
  assert.equal(deletions,1); assert(catalog[2].deleted)
  assert.equal(catalog[2].modelUrl,originalParentModel)
  assert.deepEqual(row.data,beforeDelete)
  assert.equal(await page.getByRole('article',{name:'奖品：家长改好的名字（他处已更新）',exact:true}).count(),0)
  assert.equal(await page.getByRole('button',{name:'删除大家的绵羊伙伴',exact:true}).count(),0)
  const deleteDenied = await page.evaluate(async id => {
    const {collectionCatalogSnapshot}=await import('/src/lib/collectionCatalogRegistry.js')
    try { await (await import('/src/store/collectionCatalog.js')).deleteCollectionItem(collectionCatalogSnapshot().find(item=>item.id===id));return null }
    catch(error) {return error.message}
  },catalog[1].id)
  assert.match(deleteDenied,/本账号专属/)
  assert.equal(await page.getByRole('button',{name:'删除远行手提箱',exact:true}).count(),0,'parent cannot delete shared built-ins')
  await page.evaluate(() => window.showAdminPool())
  await page.getByRole('button',{name:'删除改名后的绵羊',exact:true}).click()
  await page.setViewportSize({width:1440,height:1000})
  await page.screenshot({path:output+'/delete-desktop.png',fullPage:true})
  await page.setViewportSize({width:390,height:844})
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.screenshot({path:output+'/delete-mobile.png',fullPage:true})
  await page.getByRole('button',{name:'确认删除',exact:true}).click()
  await page.getByRole('status').filter({hasText:'已从奖池删除「改名后的绵羊」'}).waitFor()
  assert.equal(deletions,2); assert(catalog[0].deleted)
  assert.deepEqual(row.data,beforeDelete,'retirement preserves inventory, lights, placements, tickets and history')
  assert.equal(uploads.length,8,'retirement never removes or reuploads assets')
  const retired = await page.evaluate(async id => {
    const data=await import('/src/data/collectibles.js')
    return {eligible:data.collectiblesForUser('ycx').some(item=>item.id===id),owned:data.collectionItemsForUser('lzh',{[id]:1}).some(item=>item.id===id),model:data.collectibleOf(id).modelUrl}
  },catalog[0].id)
  assert.equal(retired.eligible,false); assert.equal(retired.owned,true); assert.equal(retired.model,originalModel)
  await page.evaluate(() => window.showRoom())
  await page.getByRole('button',{name:/藏品仓库/}).click()
  await page.getByRole('button',{name:'改名后的绵羊',exact:true}).click()
  await page.getByText('更新后的藏品介绍',{exact:true}).waitFor()
  await page.getByRole('img',{name:/改名后的绵羊的 3D 预览/}).waitFor()
  await page.getByRole('button',{name:'关闭仓库',exact:true}).click()
  await page.evaluate(id=>import('/src/store/growth.js').then(g=>g.placeCollectible(9,id)),catalog[0].id)
  assert.equal(row.data.seasonSlots['1']['9'],catalog[0].id,'retired owned model remains placeable')
  await page.evaluate(id=>import('/src/store/growth.js').then(g=>g.adjustStudentCollectible('lzh',id,-1)),catalog[0].id)
  assert.equal(row.data.inventory[catalog[0].id],undefined)
  await page.getByRole('button',{name:'查看概率与记录 ↗',exact:true}).click()
  await page.getByRole('dialog',{name:'收藏概率与记录',exact:true}).getByText('改名后的绵羊',{exact:true}).waitFor()
  await page.evaluate(() => window.showAdminPool())
  for (const item of builtins) assert.equal(await page.getByRole('button',{name:'删除'+item.name,exact:true}).count(),1,`${item.id} has deletion action`)
  const beforeBuiltinDelete=structuredClone(row.data)
  for (const name of ['远行手提箱','晨曦城堡','战术毛毛虫']) {
    await page.getByRole('button',{name:'删除'+name,exact:true}).click()
    await page.getByRole('button',{name:'取消删除',exact:true}).click()
    assert.equal(builtins.find(item=>item.name===name).deleted,undefined)
    await page.getByRole('button',{name:'删除'+name,exact:true}).click()
    await page.getByRole('button',{name:'确认删除',exact:true}).click()
    await page.getByRole('status').filter({hasText:`已从奖池删除「${name}」`}).waitFor()
    assert.equal(await page.getByRole('article',{name:'奖品：'+name,exact:true}).count(),0)
  }
  assert.deepEqual(row.data,beforeBuiltinDelete)
  await page.getByRole('button',{name:'刷新奖池',exact:true}).click()
  assert.equal(await page.getByRole('button',{name:'删除远行手提箱',exact:true}).count(),0,'refresh retains builtin retirement')
  const builtinState=await page.evaluate(async()=>{
    const d=await import('/src/data/collectibles.js')
    return {eligible:d.collectiblesForUser('lzh').some(item=>item.id==='phoenix'),owned:d.collectionItemsForUser('lzh',{phoenix:3}).find(item=>item.id==='phoenix').shape}
  })
  assert.deepEqual(builtinState,{eligible:false,owned:'fluffy-friend'})
  await page.setViewportSize({width:1440,height:1000})
  await page.screenshot({path:output+'/all-items-delete-desktop.png',fullPage:true})
  await page.setViewportSize({width:390,height:844})
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  await page.screenshot({path:output+'/all-items-delete-mobile.png',fullPage:true})
  assert.deepEqual(errors, [])
  console.log('PASS: GLB import/edit, confirmed deletion/cancel/conflict/retry, parent scope, removed draw eligibility, earned inventory/lights/tickets/history/assets preserved, retired model preview/placement, desktop/mobile, no browser errors.')
} catch (e) { console.error(e, { pendingRequests: [...pendingRequests], state: await page.evaluate(() => ({ stage: window.testStage, text: document.body.innerText })) }); await page.screenshot({ path: output + '/failure.png' }).catch(() => {}); throw e }
finally { await browser.close(); await vite.close() }
