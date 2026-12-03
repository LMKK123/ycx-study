import { createRequire } from 'node:module'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { toStudyKey } from '../src/utils/date.js'
const require=createRequire(import.meta.url)
const {chromium}=require(process.env.STUDY_PLAYWRIGHT_PATH || 'playwright')
const base=process.env.STUDY_PREVIEW_URL || 'http://127.0.0.1:5180'
const date=toStudyKey()
fs.mkdirSync(new URL('../docs/preview/',import.meta.url),{recursive:true})
const shots=fileURLToPath(new URL('../docs/preview/',import.meta.url))
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']})
const context=await browser.newContext({viewport:{width:1440,height:1100},deviceScaleFactor:1,timezoneId:'Asia/Shanghai'})
const errors=[]
const db={
  tasks:[['语文 · 阅读与摘抄','阅读《草房子》20 分钟，摘抄喜欢的句子。',true],['数学 · 课后巩固','完成练习册第 16—17 页，认真订正。',false],['英语 · 课文朗读','跟读 Unit 1 课文两遍，注意语音语调。',false]].map(([title,note,completed],i)=>({id:`task${i}`,user_id:'preview',date,title,note,completed,created_at:new Date().toISOString(),media:[]})),
  flowers:[],
  word_books:[{id:'book',user_id:'preview',name:'六年级认读词汇',daily_new_limit:20,active:true}],
  words:Array.from({length:80},(_,i)=>({id:`w${i}`,user_id:'preview',book_id:'book',spelling:['borrow','museum','science','library','travel','forest','planet','bridge','village','journey'][i%10]+(i<10?'':`-${i}`),chinese:`${['借用','博物馆','科学','图书馆','旅行','森林','行星','桥梁','村庄','旅程'][i%10]}${i<10?'':` · ${i}`}`,part_of_speech:'n.',phonetic:'',source_order:i,active:true})),
  learner_word_states:Array.from({length:40},(_,i)=>({word_id:`w${i}`,learner_id:'preview',status:'review',next_review_date:'2026-01-01',last_review_at:'2025-12-30T08:00:00Z',halflife_days:5,difficulty:5,review_count:2})),
  word_review_logs:[],word_quiz_sessions:[],word_quiz_questions:[],
  exercise_sets:[{id:'set',user_id:'preview',name:'Unit 1 · 读懂句子',active:true}],
  exercise_questions:Array.from({length:8},(_,i)=>({id:`e${i}`,user_id:'preview',set_id:'set',question_type:'choice',stem:['Can I borrow your pen? 这句话是什么意思？','Where is the science museum? 这句话在询问什么？'][i%2],options:['我可以借你的钢笔吗？','我能买一本书吗？','我的钢笔在哪里？'],correct_option:0,explanation:'borrow 表示借用。注意与 buy（购买）的区别。',source_order:i,active:true})),
  exercise_study_cards:[],exercise_attempts:[]
}
const initial={days:{},inventory:{},slots:{},lights:{},draws:[],units:[{id:'unit',name:'六年级上册 · Unit 1',active:true,words:[{id:'c1',spelling:'museum',chinese:'博物馆'},{id:'c2',spelling:'science',chinese:'科学'},{id:'c3',spelling:'post office',chinese:'邮局'}]}],spelling:{},courseSessions:{}}
await context.addInitScript(state=>{
  localStorage.setItem('study-helper-session','preview')
  localStorage.setItem('study-growth-session:preview',JSON.stringify({token:'test-only',expires_at:'2099-01-01'}))
  if(!localStorage.getItem('study-growth-v1:preview'))localStorage.setItem('study-growth-v1:preview',JSON.stringify({revision:1,data:state}))
},initial)
await context.route('https://**/*',async route=>{
  const req=route.request(),url=new URL(req.url())
  if(url.pathname.includes('/library/')) {
    const relative = url.pathname.slice(url.pathname.indexOf('/library/') + 9)
    const path = new URL('../public/raz-reader/library/' + relative, import.meta.url)
    const ext = relative.split('.').at(-1).toLowerCase()
    return route.fulfill({ contentType: {json:'application/json',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp',mp3:'audio/mpeg'}[ext] || 'application/octet-stream', headers:{'Access-Control-Allow-Origin':'*'}, body:fs.readFileSync(path) })
  }
  if(!url.pathname.startsWith('/v1/rdb/rest/'))return route.abort()
  const table=url.pathname.split('/').at(-1)
  if(table==='get_study_growth'||table==='get_study_growth_since')return route.fulfill({status:404,json:{code:'PGRST205',message:'Could not find the table study_growth'}})
  if(table==='verify_login'||table==='check_admin')return route.fulfill({json:true})
  if(!db[table])return route.fulfill({json:[]})
  const matches=row=>[...url.searchParams].every(([key,value])=>{
    if(['select','order','limit','offset','on_conflict'].includes(key))return true
    if(value.startsWith('eq.'))return String(row[key])===value.slice(3)
    if(value==='is.null')return row[key]==null
    if(value.startsWith('in.'))return value.slice(4,-1).split(',').includes(String(row[key]))
    return true
  })
  if(req.method()==='POST'){
    const body=req.postDataJSON(),rows=Array.isArray(body)?body:[body]
    for(const row of rows){const existing=table==='learner_word_states'?db[table].find(r=>r.word_id===row.word_id&&r.learner_id===row.learner_id):null;if(existing)Object.assign(existing,row);else db[table].push({...row,created_at:row.created_at||new Date().toISOString()})}
    return route.fulfill({status:201,json:rows})
  }
  if(req.method()==='PATCH'){db[table].filter(matches).forEach(row=>Object.assign(row,req.postDataJSON()));return route.fulfill({json:[]})}
  if(req.method()==='DELETE'){db[table]=db[table].filter(row=>!matches(row));return route.fulfill({json:[]})}
  let rows=db[table].filter(matches)
  if(table==='word_quiz_sessions')rows=rows.map(row=>({...row,word_quiz_questions:db.word_quiz_questions.filter(q=>q.session_id===row.id).map(q=>({...q,word:db.words.find(w=>w.id===q.word_id)}))}))
  const single=req.headers().accept?.includes('vnd.pgrst.object')
  return route.fulfill({json:single?rows[0]||null:rows})
})
const page=await context.newPage()
page.on('pageerror',e=>errors.push(e.message))
page.on('dialog',dialog=>dialog.dismiss())
const shot=async name=>page.screenshot({path:`${shots}/${name}.png`,fullPage:true})
await context.addInitScript(() => {
  const NativeAudio = window.Audio
  window.__testAudios = []
  window.Audio = function (...args) { const a = new NativeAudio(...args); window.__testAudios.push(a); return a }
})
const failedAssets = []
page.on('response', response => { if (response.url().startsWith(base) && response.status() >= 400) failedAssets.push(`${response.status()} ${response.url()}`) })
try {
  await page.goto(base)
  await page.locator('.study-entry--reader').waitFor()
  await page.locator('.study-entry--words .study-entry-count').waitFor()
  assert.equal(await page.locator('.study-entry').count(), 3)
  assert.equal(await page.locator('.study-entry--course').count(), 0)
  assert.equal(await page.locator('.automatic-task').count(), 3, 'Course tasks must still count toward daily goals')
  await shot('reader-01-home-desktop')

  await page.locator('.study-entry--words').click()
  await page.getByRole('heading', {name:'课内默写', exact:true}).waitFor()
  const dictation = page.locator('.course-entry')
  assert.ok((await dictation.boundingBox()).y < 1000, 'Dictation entry should be visible near the word plan')
  await shot('reader-02-words-dictation-entry')
  await page.getByRole('button', {name:'进入课内默写 →', exact:true}).click()
  await page.getByRole('button', {name:'开始 / 继续默写 →'}).click()
  await page.getByRole('button', {name:'准备好了，开始默写'}).click()
  await page.locator('#course-answer').fill('musuem')
  await page.getByRole('button', {name:'确认答案', exact:true}).click()
  await page.getByLabel('订正拼写').fill('museum')
  await page.getByRole('button', {name:'继续 →', exact:true}).click()
  for (const word of ['science','post office']) {
    await page.locator('#course-answer').fill(word)
    await page.getByRole('button', {name:'确认答案', exact:true}).click()
    await page.getByRole('button', {name:'继续 →', exact:true}).click()
  }
  await page.getByRole('button', {name:'完成，回到单词中心'}).click()
  await page.getByRole('button', {name:'‹ 今日任务'}).click()
  await page.locator('.automatic-task.done').filter({hasText:'课内默写'}).waitFor()
  await page.locator('.study-entry--reader').click()
  const frame = await page.locator('iframe[title="RAZ 绘本点读"]').contentFrame()
  await frame.locator('.book-grid .book-card').first().waitFor()
  assert.equal(await frame.locator('.book-grid .book-card').count(), 83)
  const readerFrame = page.frames().find(f => f.url().includes('/raz-reader/index.html'))
  assert.equal(new URL(readerFrame.url()).origin, new URL(base).origin)
  assert.equal(new URL(readerFrame.url()).searchParams.get('profile'), 'preview')
  assert.equal(await frame.getByRole('link', {name:'打开原版工具'}).count(), 0)
  await shot('reader-03-shelf-desktop')

  await frame.getByLabel('搜索绘本').first().fill('First Strawberry')
  assert.equal(await frame.locator('.book-grid .book-card').count(), 1)
  await frame.locator('.book-grid .book-card').click()
  await frame.getByLabel('选择页码').selectOption('3')
  await frame.locator('.page-image').evaluate(img => img.decode())
  await frame.locator('.hotspot').first().click()
  await readerFrame.waitForFunction(() => window.__testAudios.some(a => !a.paused && a.currentTime > 0 && Number.isFinite(a.duration)))
  assert.equal(await frame.locator('.playback-bar').count(), 0)
  assert.equal(await frame.locator('.hotspot.outlined').count(), await frame.locator('.hotspot').count())
  await page.locator('.raz-reader-recording').waitFor()
  await shot('reader-04-reading-desktop')
  await frame.getByLabel('下一页', {exact:true}).click()
  await readerFrame.waitForFunction(() => window.__testAudios.some(a => !a.paused && a.currentTime > 0 && Number.isFinite(a.duration)))
  await page.waitForFunction(() => { const row=JSON.parse(globalThis.__studyIndexedStorageV1.getItem('raz-react-progress-v2:preview'));return row?.pages[row.lastBook]===4 })
  const progress = await page.evaluate(() => JSON.parse(globalThis.__studyIndexedStorageV1.getItem('raz-react-progress-v2:preview')))
  assert.ok(progress.lastBook)
  assert.equal(progress.pages[progress.lastBook], 4)
  assert.equal(await page.evaluate(() => globalThis.__studyIndexedStorageV1.getItem('raz-react-progress-v2')), null)
  await page.getByRole('button', {name:'‹ 返回书架', exact:true}).click()
  await page.getByRole('button', {name:'‹ 返回学习首页', exact:true}).click()
  assert.equal(await page.locator('iframe').count(), 0)
  await page.locator('.study-entry--reader').click()
  await page.frameLocator('iframe').locator('.continue-card').click()
  await page.frameLocator('iframe').getByLabel('选择页码').waitFor()
  assert.equal(await page.frameLocator('iframe').getByLabel('选择页码').inputValue(), '4')

  await page.setViewportSize({width:390,height:844})
  await page.waitForTimeout(200)
  await shot('reader-05-reading-mobile')
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  const mobileFrame = page.frames().find(f => f.url().includes('/raz-reader/index.html'))
  assert.ok(await mobileFrame.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.getByRole('button', {name:'‹ 返回书架', exact:true}).click()
  await page.getByRole('button', {name:'‹ 返回学习首页', exact:true}).click()
  await page.locator('.study-entry--reader').waitFor()
  await shot('reader-06-home-mobile')
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))

  // A second account starts independently on the same website/browser.
  const second = await context.newPage()
  await second.goto(`${base}/raz-reader/index.html?embedded=1&profile=another-student`)
  await second.locator('.book-grid .book-card').first().waitFor()
  assert.equal(await second.getByLabel('选择页码').count(), 0)
  await second.locator('.book-grid .book-card').first().click()
  await second.getByLabel('选择页码').waitFor()
  assert.equal(await second.evaluate(() => JSON.parse(globalThis.__studyIndexedStorageV1.getItem('raz-react-progress-v2:preview')).pages[JSON.parse(globalThis.__studyIndexedStorageV1.getItem('raz-react-progress-v2:preview')).lastBook]), 4)
  assert.ok(await second.evaluate(() => JSON.parse(globalThis.__studyIndexedStorageV1.getItem('raz-react-progress-v2:another-student')).lastBook))
  await second.close()
  assert.deepEqual(failedAssets, [])
  assert.deepEqual(errors, [])
  console.log('PASS: homepage card; 83 books; same-origin reader; word-center dictation and correction; original daily tasks; MP3 autoplay and point reading; recording entry; saved progress; account isolation; desktop and mobile. All learning API writes intercepted.')
} catch (error) {
  await shot('reader-failure')
  console.log('Runtime errors:', errors)
  console.log((await page.locator('body').innerText()).slice(-2000))
  throw error
} finally { await browser.close() }
