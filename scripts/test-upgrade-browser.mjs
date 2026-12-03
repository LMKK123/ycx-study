import { createRequire } from 'node:module'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { toStudyKey } from '../src/utils/date.js'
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
const initial={days:{},inventory:{},slots:{},lights:{},draws:[],units:[{id:'unit',name:'六年级上册 · Unit 1',active:true,words:[{id:'c1',spelling:'museum',chinese:'博物馆'},{id:'c2',spelling:'science',chinese:'科学'},{id:'c3',spelling:'post office',chinese:'邮局'}]}],spelling:{},courseSessions:{}}
await context.addInitScript(state=>{
  localStorage.setItem('study-helper-session','preview')
  localStorage.setItem('study-growth-session:preview',JSON.stringify({token:'test-only',expires_at:'2099-01-01'}))
  if(!localStorage.getItem('study-growth-v1:preview'))localStorage.setItem('study-growth-v1:preview',JSON.stringify({revision:1,data:state}))
},initial)
await context.route('https://**/*',async route=>{
  const req=route.request(),url=new URL(req.url())
  if(!url.pathname.startsWith('/v1/rdb/rest/'))return route.abort()
  const table=url.pathname.split('/').at(-1)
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
try {
  await page.goto(base);await page.getByRole('heading',{name:'今日任务',exact:true}).waitFor()
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('study-growth-v1:preview')).data.days[Object.keys(JSON.parse(localStorage.getItem('study-growth-v1:preview')).data.days)[0]]?.wordPlan?.ids.length===55)
  await page.locator('.study-entry--words .study-entry-count').filter({hasText:/^0\s*\/\s*55/}).waitFor()
  await shot('01-home-desktop')
  assert.equal(await page.locator('.automatic-task').count(),3)
  await page.locator('.study-entry--words').click();await page.getByRole('heading',{name:'今天，让单词更熟悉一点。'}).waitFor()
  // Navigation alone succeeds even when an entire stylesheet is missing.
  // Check the rendered plan and practice surfaces as well as their behavior.
  const planBox = await page.locator('.group-grid').boundingBox()
  const firstGroupBox = await page.locator('.group-card').first().boundingBox()
  assert.ok(planBox.width > 800 && firstGroupBox.height > 100, 'Word plan layout must be loaded')
  await shot('01b-word-plan-desktop')
  await page.locator('.group-card').first().click()
  await page.getByText('准备好了，开始辨认 →').waitFor()
  await page.getByText('准备好了，开始辨认 →').click()
  await page.locator('.meaning-options button').first().waitFor()
  assert.ok((await page.locator('.meaning-options button').first().boundingBox()).height >= 44, 'Word answers need usable touch targets')
  await shot('02-word-group')
  let count=0
  while(await page.locator('.meaning-options').count()){
    const current=await page.locator('.recognition-word h1').innerText()
    const row=db.words.find(w=>w.spelling===current)
    const question=db.word_quiz_questions.find(q=>q.word_id===row.id&&q.selected_option==null)
    await page.locator('.meaning-options button').nth(question.correct_option).click()
    await page.getByRole('button',{name:'继续 →',exact:true}).click()
    await page.waitForTimeout(100)
    if(++count>35)throw new Error('Unbounded word group')
  }
  assert.equal(count,11)
  await page.getByRole('button',{name:'今天先到这里',exact:true}).click()
  await page.locator('.study-entry--words .study-entry-count').filter({hasText:/^11\s*\/\s*55/}).waitFor()
  await page.locator('.study-entry--words').click();await page.getByRole('button',{name:'进入课内默写 →',exact:true}).click();await page.getByRole('button',{name:'开始 / 继续默写 →'}).click();await page.getByRole('button',{name:'准备好了，开始默写'}).click()
  await page.locator('#course-answer').fill('musuem');await page.getByRole('button',{name:'确认答案',exact:true}).click()
  await page.getByLabel('订正拼写').fill('museum');await shot('03-course-correction');await page.getByRole('button',{name:'继续 →',exact:true}).click()
  for(const word of ['science','post office']){await page.locator('#course-answer').fill(word);await page.getByRole('button',{name:'确认答案',exact:true}).click();await page.getByRole('button',{name:'继续 →',exact:true}).click()}
  await page.getByRole('button',{name:'完成，回到单词中心'}).click();await page.getByRole('button',{name:'‹ 今日任务'}).click()
  await page.locator('.study-entry--exercises').click();await page.locator('.exercise-options button').first().waitFor()
  assert.ok((await page.locator('.exercise-options button').first().boundingBox()).height >= 44, 'Exercise answers need usable touch targets')
  for(let i=0;i<5;i++){await page.locator('.exercise-options button').first().click();await page.locator('.exercise-next').click()}
  await page.getByRole('heading',{name:'完成一关，进步一点。'}).waitFor();await shot('04-exercise-summary');await page.getByRole('button',{name:'今天先到这里',exact:true}).click()
  await page.waitForFunction(date=>JSON.parse(localStorage.getItem('study-growth-v1:preview')).data.days[date].rewards?.exercises,date)
  // Complete remaining fixture attempts to validate exact daily eligibility, no duplicate grants.
  const plan=await page.evaluate(date=>JSON.parse(localStorage.getItem('study-growth-v1:preview')).data.days[date].wordPlan,date)
  for(const id of plan.ids)if(!db.word_review_logs.some(log=>log.word_id===id))db.word_review_logs.push({id:`fixture-${id}`,word_id:id,learner_id:'preview',review_date:date,mode:'review',is_correct:true})
  db.tasks.forEach(task=>task.completed=true)
  await page.reload();await page.waitForFunction(date=>Object.keys(JSON.parse(localStorage.getItem('study-growth-v1:preview')).data.days[date]?.rewards||{}).length===3,date)
  await page.reload();await page.getByRole('heading',{name:'今日任务',exact:true}).waitFor();await page.waitForTimeout(600)
  assert.equal(await page.evaluate(date=>Object.keys(JSON.parse(localStorage.getItem('study-growth-v1:preview')).data.days[date].rewards).length,date),3)
  await page.locator('.collection-teaser').click();await page.locator('.room-viewport canvas').waitFor();await page.waitForTimeout(1800);await shot('05-room-empty')
  const roomCanvas = page.locator('.room-viewport canvas')
  const fixedView = await roomCanvas.screenshot()
  const roomBox = await roomCanvas.boundingBox()
  await page.mouse.move(roomBox.x + roomBox.width * .4, roomBox.y + roomBox.height * .45)
  await page.mouse.down()
  await page.mouse.move(roomBox.x + roomBox.width * .6, roomBox.y + roomBox.height * .45, {steps:12})
  await page.mouse.up()
  assert.equal(await page.getByRole('dialog').count(), 0, 'Dragging must not select an exhibit')
  assert.ok(fixedView.equals(await roomCanvas.screenshot()), 'Dragging must not move the fixed camera')
  assert.equal(await page.locator('.room-angles').count(), 0)
  // A normal click must still open an exhibit after a discarded drag gesture.
  let exhibitPoint
  for (const y of [.3, .4, .5, .6]) {
    const point = {x:roomBox.x + roomBox.width * .45, y:roomBox.y + roomBox.height * y}
    await page.mouse.move(point.x, point.y)
    if (await roomCanvas.evaluate(el => el.style.cursor === 'pointer')) { exhibitPoint = point; break }
  }
  assert.ok(exhibitPoint, 'The fixed view must leave exhibits selectable')
  await page.mouse.click(exhibitPoint.x, exhibitPoint.y)
  await page.getByRole('dialog', {name:'藏品仓库'}).waitFor()
  await page.getByRole('button', {name:'关闭仓库'}).click()
  await page.getByRole('button',{name:/开启收藏/}).click();await page.getByRole('button',{name:'开启一次收藏',exact:true}).click();await page.waitForTimeout(3600)
  await shot('06-draw-result')
  let saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('study-growth-v1:preview')).data)
  assert.equal(saved.draws.length,1);assert.equal(Object.values(saved.inventory).reduce((a,b)=>a+b,0),1)
  await page.getByRole('button',{name:'关闭抽奖'}).click()
  // Seed earned duplicates only in the intercepted test fixture to inspect all room states.
  await page.evaluate(async()=>{const {updateGrowth}=await import('/src/store/growth.js');await updateGrowth(s=>{const ids=['voyager','little-planet','memory-book','forest-vase','explorer','ocean-crystal','moon-clock','sun-instrument','golden-cup','phoenix'];ids.forEach((id,i)=>{s.inventory[id]=3;s.slots[[0,3,5,9,13,17,23,29,33,38][i]]=id;s.lights[id]=i%3})})})
  await page.getByRole('button',{name:'‹ 返回学习'}).click();await page.locator('.collection-teaser').click();await page.locator('.room-viewport canvas').waitFor();await page.waitForTimeout(1600);await shot('07-room-populated')
  await page.getByText('按编号选择展位',{exact:true}).click();await page.locator('.accessible-slots button').nth(1).click();await page.locator('.inventory-item').filter({hasText:'远行手提箱'}).click()
  assert.equal(await page.getByRole('button',{name:'升级白灯',exact:true}).isEnabled(),true)
  await page.getByRole('button',{name:'升级白灯',exact:true}).click();await page.getByRole('button',{name:'升级黄灯',exact:true}).click();await shot('08-warehouse-desktop')
  await page.getByRole('button',{name:'放入此展位'}).click()
  await page.getByRole('dialog',{name:'藏品仓库'}).waitFor({state:'hidden'})
  saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('study-growth-v1:preview')).data)
  assert.equal(saved.slots[1],'voyager');assert.equal(saved.slots[0],undefined);assert.equal(saved.lights.voyager,2)
  await page.setViewportSize({width:390,height:844});await page.waitForTimeout(700);await shot('09-room-mobile')
  await page.getByRole('button',{name:/藏品仓库/}).click();await page.locator('.inventory-item').filter({hasText:'赤焰之心'}).click();await shot('10-warehouse-mobile')
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true)
  await page.getByRole('button',{name:'关闭仓库'}).click();await page.getByRole('button',{name:'‹ 返回学习'}).click();await page.getByRole('heading',{name:'今日任务',exact:true}).waitFor();await page.waitForTimeout(400);await shot('11-home-mobile')
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true)
  assert.deepEqual(errors,[])
  console.log('Browser checks passed: 11-word session; course corrections; 5-question round; 3 idempotent daily rewards; durable draw; duplicate light upgrades; move/replace; responsive layouts. Screenshots in docs/preview.')
} catch(error) { await page.screenshot({path:`${shots}/failure.png`,fullPage:true}); console.log('Runtime errors:',errors); console.log((await page.locator('body').innerText()).slice(-2500)); throw error } finally {await browser.close()}
