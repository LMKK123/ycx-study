import { createRequire } from 'node:module'
import assert from 'node:assert/strict'
import { toStudyKey } from '../src/utils/date.js'
import { wordExamples } from '../src/data/wordExamples.js'
import { initialWordDayProgress, observeWordDay } from '../src/lib/wordKnowledge.js'
import { applyBatchModel, applyGrowthChangesModel } from './word-batch-test-model.mjs'
const require = createRequire(import.meta.url)
const { chromium } = require(process.env.STUDY_PLAYWRIGHT_PATH || 'playwright')
const base = process.env.STUDY_PREVIEW_URL || 'http://127.0.0.1:5175'
const date = toStudyKey()
const reviewMode = process.argv.includes('--review')
const standaloneMode = process.argv.includes('--standalone')
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'Asia/Shanghai' })
let profile = { revision: 1, data: { days: {}, inventory: {}, slots: {}, lights: {}, draws: [], units: [], spelling: {}, courseSessions: {} } }
const words = Object.entries(wordExamples).slice(0, reviewMode ? 3 : 12).map(([spelling, example], n) => ({ id: `w${n}`, user_id: 'local-test', book_id: 'book',
  spelling, chinese: example.definitions[0], active: true, source_order: n }))
const db = { word_books: [{ id: 'book', user_id: 'local-test', name: '本地测试词库', active: true }], words,
  learner_word_states: [], word_review_logs: [], word_quiz_sessions: [], word_quiz_questions: [] }
if (reviewMode) {
  const previous = new Date(`${date}T12:00:00`)
  previous.setDate(previous.getDate() - 1)
  const previousDate = toStudyKey(previous), timestamp = previous.toISOString()
  const oldDay = profile.data.days[previousDate] = {wordProgress:{}}
  for (const word of words.slice(0,2)) {
    let progress = initialWordDayProgress({days:{}},word.id,previousDate)
    for (let n=0;n<4;n++) progress = observeWordDay(progress,true,n>0)
    progress.lastAnsweredAt = timestamp
    oldDay.wordProgress[word.id] = progress
    ;(profile.data.wordKnowledge ||= {})[word.id] = {prior:progress.prior,lastStudyDate:previousDate,lastAnsweredAt:timestamp}
    db.learner_word_states.push({learner_id:'local-test',word_id:word.id,status:'review',first_learned_at:timestamp,
      last_review_at:timestamp,next_review_date:date,halflife_days:1,difficulty:5,review_count:1,lapse_count:0})
  }
}
let offline = false, delayWrites = false, loseResponse = false, failMemoryProjection = false
let batchWrites = 0, answerRows = 0, directProjectionWrites = 0, maxBatch = 0, conflicts = 0
const errors = []
await context.addInitScript(() => {
  localStorage.setItem('study-helper-session', 'local-test')
  localStorage.setItem('study-growth-session:local-test', JSON.stringify({ token: 'test', expires_at: '2099-01-01' }))
})
await context.route(`${base}/word-local-test`, route => route.fulfill({ contentType: 'text/html', body: `<div id="root"></div><script type="module">
  import RefreshRuntime from '/@react-refresh'; RefreshRuntime.injectIntoGlobalHook(window); window.$RefreshReg$=()=>{}; window.$RefreshSig$=()=>type=>type; window.__vite_plugin_react_preamble_installed__=true;
  </script><script type="module" src="/@vite/client"></script><script type="module">
  import React from '/node_modules/.vite/deps/react.js'; import ReactDOM from '/node_modules/.vite/deps/react-dom_client.js';
  import LearningWords from '/src/components/LearningWords.jsx'; import '/src/learning-layout.css'; import '/src/studio.css';
  await (await import('/src/lib/browserStorage.js')).browserStorage.ready();
  ReactDOM.createRoot(document.getElementById('root')).render(React.createElement(LearningWords,{dateKey:'${date}',onClose:()=>{}}));
  </script>` }))
