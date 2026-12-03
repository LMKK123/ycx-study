import assert from 'node:assert/strict'
import { readFile,writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { applyBatchModel, applyGrowthChangesModel } from './word-batch-test-model.mjs'
import { applyDailyWordAnswer } from '../src/lib/dailyWordPractice.js'
import { sharedSecurityHeaders } from './security-policy.mjs'
const {chromium}=createRequire(import.meta.url)(process.env.STUDY_PLAYWRIGHT_PATH||'playwright')
const manifest=JSON.parse(await readFile(process.env.STUDY_RELEASE_MANIFEST||'.tmp/word-sync-release/manifest.json','utf8'))
const html=await readFile(manifest.root+'/hosting/study/index.html','utf8')
const profile={revision:1,data:{days:{},inventory:{kept:1},slots:{},lights:{},draws:[],units:[],spelling:{},courseSessions:{}}}
if(process.env.STUDY_LARGE_PROFILE)profile.data.days['2020-01-01']={archive:'x'.repeat(9*1024*1024)}
const db={word_quiz_questions:[],word_quiz_sessions:[{id:'sync-release-session',learner_id:'sync-release-test',status:'open'}],word_review_logs:[],learner_word_states:[]}
let offline=false,loseResponse=false,commits=0,conflicts=0,maxBatch=0,patchBytes=0,fullReads=0,unchangedReads=0
const errors=[],requests=[]
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--no-proxy-server']})
const context=await browser.newContext({viewport:{width:390,height:844},timezoneId:'Asia/Shanghai'})
await context.addInitScript(()=>{
  localStorage.setItem('study-helper-session','sync-release-test')
  localStorage.setItem('study-growth-session:sync-release-test',JSON.stringify({token:'a'.repeat(64),expires_at:'2099-01-01'}))
  window.__cspViolations=[]
  document.addEventListener('securitypolicyviolation',e=>window.__cspViolations.push(e.effectiveDirective+':'+e.blockedURI))
})
await context.route('**/*',async route=>{
  const request=route.request(),url=new URL(request.url()),name=url.pathname.split('/').at(-1)
  requests.push({url:url.href,method:request.method()})
  if(url.origin==='https://ycx.lununl.cn'&&request.isNavigationRequest())return route.fulfill({contentType:'text/html',headers:sharedSecurityHeaders,body:html})
  if(url.href.startsWith(manifest.baseUrl)){
    const file=manifest.files.find(f=>f.key===url.pathname.slice(('/'+manifest.prefix+'/').length))
    assert(file,url.href)
    return route.fulfill({contentType:file.contentType,body:await readFile(manifest.release+'/'+file.key)})
  }
  if(url.pathname.startsWith('/v1/rdb/rest/')){
    if(offline)return route.fulfill({status:503,json:{message:'offline'}})
    if(name==='get_study_growth'||name==='get_study_growth_since'){
      if(name.endsWith('_since')&&request.postDataJSON().p_revision===profile.revision){unchangedReads++;return route.fulfill({json:{revision:profile.revision,unchanged:true}})}
      fullReads++;return route.fulfill({json:profile})
    }
    if(name==='save_study_growth_secure'||name==='save_study_growth_changes'){
      const body=request.postDataJSON();if(body.p_revision!==profile.revision)return route.fulfill({json:false})
      profile.revision++;profile.data=body.p_changes?applyGrowthChangesModel(profile.data,body.p_changes):body.p_data;return route.fulfill({json:true})
    }
    if(name==='commit_word_answer_batch'){
      const body=request.postDataJSON();assert(!body.p_data);assert(body.p_answers.length<=32)
      if(conflicts){conflicts--;profile.revision++;profile.data.inventory.otherDevice=1;return route.fulfill({json:false})}
      commits++;maxBatch=Math.max(maxBatch,body.p_answers.length);patchBytes+=Buffer.byteLength(JSON.stringify(body.p_changes))
      const ok=applyBatchModel(profile,db,body)
      if(loseResponse&&ok){loseResponse=false;return route.fulfill({status:503,json:{message:'lost response'}})}
      return route.fulfill({json:ok})
    }
    return route.fulfill({json:request.headers().accept?.includes('vnd.pgrst.object')?null:[]})
  }
  return route.abort()
})
const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message))
page.on('console',m=>{if(m.type()==='error'&&!m.text().includes('status of 503'))errors.push(m.text())})
try{
  await page.goto('https://ycx.lununl.cn/');await page.locator('.daily-home').waitFor()
  // Let homepage reads finish before exercising the exact production modules.
  const moduleUrl=manifest.baseUrl+'assets/wordAnswerOutbox-DY-6BiLI.js'
  await page.evaluate(async url=>{await (await import(url)).l()},moduleUrl)
  offline=true
  const commands=await page.evaluate(async url=>{
    const m=await import(url),state=await m.m(),date='2026-10-25',questions=[]
    for(let round=0;round<4;round++)for(let word=0;word<11;word++)questions.push({
      id:round?`recognition-retry-sync-release-w${word}-${round}`:`sync-release-q${word}`,
      sessionId:'sync-release-session',wordId:'w'+word,word:{id:'w'+word,spelling:'word'+word,chinese:'正确'},
      position:questions.length,options:['正确','错误','其他','未知'],correctIndex:0,selectedIndex:null,isGroupRetry:round>0})
    m.G({id:'sync-release-session',date,questions})
    return questions.map((question,n)=>{
      const command={practiceVersion:m.H,user:'sync-release-test',date,mode:'learn',question,previousQuestions:[],selectedIndex:0,
        answeredAt:new Date(Date.parse('2026-10-25T01:00:00Z')+n*1000).toISOString()}
      const result=m.C(state,command);Object.assign(state,result.state);return command
    })
  },moduleUrl)
  for(const c of commands.filter(c=>!c.question.isGroupRetry))db.word_quiz_questions.push({id:c.question.id,session_id:c.question.sessionId,word_id:c.question.wordId,position:c.question.position})
  await page.evaluate(async url=>{await (await import(url)).l()},moduleUrl)
  const expected={days:{},inventory:{kept:1},slots:{},lights:{},draws:[],units:[],spelling:{},courseSessions:{}}
  for(const command of commands)applyDailyWordAnswer(expected,command)
  offline=false;loseResponse=true
  await page.evaluate(async url=>{await (await import(url)).l()},moduleUrl)
  conflicts=1
  await page.evaluate(async url=>{await (await import(url)).l()},moduleUrl)
  assert.equal(db.word_review_logs.length,44);assert.equal(db.learner_word_states.length,11)
  assert.equal(new Set(db.word_review_logs.map(l=>l.question_id)).size,44)
  assert.equal(db.word_quiz_sessions[0].status,'completed');assert.equal(profile.data.inventory.otherDevice,1)
  assert.equal(maxBatch,32);assert.equal(commits,3)
  assert.deepEqual(profile.data.wordMemory,expected.wordMemory,'Published memory algorithm must be identical to source')
  assert.deepEqual(profile.data.days['2026-10-25'].wordProgress,expected.days['2026-10-25'].wordProgress,'Published BKT rules must be unchanged')
  assert.equal(await page.evaluate(async url=>(await import(url)).w().pending,moduleUrl),0)
  assert.deepEqual(errors,[]);assert.deepEqual(await page.evaluate(()=>window.__cspViolations),[])
  assert(requests.filter(r=>r.url.includes('/assets/')).every(r=>r.url.startsWith(manifest.baseUrl)))
  const report={result:'PASS',committedAnswers:44,successfulCommits:commits,maxBatch,patchBytes,fullReads,unchangedReads,profileBytes:JSON.stringify(profile.data).length,errors,cspViolations:[],algorithmUnchanged:true}
  await writeFile(manifest.root+'/browser-validation.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report))
}catch(error){console.log(JSON.stringify({errors,body:await page.locator('body').innerText(),requests:requests.slice(-12),csp:await page.evaluate(()=>window.__cspViolations)}));throw error}
finally{await context.close();await browser.close()}
