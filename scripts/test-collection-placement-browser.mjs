import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {createServer} from 'vite'
import {browserTestVite} from './browser-test-vite.mjs'
import {applyGrowthChangesModel} from './word-batch-test-model.mjs'
const require=createRequire(import.meta.url)
const {chromium}=require('../.tmp/cloudbase-publish/browser-runtime/node_modules/playwright')
const server=await createServer({...browserTestVite('collection-placement'),server:{host:'127.0.0.1',port:5195,strictPort:true,hmr:false}})
await server.listen()
let browser
try {
  browser=await chromium.launch({channel:'msedge',headless:true})
  const page=await browser.newPage()
  await page.clock.setFixedTime(new Date('2026-11-02T00:00:00Z'))
  await page.route('https://**/*',route=>route.abort())
  const row={revision:1,data:{inventory:{rocket:2,dragon:1,voyager:1},lights:{rocket:1},slots:{0:'voyager'},seasonSlots:{2:{0:'rocket',44:'rocket'}},days:{},draws:[]}}
  let writes=0
  await page.route(/\/src\/lib\/cloudbase(?:\.js)?(?:\?.*)?$/,route=>route.fulfill({contentType:'text/javascript',body:`export const database={rpc:async(name,args)=>{const r=await fetch('/__rpc/'+name,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(args)});return {data:await r.json(),error:null}}};`}))
  await page.route('**/__rpc/**',route=>{
    const name=new URL(route.request().url()).pathname.split('/').at(-1)
    const args=route.request().postDataJSON()
    assert.equal(args.p_user,'placement-fixture')
    assert.equal(args.p_token,'fixture-token')
    if(name==='get_study_growth_since') return route.fulfill({json:row})
    assert.equal(name,'save_study_growth_changes')
    assert.equal(args.p_revision,row.revision)
    row.data=applyGrowthChangesModel(row.data,args.p_changes);row.revision++;writes++
    return route.fulfill({json:true})
  })
  await page.route('http://127.0.0.1:5195/__placement',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><title>Isolated placement test</title>'}))
  await page.goto('http://127.0.0.1:5195/__placement')
  await page.evaluate(async()=>{
    const {browserStorage}=await import('/src/lib/browserStorage.js');await browserStorage.ready()
    const auth=await import('/src/lib/auth.js');await auth.saveSession('placement-fixture')
    await auth.saveGrowthSession('placement-fixture',{token:'fixture-token',expires_at:'2099-01-01'})
  })
  const place=(slot,item,season)=>page.evaluate(async({slot,item,season})=>{
    try {await(await import('/src/store/growth.js')).placeCollectible(slot,item,season);return null}
    catch(error){return error.message}
  },{slot,item,season})
  const original=structuredClone(row)
  assert.match(await place(44,'rocket',2),/只能放入红色藏品/)
  assert.match(await place(0,'dragon',2),/只能放入蓝色藏品/)
  assert.deepEqual(row,original,'Rejected placements must leave the saved profile intact')
  assert.equal(writes,0)
  assert.equal(await place(44,'dragon',2),null)
  assert.deepEqual(row.data.seasonSlots[2],{0:'rocket',44:'dragon'})
  assert.equal(await place(5,'rocket',2),null)
  assert.deepEqual(row.data.seasonSlots[2],{5:'rocket',44:'dragon'})
  assert.equal(await place(44,null,2),null)
  assert.deepEqual(row.data.seasonSlots[2],{5:'rocket'})
  assert.equal(await place(44,'voyager',1),null)
  assert.deepEqual(row.data.seasonSlots[1],{44:'voyager'})
  assert.deepEqual(row.data.inventory,original.data.inventory)
  assert.deepEqual(row.data.lights,original.data.lights)
  console.log('PASS: real placement saves reject mismatched quality without writes, clean old incompatible slots, move and clear items, preserve inventory/lights and allow S1 placement.')
} finally {await browser?.close();await server.close()}