await context.route('https://**/*', async route => {
  const req = route.request(), url = new URL(req.url()), table = url.pathname.split('/').at(-1)
  if (!url.pathname.startsWith('/v1/rdb/rest/')) return route.abort()
  if (offline) return route.fulfill({status: 503, json: { message: '模拟断网' }})
  if (delayWrites && req.method() !== 'GET') await new Promise(resolve => setTimeout(resolve, 700))
  if (table === 'get_study_growth' || table === 'get_study_growth_since') return route.fulfill({json: profile})
  if (table === 'commit_word_answer_batch') {
    const body = req.postDataJSON()
    assert(!('p_data' in body), 'Answers upload changes, not the whole historical profile')
    assert(body.p_answers.length <= 32)
    if (failMemoryProjection) { failMemoryProjection = false; return route.fulfill({status:503,json:{message:'模拟记忆投影失败'}}) }
    if (conflicts) { conflicts--; profile.revision++; profile.data.inventory.otherDevice = {count:1}; return route.fulfill({json:false}) }
    batchWrites++; answerRows += body.p_answers.length; maxBatch = Math.max(maxBatch,body.p_answers.length)
    const ok = applyBatchModel(profile, db, body)
    if (loseResponse && ok) { loseResponse = false; return route.fulfill({status:503,json:{message:'提交后响应丢失'}}) }
    return route.fulfill({json:ok})
  }
  if (table === 'save_study_growth_secure' || table === 'save_study_growth_changes') {
    const body = req.postDataJSON()
    if (body.p_revision !== profile.revision) return route.fulfill({json: false})
    profile = {revision: profile.revision + 1, data: body.p_changes ? applyGrowthChangesModel(profile.data,body.p_changes) : body.p_data}
    if (loseResponse) { loseResponse = false; return route.fulfill({status: 503, json: {message: '提交后响应丢失'}}) }
    return route.fulfill({json: true})
  }
  if (!db[table]) return route.fulfill({json: []})
  if (['word_review_logs','learner_word_states'].includes(table) && req.method() !== 'GET') directProjectionWrites++
  if (table === 'word_review_logs' && req.method() === 'POST' && failMemoryProjection) {
    failMemoryProjection = false
    return route.fulfill({ status: 503, json: { message: '模拟记忆投影失败' } })
  }
  const matches = row => [...url.searchParams].every(([key, value]) => {
    if (['select','order','limit','offset','on_conflict'].includes(key)) return true
    if (key === 'or') {
      const timestamp = value.match(/last_review_at\.lt\.([^,)]+)/)?.[1]
      return row.last_review_at == null || Date.parse(row.last_review_at) < Date.parse(timestamp)
    }
    if (value.startsWith('eq.')) return String(row[key]) === value.slice(3)
    if (value === 'is.null') return row[key] == null
    if (value.startsWith('in.')) return value.slice(4,-1).split(',').includes(String(row[key]))
    return true
  })
  if (req.method() === 'POST') {
    const body = req.postDataJSON(), rows = Array.isArray(body) ? body : [body]
    for (const row of rows) {
      const previous = table === 'learner_word_states' ? db[table].find(r => r.word_id === row.word_id && r.learner_id === row.learner_id)
        : table === 'word_review_logs' ? db[table].find(r => r.question_id === row.question_id) : db[table].find(r => r.id === row.id)
      if (table === 'word_quiz_questions' && !previous && db[table].some(r => r.session_id === row.session_id && r.position === row.position))
        return route.fulfill({status: 409, json: {code: '23505', message: 'Duplicate question position'}})
      if (table === 'word_review_logs' && !db.word_quiz_questions.some(q => q.id === row.question_id))
        return route.fulfill({status: 409, json: {code: '23503', message: 'Missing question'}})
      if (previous) { if (!req.headers().prefer?.includes('resolution=ignore-duplicates')) Object.assign(previous, row) }
      else db[table].push({...row})
    }
    return route.fulfill({status: 201, json: rows})
  }
  if (req.method() === 'PATCH') { db[table].filter(matches).forEach(row => Object.assign(row, req.postDataJSON())); return route.fulfill({json: []}) }
  if (req.method() === 'DELETE') { db[table] = db[table].filter(row => !matches(row)); return route.fulfill({json: []}) }
  let rows = db[table].filter(matches)
  if (table === 'word_quiz_sessions') rows = rows.map(row => ({ ...row, word_quiz_questions: db.word_quiz_questions.filter(q => q.session_id === row.id).map(q => ({ ...q, word: words.find(w => w.id === q.word_id) })) }))
  return route.fulfill({json: req.headers().accept?.includes('vnd.pgrst.object') ? rows[0] || null : rows})
})
const page = await context.newPage()
page.on('pageerror', e => errors.push(e.message))
async function pendingQuestion() {
  return page.evaluate(async dateKey => {
    const state = await (await import('/src/store/wordAnswerOutbox.js')).wordGrowth()
    const pending = q => q.selectedIndex == null && !state.days[dateKey]?.wordProgress?.[q.wordId]?.passed
    const { browserStorage: storage } = await import('/src/lib/browserStorage.js')
    const groups = Array.from({length: storage.length}, (_, i) => storage.key(i)).filter(key => key.startsWith('study-word-group-v2:local-test:')).map(key => JSON.parse(storage.getItem(key)))
    return groups.find(group => group.questions.some(pending))?.questions.find(pending)
  }, date)
}
async function answer(correct) {
  const q = await pendingQuestion()
  assert.ok(!q.id.startsWith('cloze-'), 'Only recognition questions remain, including retries');
  assert.equal(q.options[q.correctIndex],q.word.chinese);
  assert.equal(await page.locator('.cloze-sentence').count(),0);
  assert.equal(await page.locator('.word-today-progress').count(),0)
  const beforeProgress = await page.evaluate(async ({date,wordId}) =>
    (await (await import('/src/store/wordAnswerOutbox.js')).wordGrowth()).days[date].wordProgress[wordId], {date,wordId:q.wordId})
  const beforeScore = Number(beforeProgress?.score ?? initialWordDayProgress(profile.data,q.wordId,date).score)
  const choice = correct ? q.correctIndex : (q.correctIndex + 1) % q.options.length
  const start = Date.now()
  await page.locator('.meaning-options button').nth(choice).click()
  await page.locator('.answer-feedback').waitFor()
  const actualProgress = await page.evaluate(async ({date,wordId}) =>
    (await (await import('/src/store/wordAnswerOutbox.js')).wordGrowth()).days[date].wordProgress[wordId], {date,wordId:q.wordId})
  if (!correct) assert.equal(actualProgress.score, beforeScore, 'An error preserves saved word progress')
  assert.equal(actualProgress.attempts, (beforeProgress?.attempts || 0) + 1, 'The answer advances saved local progress once')
  assert.ok(Date.now() - start < 650, 'Feedback must not wait for 700 ms cloud writes')
  assert.ok(Number.isFinite(actualProgress.score), 'The answer saves a local progress score')
  if (correct) assert.ok((await page.locator('.answer-feedback').innerText()).includes(`${actualProgress.score.toFixed(1)}%`), 'Correct-answer feedback must use the saved score too')
  await page.locator('.answer-feedback button.primary-action').click()
  return q
}
try {
  if (standaloneMode) {
    await page.goto(`${base}/word-local-test`)
    await page.locator('.word-plan-start').click()
    await page.locator('.meaning-options').waitFor()
    const q = await pendingQuestion()
    const dailyBefore = JSON.stringify(profile.data.days[date].wordProgress || {})
    failMemoryProjection = true
    const failure = await page.evaluate(async ({q,date}) => {
      try { await (await import('/src/store/words.js')).answerWordQuestion(q,'learn',q.correctIndex,date); return null }
      catch(error) { return error.message }
    },{q,date})
    assert.equal(failure,'模拟记忆投影失败')
    assert.equal(profile.data.days[date].wordMemoryEvents[q.id].log.is_correct,true,'The original answer survives a failed projection')
    await page.evaluate(async () => { await (await import('/src/store/wordAnswerOutbox.js')).flushWordAnswers() })
    assert.equal(db.word_review_logs.length,1)
    assert.equal(db.word_review_logs[0].state_after.memory_observation.phase_after,'Learning')
    assert.equal(db.word_quiz_questions.find(row=>row.id===q.id).selected_option,q.correctIndex)
    await page.evaluate(async ({q,date}) => (await import('/src/store/words.js')).answerWordQuestion(q,'learn',(q.correctIndex+1)%q.options.length,date),{q,date})
    assert.equal(db.word_review_logs.length,1,'Replay does not create another memory observation')
    assert.equal(profile.data.wordMemory[q.wordId].reps,1)
    assert.equal(JSON.stringify(profile.data.days[date].wordProgress || {}),dailyBefore,'Standalone memory updates do not modify daily BKT progress')
    assert.deepEqual(errors,[])
    console.log('Passed standalone FSRS: full-card persistence, native learning phase, projection recovery, immutable answer replay and daily-progress isolation.')
  } else if (reviewMode) {
    await page.goto(`${base}/word-local-test`)
    await page.locator('.word-plan-start').click()
    await page.locator('.meaning-options').waitFor()
    offline = true
    assert.equal((await pendingQuestion()).wordId,'w0')
    await page.getByText('隔日复习 · 首答正确即过关',{exact:false}).waitFor()
    await answer(true)
    await answer(false)
    await answer(true)
    assert.equal((await pendingQuestion()).wordId,'w1','Second pass skips the review word that passed on its first answer')
    await page.reload()
    await page.locator('.word-plan-start').click()
    await page.locator('.meaning-options').waitFor()
    assert.equal((await pendingQuestion()).wordId,'w1','Refresh keeps the passed review skipped')
    await answer(true)
    const progress = await page.evaluate(async dateKey => (await (await import('/src/store/wordAnswerOutbox.js')).wordGrowth()).days[dateKey].wordProgress.w1,date)
    assert.equal(progress.passed,false,'Wrong-first review does not pass on its next correct answer below 95%')
    let attempts=0
    while (await page.locator('.meaning-options').count()) {
      assert.notEqual((await pendingQuestion()).wordId,'w0','Passed reviews never reappear')
      await answer(true)
      assert.ok(++attempts<10)
    }
    await page.getByRole('heading',{name:'天连续学习！'}).waitFor()
    offline=false
    await page.evaluate(async () => { await (await import('/src/store/wordAnswerOutbox.js')).flushWordAnswers() })
    assert.equal(profile.data.days[date].wordProgress.w0.attempts,1)
    assert.equal(profile.data.days[date].wordProgress.w1.attempts,3)
    assert.equal(profile.data.days[date].wordProgress.w2.attempts,4)
    assert.equal(db.word_review_logs.filter(log=>log.word_id==='w0').length,1,'Skipped questions do not create extra observations')
    assert.equal(db.word_quiz_sessions[0].status,'completed','A session completes with skipped second-pass questions')
    assert.deepEqual(errors,[])
    console.log('Passed review browser: mixed old/new words, first-answer pass, wrong-first 95% fallback, second-pass skips, offline refresh and session sync.')
  } else {
  await page.goto(`${base}/word-local-test`)
  await page.locator('.word-plan-start').click()
  await page.locator('.meaning-options').waitFor()
  assert.equal(db.word_quiz_sessions.length, 1)
  offline = true
  await answer(false)
  assert.equal(db.word_review_logs.length, 0)
  await page.reload()
  await page.locator('.word-plan-start').click()
  await page.locator('.meaning-options').waitFor()
  assert.equal((await pendingQuestion()).wordId, 'w1', 'Refresh resumes an unsynced first answer')
  for (let n = 1; n < 11; n++) await answer(n !== 1)
  const retry = await pendingQuestion()
  assert.ok(retry.id.startsWith('recognition-retry-'))
  assert.equal(retry.wordId, 'w0', 'Group one errors repeat before group two')
  await answer(true)
  assert.equal((await pendingQuestion()).wordId, 'w1')
  await answer(true)
  await page.reload()
  await page.locator('.word-plan-start').click()
  await page.locator('.meaning-options').waitFor()
  assert.equal((await pendingQuestion()).wordId, 'w2', 'Refresh resumes the next unpassed word in the same group')
  let retries = 0
  while (await page.locator('.meaning-options').count()) {
    const q = await pendingQuestion()
    assert.ok(q.id.startsWith('recognition-retry-'))
    assert.notEqual(q.wordId, 'w11', 'Finish group one before testing group two')
    await answer(true)
    assert.ok(++retries < 40, 'BKT practice must converge')
  }
  await page.getByRole('heading', {name: '天连续学习！'}).waitFor()
  assert.equal(db.word_review_logs.length, 0, 'Group finishes while every upload is offline')
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  await page.screenshot({path: 'docs/preview/word-local-summary-mobile.png', fullPage: true})
  offline = false; delayWrites = true; loseResponse = true
  await page.evaluate(async () => { await (await import('/src/store/wordAnswerOutbox.js')).flushWordAnswers() })
  delayWrites = false; conflicts = 1
  await page.evaluate(async () => { await (await import('/src/store/wordAnswerOutbox.js')).flushWordAnswers() })
  assert.equal(Object.values(profile.data.days[date].wordProgress).filter(p => p.passed).length, 11)
  assert.equal(db.learner_word_states.length, 11)
  assert.ok(db.learner_word_states.every(s => s.review_count === 1))
  assert.equal(db.word_review_logs.length, 46, 'Every BKT and FSRS observation is logged once')
  assert.equal(new Set(db.word_review_logs.map(l => l.question_id)).size, 46)
  assert.equal(db.word_quiz_sessions[0].status, 'completed')
  assert.equal(await page.evaluate(async () => (await import('/src/store/wordAnswerOutbox.js')).wordSyncStatus().pending), 0)
  assert.equal(profile.data.inventory.otherDevice.count,1,'A conflicting device write survives batch replay')
  assert.equal(directProjectionWrites,0,'Every answer projection is inside the batch RPC')
  assert.equal(maxBatch,32,'Offline backlog uses bounded batches')
  assert(batchWrites <= 4, `46 answers plus a lost response should need at most four commits, got ${batchWrites}`)
  console.log(JSON.stringify({batchWrites,answerRows,maxBatch,directProjectionWrites}))
  await page.getByRole('button', {name: '继续', exact: true}).click()
  await page.locator('.meaning-options').waitFor()
  assert.equal((await pendingQuestion()).wordId, 'w11')
  delayWrites = true
  for (let n=0;n<4;n++) await answer(true)
  await page.getByRole('heading', {name: '已完成 2/2 组'}).waitFor()
  delayWrites = false
  assert.deepEqual(errors, [])
  console.log('Passed browser: immediate feedback, offline group completion, group-tail retries, refresh recovery, lost response replay, ordered sync and mobile layout.')
  }
} catch (e) { console.log({errors}); console.log(await page.locator('body').innerText()); throw e }
finally { await browser.close() }
