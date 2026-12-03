import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { toStudyKey } from '../src/utils/date.js'
import { wordExamples } from '../src/data/wordExamples.js'

const require = createRequire(import.meta.url)
const { chromium } = require(process.env.STUDY_PLAYWRIGHT_PATH || 'playwright')
const { PGlite } = require(process.env.STUDY_PGLITE_PATH || join(tmpdir(), 'study-word-loading-db/node_modules/@electric-sql/pglite'))
const base = process.env.STUDY_PREVIEW_URL || 'http://127.0.0.1:5189'
const date = toStudyKey(), user = 'loading-test', db = new PGlite()
const setup = await readFile(new URL('../supabase_setup.sql', import.meta.url), 'utf8')
await db.exec(`create role anon; create role authenticated;
  create table app_users(username text primary key);
  create table study_growth(user_id text primary key,revision int not null,data jsonb not null,updated_at timestamptz default now());
  create function require_growth_session(p_user text,p_token text) returns void language plpgsql as $$
    begin if p_token is distinct from 'test-' || p_user then raise exception 'Invalid token' using errcode='28000'; end if; end; $$;`)
for (const name of ['word_books','words','learner_word_states','word_quiz_sessions','word_quiz_questions','word_review_logs']) {
  await db.exec(setup.match(new RegExp(`create table if not exists public\\.${name} \\([\\s\\S]*?\\n\\);`))[0])
}
await db.exec(await readFile(new URL('../supabase_word_loading.sql', import.meta.url), 'utf8'))
await db.query('insert into word_books(id,user_id,name) values ($1,$2,$3)', ['book',user,'词库'])
const words = Object.entries(wordExamples).slice(0,30).map(([spelling, e], n) => ({ id:`w${n}`, spelling, chinese:e.definitions.join('；'),
  user_id:user, book_id:'book', normalized_spelling:spelling.toLowerCase(), source_order:n }))
for (const w of words) await db.query('insert into words(id,user_id,book_id,spelling,normalized_spelling,chinese,source_order) values($1,$2,$3,$4,$5,$6,$7)',
  [w.id,w.user_id,w.book_id,w.spelling,w.normalized_spelling,w.chinese,w.source_order])
await db.query(`insert into words(id,user_id,book_id,spelling,normalized_spelling,chinese,source_order)
  select 'unused-'||n,$1,'book','unused'||n,'unused'||n,'其他'||n,n from generate_series(30,2999) n`,[user])
const browser = await chromium.launch({ channel:'msedge',headless:true })
const context = await browser.newContext({ viewport:{width:390,height:844},timezoneId:'Asia/Shanghai' })
await context.addInitScript(({user}) => {
  localStorage.setItem('study-helper-session',user)
  localStorage.setItem(`study-growth-session:${user}`,JSON.stringify({token:`test-${user}`,expires_at:'2099-01-01'}))
},{user})
await context.route(`${base}/word-loading-test`, route => route.fulfill({contentType:'text/html',body:`<div id="root"></div>
  <script type="module">import RefreshRuntime from '/@react-refresh';RefreshRuntime.injectIntoGlobalHook(window);window.$RefreshReg$=()=>{};window.$RefreshSig$=()=>type=>type;window.__vite_plugin_react_preamble_installed__=true;</script>
  <script type="module" src="/@vite/client"></script><script type="module">
  import React from '/node_modules/.vite/deps/react.js';import ReactDOM from '/node_modules/.vite/deps/react-dom_client.js';
  import LearningWords from '/src/components/LearningWords.jsx';import '/src/learning-layout.css';import '/src/studio.css';
  ReactDOM.createRoot(document.getElementById('root')).render(React.createElement(LearningWords,{dateKey:'${date}',onClose:()=>{}}));</script>`}))
