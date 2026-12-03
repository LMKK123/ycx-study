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
let failNextExercise = false
await context.route('https://**/*',async route=>{
  const req=route.request(),url=new URL(req.url())
  if(!url.pathname.startsWith('/v1/rdb/rest/'))return route.abort()
  const table=url.pathname.split('/').at(-1)
  if (table === 'exercise_attempts' && req.method() === 'POST' && failNextExercise) {
    failNextExercise = false
    return route.fulfill({ status: 503, json: { message: '模拟习题保存失败' } })
  }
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
  const migrated = await page.evaluate(async ({ date, word }) => {
    const { updateGrowth } = await import('/src/store/growth.js')
    const { hydrateTwoPassSession } = await import('/src/store/twoPassWords.js')
    const oldOptions = ['蝙蝠', '礼物', '筷子', '热身']
    await updateGrowth(state => {
      const day = state.days[date] ||= {}
      day.wordChoices ||= {}
      day.wordChoices['cloze-old-pending'] = { options: oldOptions, correctIndex: 0 }
      day.wordChoices['cloze-old-done'] = { options: oldOptions, correctIndex: 0 }
      day.wordAnswers ||= {}
      day.wordAnswers['cloze-old-done'] = { selectedIndex: 1, isCorrect: false, answeredAt: '2026-10-08T01:00:00Z' }
      day.wordRetryQuestions ||= {}
      day.wordRetryQuestions['cloze-retry-old'] = { id: 'cloze-retry-old', sessionId: 'migration-group', wordId: 'retry-word', word, isGroupRetry: true, options: oldOptions, correctIndex: 0, selectedIndex: null, position: 2 }
    })
    const session = { date, questions: [
      { id: 'cloze-old-pending', wordId: 'pending-word', word, options: oldOptions, correctIndex: 0, selectedIndex: null },
      { id: 'cloze-old-done', wordId: 'done-word', word, options: oldOptions, correctIndex: 0, selectedIndex: null }
    ] }
    const first = await hydrateTwoPassSession(session)
    const again = await hydrateTwoPassSession(session)
    const retry = await hydrateTwoPassSession({ id: 'migration-group', date, questions: [] })
    return { first: first.questions, again: again.questions, retry: retry.questions }
  }, { date, word: db.words[0] })
  assert.deepEqual(migrated.first[0].options, migrated.again[0].options)
  assert(migrated.first[0].options.every(option => /^[a-z][a-z\s'-]*$/i.test(option)))
  assert.equal(migrated.first[0].options[migrated.first[0].correctIndex], 'bat')
  assert.deepEqual(migrated.first[1].options, ['蝙蝠', '礼物', '筷子', '热身'])
  assert.equal(migrated.first[1].selectedIndex, 1)
  assert.equal(migrated.first[1].isCorrect, false)
  assert(migrated.retry[0].options.every(option => /^[a-z][a-z\s'-]*$/i.test(option)))

  await page.locator('.study-entry--words').click()
  await page.locator('.word-plan-start').click()
  for (let n = 0; n < db.words.length; n++) {
    const spelling = await page.locator('.recognition-word h1').innerText()
    const word = db.words.find(w => w.spelling === spelling)
    assert.equal(await page.locator('.meaning-options').getAttribute('aria-label'), '中文意思选项')
    await page.locator('.meaning-options button').filter({ hasText: word.chinese }).click()
    await page.locator('.answer-feedback').waitFor({ state: 'visible' })
    if (n === 0) await page.locator('.answer-feedback button.primary-action').click()
    await page.locator('.answer-feedback').waitFor({ state: 'hidden' })
  }
  await page.locator('.cloze-sentence').waitFor()
  assert.equal(await page.locator('[aria-label="英文例句"]').count(), 0, 'Do not show the answer in an English sentence before choosing')
  assert.equal(await page.locator('.word-speaker').count(), 0)
  assert.equal((await page.locator('.translation-blank').innerText()).trim(), '')
  const beforeReload = await page.locator('.meaning-options').innerText()
  await page.reload()
  await page.locator('.study-entry--words').click()
  await page.locator('.word-plan-start').click()
  assert.equal(await page.locator('.meaning-options').innerText(), beforeReload)
  await shot('word-chinese-sentence-english-options-desktop')
  await page.setViewportSize({ width: 390, height: 844 })
  await shot('word-chinese-sentence-english-options-mobile')
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)

  let attempt = 0
  while (await page.locator('.cloze-sentence').count()) {
    assert(++attempt < 15, 'Group should finish after the required corrections')
    const q = await page.evaluate(({ date, sessionId }) => {
      const cached = JSON.parse(localStorage.getItem(`study-word-group-v2:preview:${date}:${sessionId}`))
      return cached.questions.find(q => q.selectedIndex == null)
    }, { date, sessionId: db.word_quiz_sessions[0].id })
    assert(q)
    assert.equal(await page.locator('.meaning-options button').count(), 4)
    assert.equal(await page.locator('.meaning-options').getAttribute('aria-label'), '英文单词选项')
    assert.equal((await page.locator('.translation-blank').innerText()).trim(), '')
    assert.equal(await page.locator('.cloze-sentence').innerText(), q.sentenceContext.translationParts.join('\u00a0'))
    assert.equal(await page.locator('[aria-label="英文例句"]').count(), 0)
    const selected = attempt === 2 ? (q.correctIndex + 1) % 4 : q.correctIndex
    await page.locator('.meaning-options button').nth(selected).click()
    await page.locator('.answer-feedback').waitFor()
    assert.equal(await page.locator('.translation-blank').innerText(), q.options[selected])
    assert.equal(await page.locator('[aria-label="完整中文例句"]').innerText(), q.sentenceContext.translation)
    assert.equal(await page.locator('[aria-label="英文例句"]').innerText(), q.sentenceContext.sentence)
    assert.equal(await page.locator('.meaning-options button.correct').count(), 1)
    if (attempt === 2) {
      assert.equal(await page.locator('.translation-blank.incorrect').count(), 1)
      await shot('word-chinese-sentence-wrong-answer-mobile')
      await page.waitForTimeout(700)
      assert.equal(await page.locator('.translation-blank').innerText(), q.options[selected], 'Wrong word remains for review')
      await page.locator('.answer-feedback button.primary-action').click()
    }
    await page.locator('.answer-feedback').waitFor({ state: 'hidden' })
  }
  await page.getByRole('heading', { name: '已完成 1/1 组' }).waitFor()
  assert.equal(attempt, 14, 'BKT confirms three all-correct words and relearns the failed word to the 95% threshold')
  const fallback = await page.evaluate(async () => {
    const { buildSentenceChoice } = await import('/src/lib/twoPassWords.js')
    return buildSentenceChoice({ spelling: 'unlistedword', chinese: '未收录词义' })
  })
  assert.equal(fallback.sentenceContext, null)
  assert.equal(fallback.options[fallback.correctIndex], 'unlistedword')
  assert(fallback.options.every(option => /^[a-z][a-z\s'-]*$/i.test(option)))

  // Course spelling also advances automatically, while wrong answers require correction.
  await page.getByRole('button', { name: '‹ 单词中心', exact: true }).click()
  await page.locator('.course-entry button').click()
  await page.getByRole('button', { name: '开始 / 继续默写 →', exact: true }).click()
  await page.getByRole('button', { name: '准备好了，开始默写', exact: true }).click()
  for (let n = 0; n < initial.units[0].words.length; n++) {
    const word = initial.units[0].words[n]
    await page.getByRole('heading', { name: word.chinese, exact: true }).waitFor()
    await page.locator('#course-answer').fill(n === 1 ? 'wrong' : word.spelling)
    await page.getByRole('button', { name: '确认答案', exact: true }).click()
    await page.locator('.answer-feedback').waitFor()
    if (n === 1) {
      await page.waitForTimeout(700)
      assert.equal(await page.locator('#course-answer').inputValue(), 'wrong')
      assert.equal(await page.getByRole('button', { name: '继续 →', exact: true }).isDisabled(), true)
      await page.getByLabel('订正拼写').fill(word.spelling)
      await page.getByRole('button', { name: '继续 →', exact: true }).click()
    }
    await page.locator('.answer-feedback').waitFor({ state: 'hidden' })
  }
  await page.getByRole('heading', { name: '六年级上册 · Unit 1默写完成了。', exact: true }).waitFor()
  await page.getByRole('button', { name: '完成，回到单词中心', exact: true }).click()
  await page.getByRole('button', { name: '‹ 今日任务', exact: true }).click()
  await page.locator('.study-entry--exercises').click()
  await page.getByRole('button', { name: /开始今日练习/ }).click()
  for (let n = 0; n < db.exercise_questions.length; n++) {
    if (n === 2) {
      await page.locator('.exercise-fill-answer input').fill('goes')
      await page.getByRole('button', { name: '提交答案', exact: true }).click()
    } else {
      if (n === 0) {
        failNextExercise = true
        await page.locator('.exercise-options button').nth(0).click()
        await page.locator('.exercise-error').filter({ hasText: '模拟习题保存失败' }).waitFor()
        await page.waitForTimeout(700)
        assert.equal(await page.locator('.exercise-feedback').count(), 0, 'Failed saves do not advance')
      }
      await page.locator('.exercise-options button').nth(n === 1 ? 1 : 0).click()
    }
    await page.locator('.exercise-feedback').waitFor()
    if (n === 0 || n === 1) {
      if (n === 1) {
        await page.waitForTimeout(700)
        assert.equal(await page.locator('.exercise-feedback.no').count(), 1, 'Wrong exercise remains for review')
      }
      await page.locator('.exercise-next').click()
    }
    await page.locator('.exercise-feedback').waitFor({ state: 'hidden' })
  }
  await page.getByRole('heading', { name: '今日错题复习总览', exact: true }).waitFor()
  assert.equal(db.exercise_attempts.length, 7, 'Each exercise is saved once without skipped questions')
  assert.equal(await page.locator('.exercise-mistake-overview article').count(), 1)
  assert.deepEqual(errors, [])
  console.log('Passed: word recognition, sentence choices and course spelling auto-advance; choice/fill exercises auto-advance; wrong answers and failed saves stay; manual next does not skip; final answers show summaries; retries, refresh stability, migration and mobile layout.')
} catch (e) {
  await shot('word-sentence-choice-failure')
  console.log(await page.locator('body').innerText())
  throw e
} finally {
  await browser.close()
}
