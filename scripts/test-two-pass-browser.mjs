import { createRequire } from 'node:module'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { toStudyKey } from '../src/utils/date.js'
import { wordExamples } from '../src/data/wordExamples.js'
const require=createRequire(import.meta.url)
const {chromium}=require(process.env.STUDY_PLAYWRIGHT_PATH || 'playwright')
const base=process.env.STUDY_PREVIEW_URL || 'http://127.0.0.1:5175'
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
db.words = ['bat', 'present', 'chopstick', 'warm-up'].map((spelling, n) => ({ id: `w${n}`, user_id: 'preview', book_id: 'book', spelling, chinese: wordExamples[spelling].definitions[0], part_of_speech: wordExamples[spelling].partOfSpeech, active: true, source_order: n }))
db.learner_word_states = []
db.exercise_questions = db.exercise_questions.slice(0, 7).map(q => ({ ...q, created_at: new Date().toISOString() }))
db.exercise_questions[2] = { ...db.exercise_questions[2], question_type: 'fill', stem: 'She ___ to school.', text_answer: 'goes', options: [], explanation: '第三人称单数用 goes。' }
db.exercise_daily_reviews = []
db.exercise_daily_records = []
const initial={days:{},inventory:{},slots:{},lights:{},draws:[],units:[{id:'unit',name:'六年级上册 · Unit 1',active:true,words:[{id:'c1',spelling:'museum',chinese:'博物馆'},{id:'c2',spelling:'science',chinese:'科学'},{id:'c3',spelling:'post office',chinese:'邮局'}]}],spelling:{},courseSessions:{}}
await context.addInitScript(state=>{
  localStorage.setItem('study-helper-session','preview')
  localStorage.setItem('study-growth-session:preview',JSON.stringify({token:'test-only',expires_at:'2099-01-01'}))
  if(!localStorage.getItem('study-growth-v1:preview'))localStorage.setItem('study-growth-v1:preview',JSON.stringify({revision:1,data:state}))
},initial)
let failNextWordLog = false
await context.route('https://**/*',async route=>{
  const req=route.request(),url=new URL(req.url())
  if(!url.pathname.startsWith('/v1/rdb/rest/'))return route.abort()
  const table=url.pathname.split('/').at(-1)
  if (table === 'word_review_logs' && req.method() === 'POST' && failNextWordLog) {
    failNextWordLog = false
    return route.fulfill({ status: 503, json: { message: '模拟保存失败，请重试' } })
  }
  if(table==='get_study_growth')return route.fulfill({status:404,json:{code:'PGRST205',message:'Could not find the table study_growth'}})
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
    for(const row of rows){const existing=table==='learner_word_states'?db[table].find(r=>r.word_id===row.word_id&&r.learner_id===row.learner_id):db[table].find(r=>r.id===row.id);if(existing){if(!req.headers().prefer?.includes('resolution=ignore-duplicates'))Object.assign(existing,row)}else db[table].push({...row,created_at:row.created_at||new Date().toISOString()})}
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
try {
  await page.goto(base)
  const migrated = await page.evaluate(async date => {
    const { hydrateTwoPassSession } = await import('/src/store/twoPassWords.js')
    return hydrateTwoPassSession({date, questions:[{id:'old-first',wordId:'legacy'}, {id:'old-retry',wordId:'legacy'}, {id:'cloze-old',wordId:'legacy'}]})
  },date)
  assert.deepEqual(migrated.questions.map(q=>q.id),['old-first','cloze-old'])
  const upgraded = await page.evaluate(async ({date,word}) => {
    const store = await import('/src/store/twoPassWords.js')
    const session = {date, questions:[{id:'cloze-legacy-spelling',wordId:word.id,word,options:[word.spelling,'未想起'],correctIndex:0,selectedIndex:null}]}
    const first = await store.hydrateTwoPassSession(session)
    const resumed = await store.hydrateTwoPassSession(session)
    return {first:first.questions[0],resumed:resumed.questions[0]}
  },{date,word:{...db.words[0],partOfSpeech:'n.'}})
  assert.equal(upgraded.first.options.length,4,'Unanswered old spelling questions become four Chinese options')
  assert.deepEqual(upgraded.first.options,upgraded.resumed.options)
  assert.equal(upgraded.first.sentenceContext.answerMeaning,'蝙蝠')
  await page.locator('.study-entry--words').click()
  await page.locator('.group-card').first().click()
  for (let n=0;n<4;n++) {
    const word = await page.locator('.recognition-word h1').innerText()
    const row = db.words.find(w=>w.spelling===word)
    if (n===0) await page.locator('.meaning-options button').filter({hasText:db.words.find(w=>w.id!==row.id).chinese}).click()
    else await page.locator('.meaning-options button').filter({hasText:row.chinese}).click()
    assert.equal(db.word_review_logs.length,0,'First pass must not count as daily completion or update memory')
    await page.locator('.answer-feedback button.primary-action').click()
    if(n===0) {
      await page.reload(); await page.locator('.study-entry--words').click(); await page.locator('.group-card').first().click()
      assert.notEqual(await page.locator('.recognition-word h1').innerText(),word,'Resume after persisted first answer')
    }
  }
  await page.locator('.cloze-translation').waitFor()
  assert.equal(await page.locator('.recognition-word').count(),0)
  assert.equal((await page.locator('.translation-blank').innerText()).trim(),'')
  assert.equal(await page.locator('.recognition-quiz input').count(),0,'Second pass uses meaning choices, not English spelling')
  const beforeReload = await page.locator('.meaning-options').innerText()
  await page.reload();await page.locator('.study-entry--words').click();await page.locator('.group-card').first().click()
  assert.equal(await page.locator('.meaning-options').innerText(),beforeReload,'Second-pass options remain fixed on refresh')
  await shot('two-pass-cloze-desktop')
  await page.setViewportSize({width:390,height:844})
  await shot('two-pass-cloze-mobile')
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
  const sessionId=db.word_quiz_sessions[0].id
  const clozes=db.word_quiz_questions.filter(q=>q.session_id===sessionId&&q.id.startsWith('cloze-')).sort((a,b)=>a.position-b.position)
  for(let n=0;n<clozes.length;n++) {
    const word=db.words.find(w=>w.id===clozes[n].word_id)
    assert.equal(await page.locator('.cloze-sentence').count(),1,'The actual vocabulary must have sentence context, not a fallback')
    assert.equal(await page.locator('.cloze-sentence').innerText(),wordExamples[word.spelling].sentence)
    assert.equal((await page.locator('.sentence-target').innerText()).toLowerCase(),word.spelling)
    assert.equal((await page.locator('.translation-blank').innerText()).trim(),'','Do not reveal the Chinese answer before submission')
    assert.equal(await page.locator('.meaning-options button').count(),4)
    const selected = n===1 ? (clozes[n].correct_option + 1) % 4 : clozes[n].correct_option
    if (n===0) failNextWordLog = true
    await page.locator('.meaning-options button').nth(selected).click()
    if (n===0) {
      await page.getByRole('alert').filter({hasText:'模拟保存失败'}).waitFor()
      await page.locator('.meaning-options button').nth(selected).click()
    }
    await page.locator('.answer-feedback').waitFor()
    assert.equal(await page.locator('.cloze-translation').innerText(),wordExamples[word.spelling].translation)
    assert.equal(db.word_review_logs.length,n+1)
    await page.locator('.answer-feedback button.primary-action').click()
  }
  await page.getByRole('heading',{name:'今天这组，已经练习完啦。'}).waitFor()
  assert.equal(db.word_quiz_questions.length,8,'Exactly two rounds, no retries')
  assert.equal(db.word_review_logs.filter(l=>!l.is_correct).length,2,'First and second failures both survive aggregation')
  assert.ok(db.learner_word_states.every(s=>s.review_count===1))
  await page.reload(); await page.locator('.study-entry--words').click(); await page.locator('.group-card').first().click()
  await page.getByRole('heading',{name:'今天这组，已经练习完啦。'}).waitFor()
  assert.equal(db.word_review_logs.length,4)
  await page.getByRole('button',{name:'我已学习，返回主页',exact:true}).click()
  await page.locator('.study-entry--exercises').click()
  for(let n=0;n<7;n++) {
    if(n===2) { await page.locator('.exercise-fill-answer input').fill('go'); await page.getByRole('button',{name:'提交答案',exact:true}).click() }
    else await page.locator('.exercise-options button').nth(n===0?1:0).click()
    await page.locator('.exercise-next').click()
  }
  await page.getByRole('heading',{name:'今日错题复习总览'}).waitFor()
  assert.equal(await page.locator('.exercise-mistake-overview article').count(),2)
  await shot('daily-mistake-overview-mobile')
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
  await page.setViewportSize({width:1440,height:1100});await shot('daily-mistake-overview-desktop')
  await page.getByRole('button',{name:'我已学习，返回主页',exact:true}).click()
  assert.equal(await page.locator('.study-entry--exercises').innerText().then(t=>t.includes('今日已完成所有练习')),false)
  await page.locator('.study-entry--exercises').click()
  await page.getByRole('button',{name:'开始练习错题',exact:true}).click()
  await page.locator('.exercise-options button').nth(1).click();await page.locator('.exercise-next').click()
  await page.reload();await page.locator('.study-entry--exercises').click()
  await page.getByRole('button',{name:'开始练习错题',exact:true}).click()
  await page.locator('.exercise-fill-answer input').fill('go');await page.getByRole('button',{name:'提交答案',exact:true}).click();await page.locator('.exercise-next').click()
  await page.getByRole('heading',{name:'错题本复习总览'}).waitFor()
  assert.equal(await page.locator('.exercise-mistake-overview article').count(),2,'Overview includes failures before refresh')
  assert.equal(db.exercise_attempts.length,9,'Seven daily questions, two review attempts')
  await page.getByRole('button',{name:'我已学习',exact:true}).click()
  await page.locator('.study-entry--exercises').filter({hasText:'今日已完成所有练习'}).waitFor()
  await page.locator('.study-entry--exercises').click()
  await page.getByRole('heading',{name:'今日已完成所有练习'}).waitFor()
  await page.getByRole('button',{name:'看错题',exact:true}).click()
  await page.getByRole('heading',{name:'今日已完成所有练习'}).waitFor()
  assert.equal(await page.locator('.exercise-options').count(),0,'Review failures must not repeat today')
  db.exercise_daily_reviews.push({id:'manual',learner_id:'preview',review_date:date,question_id:'e3',completed:false})
  let plan=await page.evaluate(async date=>(await import('/src/store/exercises.js')).getDailyReviewPlan(date),date)
  assert.deepEqual(plan.map(r=>r.question_id),['e3'],'Manual reviews remain available once per day')
  await page.evaluate(async date=>{
    const store=await import('/src/store/exercises.js')
    const plan=await store.getDailyReviewPlan(date)
    await store.answerExercise(plan[0].question,1,date,'daily_review')
    await store.answerExercise(plan[0].question,0,date,'daily_review')
  },date)
  plan=await page.evaluate(async date=>(await import('/src/store/exercises.js')).getDailyReviewPlan(date),date)
  assert.equal(plan.length,0,'Manual review failure also exits today’s queue')
  assert.equal(db.exercise_attempts.filter(a=>a.question_id==='e3'&&a.mode==='mistakes').length,1,'Duplicate submits retain the first review answer')
  assert.equal(db.exercise_attempts.find(a=>a.question_id==='e3'&&a.mode==='mistakes').is_correct,false)
  assert.deepEqual(errors,[])
  console.log('Browser passed: two Chinese-choice rounds, English underlining, Chinese translation blank, four stable options, refresh recovery, one memory update, exercise overviews and mobile layouts.')
} catch(e) { await shot('two-pass-failure');console.log(await page.locator('body').innerText());throw e } finally { await browser.close() }