let releaseStats
const statsGate = new Promise(resolve => {releaseStats=resolve})
let offline=false,delayRead=false,groupCalls=0,candidateCalls=0,statsRequests=0,returnedWords=0,legacyGroupReads=0
await context.route('https://**/*', async route => {
  const req=route.request(),url=new URL(req.url()),table=url.pathname.split('/').at(-1)
  if(!url.pathname.startsWith('/v1/rdb/rest/'))return route.abort()
  if(offline)return route.fulfill({status:503,json:{message:'Offline'}})
  const body = req.method()==='POST'? req.postDataJSON():null
  try {
    if(table==='get_study_growth') {
      if(delayRead)await new Promise(resolve=>setTimeout(resolve,400))
      const rows=(await db.query('select revision,data from study_growth where user_id=$1',[body.p_user])).rows
      return route.fulfill({json:rows[0]||null})
    }
    if(table==='save_study_growth_secure') {
      const sql=body.p_revision===0?'insert into study_growth(user_id,revision,data) values($1,1,$2) on conflict do nothing returning revision'
        :'update study_growth set data=$2,revision=revision+1 where user_id=$1 and revision=$3 returning revision'
      const rows=(await db.query(sql,body.p_revision===0?[body.p_user,body.p_data]:[body.p_user,body.p_data,body.p_revision])).rows
      return route.fulfill({json:!!rows.length})
    }
    if(table==='get_daily_word_candidates') {
      candidateCalls++
      const data=(await db.query('select public.get_daily_word_candidates($1,$2,$3,$4) value',[body.p_user,body.p_token,body.p_date,body.p_ids])).rows[0].value
      returnedWords=data.words.length
      return route.fulfill({json:data})
    }
    if(table==='start_daily_word_group') {
      groupCalls++
      const data=(await db.query('select public.start_daily_word_group($1,$2,$3,$4,$5,$6) value',
        [body.p_user,body.p_token,body.p_date,body.p_group,body.p_ids,body.p_questions])).rows[0].value
      return route.fulfill({json:data})
    }
    if(req.method()==='GET' && (table==='words'||url.searchParams.get('select')?.includes('halflife_days')||table==='word_review_logs')) {
      statsRequests++; await statsGate
      return route.fulfill({json:[]})
    }
    if(table==='word_quiz_sessions'||table==='word_quiz_questions')legacyGroupReads++
    return route.fulfill({json:[]})
  } catch(error) { return route.fulfill({status:400,json:{code:error.code,message:error.message}}) }
})
const page=await context.newPage(),errors=[]
page.on('pageerror',e=>errors.push(e.message))
try {
  await page.goto(`${base}/word-loading-test`,{waitUntil:'domcontentloaded'})
  await page.locator('.word-plan-start').click()
  await page.locator('.meaning-options').waitFor()
  assert(returnedWords<=70,'3000-word library must return only a small candidate slice')
  assert.equal(candidateCalls,1,'Cold homepage and group start reuse a single candidate request')
  await page.waitForFunction(({user,date})=>Object.keys(localStorage).filter(k=>k.startsWith(`study-word-group-v2:${user}:${date}:`)).length===2,{user,date})
  assert.equal(groupCalls,2,'One atomic request creates each group, including next-group prefetch')
  assert.equal(legacyGroupReads,0,'Optimized start performs no legacy question/session round trips')
  assert(statsRequests>0,'Statistics still load automatically while learning is available')
  const before=await page.locator('.recognition-word h1').innerText()
  offline=true
  const command=await page.evaluate(({user,date})=>{
    const plan=JSON.parse(localStorage.getItem(`study-growth-v1:${user}`)).data.days[date].wordPlan
    const group=JSON.parse(localStorage.getItem(`study-word-group-v2:${user}:${date}:${plan.groups[0]}`))
    return group.questions[0]
  },{user,date})
  await page.locator('.meaning-options button').nth(command.correctIndex).click()
  await page.locator('.answer-feedback').waitFor()
  const started=Date.now()
  await page.reload({waitUntil:'domcontentloaded'})
  await page.locator('.word-plan-start').click()
  await page.locator('.meaning-options').waitFor()
  const cachedMs=Date.now()-started
  assert(cachedMs<1800,`Cached page must resume while all cloud requests fail: ${cachedMs}ms`)
  assert.notEqual(await page.locator('.recognition-word h1').innerText(),before,'Unsynced answer survives reload')
  const next=await page.evaluate(async date=>{
    const daily=await import('/src/store/dailyLearning.js')
    const begin=performance.now(),session=await daily.startWordGroup(date,1)
    return {ms:performance.now()-begin,count:session.questions.length}
  },date)
  assert(next.ms<300,'Prefetched group opens without cloud I/O')
  assert.equal(next.count,8)
  const localBefore=await page.evaluate(async()=>{
    const {localWordGrowth}=await import('/src/store/wordAnswerOutbox.js')
    return localWordGrowth().days[Object.keys(localWordGrowth().days)[0]].wordProgress.w0
  })
  // Reconcile progress from another device while retaining an unsynced local answer.
  const row=(await db.query('select revision,data from study_growth where user_id=$1',[user])).rows[0]
  row.data.days[date].wordProgress={w1:{score:100,passed:true,attempts:2,errors:0,secondSeen:true}}
  await db.query('update study_growth set data=$2,revision=revision+1 where user_id=$1',[user,row.data])
  offline=false;releaseStats()
  const reconciled=await page.evaluate(async ({date,user})=>{
    const {getDailyWords}=await import('/src/store/dailyLearning.js')
    const daily=await getDailyWords(date,{fresh:true})
    const {localWordGrowth}=await import('/src/store/wordAnswerOutbox.js')
    return {answered:daily.answered,progress:localWordGrowth().days[date].wordProgress.w0}
  },{date,user})
  assert(reconciled.answered.includes('w1'))
  assert.deepEqual(reconciled.progress,localBefore,'Cloud reconciliation overlays the unsynced local answer')
  delayRead=true
  const switched=await page.evaluate(async date=>{
    const store=await import('/src/store/dailyLearning.js')
    const pending=store.getDailyWords(date,{fresh:true}).then(()=>false,()=>true)
    await new Promise(resolve=>setTimeout(resolve,30))
    localStorage.setItem('study-helper-session','other-user')
    return {rejected:await pending,leaked:localStorage.getItem(`study-word-day-v2:other-user:${date}`)}
  },date)
  assert.equal(switched.rejected,true,'A response arriving after an account switch must be discarded')
  assert.equal(switched.leaked,null,'Background reads never write another account’s cache')
  assert.deepEqual(errors,[])
  console.log(`Browser + real SQL passed: bounded cold load; atomic group creation; next-group prefetch; automatic background statistics; offline cached resume ${cachedMs}ms; cached next group ${Math.round(next.ms)}ms; remote/local progress merge; account-switch isolation.`)
} catch (error) {
  console.log({ errors, candidateCalls, groupCalls, returnedWords })
  console.log(await page.locator('body').innerText())
  throw error
} finally { releaseStats();await browser.close();await db.close() }
