import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { writeFile, mkdir } from 'node:fs/promises'
import { applyGrowthChangesModel } from './word-batch-test-model.mjs'
const {chromium}=createRequire(import.meta.url)(process.env.STUDY_PLAYWRIGHT_PATH||'playwright')
const base=process.env.STUDY_PREVIEW_URL||'http://127.0.0.1:5188'
const manifest=process.env.STUDY_RELEASE_MANIFEST?JSON.parse(await (await import('node:fs/promises')).readFile(process.env.STUDY_RELEASE_MANIFEST,'utf8')):null
const moduleUrl=manifest?manifest.baseUrl+'assets/App-CXPLxubl.js':base+'/src/store/growth.js'
const storageUrl=manifest?moduleUrl:base+'/src/lib/growthStorage.js'
const names=manifest?{get:'g',update:'e',readStorage:'__largeReadRecord'}:{get:'getGrowth',update:'updateGrowth',readStorage:'readGrowthRecord'}
const profile={revision:1,data:{days:{'2020-01-01':{archive:'x'.repeat(9*1024*1024)}},inventory:{keep:1},slots:{},lights:{},draws:[],units:[],spelling:{},courseSessions:{}}}
let fullReads=0,unchangedReads=0,writes=0,conflict=false,maxWriteBytes=0
const browser=await chromium.launch({channel:'msedge',headless:true})
const context=await browser.newContext()
await context.addInitScript(()=>{
  localStorage.setItem('study-helper-session','large-profile')
  localStorage.setItem('study-growth-session:large-profile',JSON.stringify({token:'test-only',expires_at:'2099-01-01'}))
})
await context.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url()),name=url.pathname.split('/').at(-1)
  if(url.href.startsWith(base)&&req.isNavigationRequest())return route.fulfill({contentType:'text/html',body:'<!doctype html><title>Large profile synchronization</title>'})
  if(manifest&&url.href.startsWith(manifest.baseUrl)){
    const key=url.pathname.slice(('/'+manifest.prefix+'/').length),file=manifest.files.find(f=>f.key===key)
    assert(file,key)
    return route.fulfill({contentType:file.contentType,body:await(await import('node:fs/promises')).readFile(manifest.release+'/'+key)})
  }
  if(url.pathname.startsWith('/v1/rdb/rest/')){
    const body=req.postDataJSON()
    if(name==='get_study_growth_since'){
      if(body.p_revision===profile.revision){unchangedReads++;return route.fulfill({json:{revision:profile.revision,unchanged:true}})}
      fullReads++;return route.fulfill({json:profile})
    }
    if(name==='save_study_growth_changes'){
      assert(!body.p_data,'A small change must never send the full profile')
      maxWriteBytes=Math.max(maxWriteBytes,req.postData().length)
      if(conflict){conflict=false;profile.revision++;profile.data.inventory.otherDevice=1;return route.fulfill({json:false})}
      if(body.p_revision!==profile.revision)return route.fulfill({json:false})
      writes++;profile.data=applyGrowthChangesModel(profile.data,body.p_changes);profile.revision++
      return route.fulfill({json:true})
    }
    if(['get_study_growth','save_study_growth_secure'].includes(name))throw new Error('Legacy full-profile request: '+name)
    return route.fulfill({json:[]})
  }
  if(url.href.startsWith(base))return route.continue()
  return route.abort()
})
const page=await context.newPage(),errors=[]
page.on('pageerror',e=>errors.push(e.message))
try{
  await page.goto(base+'/large-profile-test')
  await page.evaluate(async({url,names})=>{if(url.includes('/src/'))await(await import('/src/lib/browserStorage.js')).browserStorage.ready();await(await import(url))[names.get]()},{url:moduleUrl,names})
  assert.equal(fullReads,1)
  if(manifest)assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('study-growth-v1:large-profile')).storage),'indexeddb')
  else assert.equal(await page.evaluate(()=>JSON.parse(globalThis.__studyIndexedStorageV1.getItem('study-growth-v1:large-profile')).data.days['2020-01-01'].archive.length),9*1024*1024)
  const durations=await page.evaluate(async({url,names})=>{
    const m=await import(url),durations=[]
    for(let i=0;i<10;i++){const start=performance.now();await m[names.update](s=>{s.inventory.answer=i+1});durations.push(Math.round(performance.now()-start))}
    for(let i=0;i<5;i++)await m[names.get]()
    for(let i=0;i<5;i++)await m[names.update](s=>{s.inventory.answer=10})
    return durations
  },{url:moduleUrl,names})
  assert.equal(fullReads,1,'Stable large profiles must not download again')
  assert.equal(writes,10,'No-op callbacks must not write')
  assert.equal(unchangedReads,10)
  assert(maxWriteBytes<1024,'Each small update stays below 1 KB despite 9 MB history')
  // A different device wins a revision: retry on its full state exactly once.
  conflict=true
  await page.evaluate(async({url,names})=>{await(await import(url))[names.update](s=>{s.inventory.afterConflict=1})},{url:moduleUrl,names})
  assert.equal(fullReads,2);assert.equal(profile.data.inventory.otherDevice,1);assert.equal(profile.data.inventory.afterConflict,1)
  await page.reload()
  await page.evaluate(async({url,names})=>{if(url.includes('/src/'))await(await import('/src/lib/browserStorage.js')).browserStorage.ready();await(await import(url))[names.get]()},{url:moduleUrl,names})
  assert.equal(fullReads,2,'Reloaded IndexedDB profile should validate its revision instead of downloading history')
  assert.deepEqual(errors,[])
  const report={result:'PASS',profileBytes:JSON.stringify(profile.data).length,fullReads,unchangedReads,writes,maxWriteBytes,durationsMs:durations,conflictPreserved:true,indexedDbReload:true}
  await mkdir('.tmp/large-profile-sync',{recursive:true});await writeFile('.tmp/large-profile-sync/'+(manifest?'production':'source')+'-validation.json',JSON.stringify(report,null,2))
  console.log(JSON.stringify(report))
}finally{await context.close();await browser.close()}
