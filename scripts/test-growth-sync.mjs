import { createRequire } from 'node:module'
import assert from 'node:assert/strict'
import { toStudyKey } from '../src/utils/date.js'
import { createServer } from 'vite'
import { applyGrowthChangesModel } from './word-batch-test-model.mjs'
const require=createRequire(import.meta.url)
const {chromium}=require(process.env.STUDY_PLAYWRIGHT_PATH || 'playwright')
const server=process.env.STUDY_PREVIEW_URL ? null : await createServer({server:{host:'127.0.0.1',port:5175,strictPort:true}})
if(server)await server.listen()
const base=process.env.STUDY_PREVIEW_URL || 'http://127.0.0.1:5175'
const date=toStudyKey()
const browser=await chromium.launch({channel:'msedge',headless:true})
const blank=()=>({days:{},inventory:{},slots:{},lights:{},draws:[],units:[],spelling:{},courseSessions:{}})
const initial=blank();initial.days[date]={rewards:{words:{earnedAt:'test'},exercises:{earnedAt:'test'},all:{earnedAt:'test'}}}
const profiles=new Map([['alpha',{revision:1,data:initial}]])
let conflicts=0,failWrites=false,failReads=false,missingSchema=false,loseResponse=false
const origin='https://study-sync.test'
const contexts=[]
async function device(user, legacy=null, admin=null, localPreview=false) {
  const context=await browser.newContext({timezoneId:'Asia/Shanghai'});contexts.push(context)
  await context.addInitScript(({user,legacy,admin})=>{
    localStorage.setItem('study-helper-session',user)
    localStorage.setItem('study-growth-session:'+(admin||user),JSON.stringify({token:'test-token-'+(admin||user),expires_at:'2099-01-01'}))
    if(admin)localStorage.setItem('study-helper-admin-session',admin)
    if(legacy&&!localStorage.getItem('study-growth-v1:'+user))localStorage.setItem('study-growth-v1:'+user,JSON.stringify({revision:7,data:legacy}))
  },{user,legacy,admin})
  await context.route(`${base}/`,route=>route.fulfill({contentType:'text/html',body:'<!doctype html><title>Isolated sync test</title>'}))
  await context.route('https://**/*',async route=>{
    const req=route.request(),url=new URL(req.url())
    if(url.origin===origin){
      if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><title>Isolated migration test</title>'})
      return route.fulfill({response:await route.fetch({url:base+url.pathname+url.search})})
    }
    const body=req.postDataJSON()
    if(body?.p_token!=='test-token-'+body?.p_user&&body?.p_token!=='test-token-teacher')return route.fulfill({status:401,json:{code:'28000',message:'Please sign in again'}})
    if(/\/rpc\/get_study_growth(?:_since)?$/.test(url.pathname)){
      if(missingSchema)return route.fulfill({status:404,json:{code:'PGRST202',message:'Missing schema'}})
      if(failReads)return route.fulfill({status:503,json:{message:'test unavailable'}})
      const row=profiles.get(body.p_user)
      return route.fulfill({json:row||null})
    }
    if(/\/rpc\/save_study_growth_(?:secure|changes)$/.test(url.pathname)){
      if(missingSchema)return route.fulfill({status:404,json:{code:'PGRST202',message:'Missing schema'}})
      if(failWrites)return route.fulfill({status:503,json:{message:'test save unavailable'}})
      await new Promise(resolve=>setTimeout(resolve,35))
      const current=profiles.get(body.p_user)
      if((current?.revision||0)!==body.p_revision){conflicts++;return route.fulfill({json:false})}
      profiles.set(body.p_user,{revision:body.p_revision+1,data:body.p_changes?applyGrowthChangesModel(current?.data||{},body.p_changes):body.p_data})
      if(loseResponse){loseResponse=false;return route.fulfill({status:503,json:{message:'Response lost after commit'}})}
      return route.fulfill({json:true})
    }
    return route.abort()
  })
  const page=await context.newPage();await page.goto(localPreview?base:origin)
  await page.evaluate(async()=>await(await import('/src/lib/browserStorage.js')).browserStorage.ready())
  return page
}
try {
  const a=await device('alpha'),b=await device('alpha')
  await Promise.all([a,b].map(page=>page.evaluate(async()=>{const m=await import('/src/store/growth.js');return m.drawReward()})))
  let stored=profiles.get('alpha').data
  assert.equal(stored.draws.length,2)
  assert.equal(Object.values(stored.inventory).reduce((a,b)=>a+b,0),2)
  assert(conflicts>0,'Concurrent device writes should have exercised CAS retries')
  // One remaining ticket, two simultaneous attempts: exactly one succeeds.
  const races=await Promise.all([a,b].map(page=>page.evaluate(async()=>{try{await(await import('/src/store/growth.js')).drawReward();return true}catch{return false}})))
  assert.equal(races.filter(Boolean).length,1)
  assert.equal(profiles.get('alpha').data.draws.length,3)
  // No failure may quietly overwrite the cloud with a stale local snapshot.
  failWrites=true
  assert.equal(await a.evaluate(async()=>{try{await(await import('/src/store/growth.js')).updateGrowth(s=>s.units.push({id:'bad'}));return true}catch{return false}}),false)
  assert.equal(profiles.get('alpha').data.units.length,0)
  // An idle device has an old, unstudied cache while the other device answers.
  failWrites=false
  await b.evaluate(async()=>await globalThis.__studyIndexedStorageV1.setItem('study-growth-v1:alpha',JSON.stringify({revision:1,synced:true,data:{days:{}}})))
  await a.evaluate(async date=>{
    const {updateGrowth}=await import('/src/store/growth.js')
    const {applyDailyWordAnswer}=await import('/src/lib/dailyWordPractice.js')
    const {WORD_KNOWLEDGE_VERSION}=await import('/src/lib/wordKnowledge.js')
    const question={id:'device-answer',sessionId:'device-group',wordId:'studied',position:0,options:['right','wrong'],correctIndex:0}
    await updateGrowth(state=>applyDailyWordAnswer(state,{practiceVersion:WORD_KNOWLEDGE_VERSION,user:'alpha',date,mode:'learn',
      question,previousQuestions:[],selectedIndex:0,answeredAt:new Date().toISOString()}))
  },date)
  const afterAnswer=structuredClone(profiles.get('alpha'))
  await b.evaluate(async()=>await(await import('/src/store/growth.js')).getGrowth())
  assert.deepEqual(profiles.get('alpha'),afterAnswer,'Opening the idle device must only read the latest cloud learning')
  assert.equal(afterAnswer.data.days[date].wordProgress.studied.attempts,1)
  failWrites=false;failReads=true
  assert.equal(await a.evaluate(async()=>{const m=await import('/src/store/growth.js');try{await m.getGrowth();return 'unexpected'}catch{return m.getStorageMode()}}),'cloud')
  failReads=false
  const other=await device('beta')
  const isolated=await other.evaluate(async()=>await(await import('/src/store/growth.js')).getGrowth())
  assert.deepEqual(isolated.inventory,{})
  const noPast=await other.evaluate(async()=>{const m=await import('/src/store/growth.js');await m.syncDailyRewards('2020-01-01',{words:{complete:true,required:true},exercises:{complete:true,required:true},tasks:[{completed:true}]});return(await m.getGrowth()).days})
  assert.deepEqual(noPast,{})
  // A missing/unreadable module blocks the all-tasks bonus but not a valid word bonus.
  await other.evaluate(async date=>{const m=await import('/src/store/growth.js');await m.syncDailyRewards(date,{words:{complete:true,required:true},exercises:{error:'offline'},tasks:[{completed:true}]})},date)
  assert.deepEqual(Object.keys(profiles.get('beta').data.days[date].rewards),['words'])
  const legacy=blank()
  legacy.draws=[{id:'local-draw',itemId:'test-item',date:'2026-09-01',source:'words',at:'2026-09-01T10:00:00Z'}]
  legacy.inventory={'test-item':1};legacy.slots={0:'test-item'}
  legacy.days={'2026-09-01':{rewards:{words:{earnedAt:'test',used:'local-draw'}}}}
  const learner=await device('legacy',legacy)
  const get=page=>page.evaluate(async()=>{await(await import('/src/lib/browserStorage.js')).browserStorage.ready();return(await import('/src/store/growth.js')).getGrowth()})
  await get(learner)
  assert.equal(profiles.get('legacy').data.inventory['test-item'],1,'Opening alone must upload old data')
  assert.equal(profiles.get('legacy').data.slots[0],'test-item')
  const revision=profiles.get('legacy').revision
  await learner.reload();await get(learner)
  assert.equal(profiles.get('legacy').revision,revision,'Reloading must not import again')
  assert.equal(await learner.evaluate(()=>globalThis.__studyIndexedStorageV1.keys('study-growth-v1:backup:').length),1)
  const interrupted=await device('interrupted',legacy)
  loseResponse=true
  await assert.rejects(()=>get(interrupted))
  assert.equal(await interrupted.evaluate(()=>JSON.parse(globalThis.__studyIndexedStorageV1.getItem('study-growth-v1:interrupted')).synced),undefined)
  await get(interrupted)
  assert.equal(profiles.get('interrupted').revision,1,'Lost response retries must use the cloud receipt')
  const failedImport=await device('failed-import',legacy)
  failWrites=true
  await assert.rejects(()=>get(failedImport))
  assert(!profiles.has('failed-import'))
  assert.equal(await failedImport.evaluate(()=>JSON.parse(globalThis.__studyIndexedStorageV1.getItem('study-growth-v1:failed-import')).revision),7)
  failWrites=false;await get(failedImport)
  assert.equal(profiles.get('failed-import').data.draws.length,1)
  const sameA=await device('simultaneous-import',legacy),sameB=await device('simultaneous-import',legacy)
  await Promise.all([get(sameA),get(sameB)])
  assert.equal(profiles.get('simultaneous-import').revision,1,'Two browsers importing the same snapshot must import once')
  // A cloud row (including a blank row made on another device) must not hide legacy records.
  const existing=structuredClone(legacy)
  existing.draws.push({id:'cloud-draw',itemId:'test-item',date:'2026-09-02',source:'words',at:'2026-09-02T10:00:00Z'})
  existing.inventory['test-item']=2
  profiles.set('merge',{revision:4,data:existing})
  await get(await device('merge',legacy))
  assert.equal(profiles.get('merge').data.inventory['test-item'],2,'Shared draws must not double count')
  const additional=structuredClone(legacy)
  additional.draws[0]={...additional.draws[0],id:'unique-local-draw',date:'2026-09-03'}
  await get(await device('merge',additional))
  assert.equal(profiles.get('merge').data.inventory['test-item'],3,'Distinct local and cloud histories must both survive')
  const different=structuredClone(legacy)
  different.draws[0].id='local-conflicting-draw';different.draws[0].itemId='other-item';different.inventory={'other-item':1}
  await get(await device('merge',different))
  assert.equal(profiles.get('merge').data.draws.length,3,'Same reward cannot yield two prizes')
  const emptyCloud=await device('empty-cloud',legacy)
  profiles.set('empty-cloud',{revision:3,data:blank()});await get(emptyCloud)
  assert.equal(profiles.get('empty-cloud').data.draws.length,1)
  const offline=await device('schema-later',legacy)
  missingSchema=true
  assert.equal((await get(offline)).draws.length,1)
  missingSchema=false
  await get(offline)
  assert.equal(profiles.get('schema-later').data.draws.length,1,'Same page must reconnect after schema appears')
  const teacher=await device('teacher-view',legacy,'teacher')
  await get(teacher)
  assert(!profiles.has('teacher-view'),'Admin viewing must not import this computer records')
  assert.equal(await teacher.evaluate(()=>JSON.parse(globalThis.__studyIndexedStorageV1.getItem('study-growth-v1:teacher-view')).revision),7)
  const preview=await device('local-preview',legacy,null,true)
  await get(preview)
  assert(!profiles.has('local-preview'),'Localhost preview must not import this computer records')
  assert.equal(await preview.evaluate(()=>JSON.parse(globalThis.__studyIndexedStorageV1.getItem('study-growth-v1:local-preview')).revision),7)
  // A filled Web Storage area cannot block IDB cache or local-only saves.
  const quota=await device('quota')
  profiles.set('quota',{revision:1,data:blank()})
  await get(quota)
  await quota.evaluate(()=>{
    try {for(let n=0;n<20;n++)localStorage.setItem('unrelated:'+n,'x'.repeat(1024*1024))}catch(e){if(e.name!=='QuotaExceededError')throw e}
    Storage.prototype.setItem=()=>{throw new Error('Unexpected legacy write')}
  })
  profiles.get('quota').data.units.push({id:'large',text:'x'.repeat(300*1024)})
  assert.equal((await get(quota)).units[0].id,'large')
  assert.equal(await quota.evaluate(()=>JSON.parse(globalThis.__studyIndexedStorageV1.getItem('study-growth-v1:quota')).data.units[0].id),'large')
  await quota.evaluate(async()=>await(await import('/src/store/growth.js')).updateGrowth(state=>state.inventory.latest=1))
  await quota.reload()
  assert.equal((await get(quota)).inventory.latest,1)
  missingSchema=true
  await quota.evaluate(async()=>await(await import('/src/store/growth.js')).updateGrowth(state=>state.inventory.offline=2))
  await quota.reload()
  assert.equal((await get(quota)).inventory.offline,2)
  missingSchema=false
  await get(quota)
  assert.equal(profiles.get('quota').data.inventory.offline,2)
  // Cloud receipts stay usable in memory if an optional cache write fails.
  const unavailable=await device('cache-unavailable')
  await get(unavailable)
  await unavailable.evaluate(()=>{
    const put=IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put=function(value,key){if(String(key).startsWith('study-growth-v1:'))throw new DOMException('Test full storage','QuotaExceededError');return put.call(this,value,key)}
  })
  await unavailable.evaluate(async()=>await(await import('/src/store/growth.js')).updateGrowth(state=>state.inventory.cloudOnly=3))
  assert.equal(profiles.get('cache-unavailable').data.inventory.cloudOnly,3)
  assert.equal(await unavailable.evaluate(async()=> (await import('/src/store/wordAnswerOutbox.js')).localWordGrowth().inventory.cloudOnly),3)
  missingSchema=true
  await assert.rejects(()=>unavailable.evaluate(async()=>await(await import('/src/store/growth.js')).updateGrowth(state=>state.inventory.mustNotSave=1)),/本机记录尚未保存/)
  assert.equal(profiles.get('cache-unavailable').data.inventory.mustNotSave,undefined)
  missingSchema=false
  const backupQuota=await device('backup-quota',legacy)
  loseResponse=true
  await assert.rejects(()=>get(backupQuota))
  assert.equal(await backupQuota.evaluate(()=>JSON.parse(globalThis.__studyIndexedStorageV1.getItem('study-growth-v1:backup-quota')).revision),7)
  await get(backupQuota)
  assert.equal(profiles.get('backup-quota').revision,1)
  const backedUp=await backupQuota.evaluate(()=>{const s=globalThis.__studyIndexedStorageV1;return JSON.parse(s.getItem(s.keys('study-growth-v1:backup:backup-quota:')[0]))})
  assert.equal(backedUp.data.inventory['test-item'],1)
  await learner.evaluate(async()=>await globalThis.__studyIndexedStorageV1.setItem('study-helper-session','another-account'))
  await assert.rejects(()=>get(learner))
  console.log('PASS: cloud CAS, cross-device conservation, legacy merge/deduplication, lost-response recovery, schema retry, admin/preview exclusions and account isolation.')
  console.log('PASS: full Web Storage, IDB reload/local-only durability, optional cache failures, rejected unsaved writes and durable migration backups.')
} finally {await browser.close();await server?.close()}
