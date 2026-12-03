import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import { toStudyKey } from '../src/utils/date.js'
import { wordExamples } from '../src/data/wordExamples.js'
import { initialWordDayProgress, observeWordDay } from '../src/lib/wordKnowledge.js'
import { applyBatchModel, applyGrowthChangesModel } from './word-batch-test-model.mjs'
const require = createRequire(import.meta.url)
const { chromium } = require(process.env.STUDY_PLAYWRIGHT_PATH || '../.tmp/cloudbase-publish/browser-runtime/node_modules/playwright')
const server = process.env.STUDY_PREVIEW_URL ? null : await (await import('vite')).createServer({server:{host:'127.0.0.1',port:5186,strictPort:true,hmr:false}})
if (server) await server.listen()
const base = process.env.STUDY_PREVIEW_URL || 'http://127.0.0.1:5186'
const screenshots = fileURLToPath(new URL('../.tmp/word-recall-step/', import.meta.url))
const screenshot = name => `${screenshots}/${name}`
fs.mkdirSync(screenshots, { recursive: true })
const date = toStudyKey()
const reviewMode = process.argv.includes('--review')

const browser = await chromium.launch({ channel: 'msedge', headless: true })
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'Asia/Shanghai' })
let profile = { revision: 1, data: { days: {}, inventory: {}, slots: {}, lights: {}, draws: [], units: [], spelling: {}, courseSessions: {} } }
const words = Object.entries(wordExamples).slice(0, reviewMode ? 3 : 12).map(([spelling, example], n) => ({ id: `w${n}`, user_id: 'local-test', book_id: 'book',
  spelling, chinese: example.definitions[0], active: true, source_order: n }))
words[0].spelling = 'complementary'
words[0].chinese = '互补的；补充的'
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
  import LearningWords from '/src/components/LearningWords.jsx'; import '/src/index.css'; import '/src/learning-layout.css'; import '/src/studio.css'; import '/src/learning-theme.css';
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

async function savedProgress(wordId) {
  return page.evaluate(async ({date,wordId}) => (await (await import('/src/store/wordAnswerOutbox.js')).wordGrowth()).days[date]?.wordProgress?.[wordId], {date,wordId})
}
async function recallSnapshot() {
  return JSON.stringify({
    growth: await page.evaluate(async dateKey => {
      const state = await (await import('/src/store/wordAnswerOutbox.js')).wordGrowth()
      return { progress: state.days[dateKey]?.wordProgress || {}, answers: state.days[dateKey]?.wordAnswers || {}, memory: state.wordMemory || {} }
    }, date),
    rows: { sessions: db.word_quiz_sessions.length, questions: db.word_quiz_questions.length, logs: db.word_review_logs.length },
    writes: { batchWrites, answerRows, directProjectionWrites }
  })
}
let cards = 0, attempts = 0
async function answer(correct) {
  const q = await pendingQuestion()
  const before = await savedProgress(q.wordId)
  const shouldStudy = !correct && (!reviewMode || q.wordId === 'w2') && !before?.reviewDay && !(before?.errors > 0)
  const surface = page.locator('.recognition-quiz')
  assert.equal(await surface.locator('.meaning-options').count(), 0, 'Choices are absent before recall reveal')
  assert.equal((await surface.innerText()).includes(q.word.chinese), false, 'Chinese meaning is hidden before recall reveal')
  const beforeReveal = await recallSnapshot()
  const isRetry = q.id.startsWith('recognition-retry-')
  const capture = !answer.initialScreenshotsDone || (isRetry && !answer.retryScreenshotsDone)
  const screenshotSuffix = isRetry ? 'retry' : 'initial'
  if (capture) {
    await page.screenshot({ path: screenshot(`recall-mobile-hidden-${screenshotSuffix}.png`), fullPage: true })
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.screenshot({ path: screenshot(`recall-desktop-hidden-${screenshotSuffix}.png`), fullPage: true })
    await page.setViewportSize({ width: 390, height: 844 })
  }
  await page.locator('.word-recall-reveal').click()
  await page.locator('.meaning-options button').first().waitFor()
  assert.equal(await page.locator('.meaning-options button').count(), 4, 'Reveal exposes exactly four options')
  assert.equal(await recallSnapshot(), beforeReveal, 'Reveal does not change saved progress or write answers')
  if (capture) {
    await page.screenshot({ path: screenshot(`recall-mobile-revealed-${screenshotSuffix}.png`), fullPage: true })
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.screenshot({ path: screenshot(`recall-desktop-revealed-${screenshotSuffix}.png`), fullPage: true })
    await page.setViewportSize({ width: 390, height: 844 })
    if (isRetry) answer.retryScreenshotsDone = true
    else answer.initialScreenshotsDone = true
  }
  if (!answer.refreshProbeDone) {
    answer.refreshProbeDone = true
    await page.reload()
    await page.locator('.word-plan-start').click()
    await surface.waitFor()
    assert.equal((await pendingQuestion()).id, q.id, 'Refresh resumes the revealed unanswered question')
    assert.equal(await page.locator('.meaning-options').count(), 0, 'Refresh resets the revealed choices')
    assert.equal((await surface.innerText()).includes(q.word.chinese), false, 'Refresh hides the Chinese meaning again')
    const afterReloadBeforeReveal = await recallSnapshot()
    await page.locator('.word-recall-reveal').click()
    await page.locator('.meaning-options button').first().waitFor()
    assert.equal(await recallSnapshot(), afterReloadBeforeReveal, 'Revealing after refresh also writes nothing')
  }
  assert.equal(await page.locator('.word-today-progress').count(), 0, 'Entire hint bar is removed from the DOM')
  assert.equal(await page.getByText(/今日掌握估计|答错不减进度/).count(), 0, 'Hint text is absent')
  const beforeScore = before?.score ?? initialWordDayProgress(profile.data, q.wordId, date).score
  await page.locator('.meaning-options button').nth(correct ? q.correctIndex : (q.correctIndex + 1) % q.options.length).click()
  if (shouldStudy) {
    cards++
    const card = page.getByRole('region', {name:'预学卡'})
    await card.waitFor()
    const start = Date.now()
    assert.equal(await card.getByRole('heading').innerText(), q.word.spelling)
    assert.ok((await card.innerText()).includes(q.word.chinese))
    assert.match(await card.getByRole('timer').getAttribute('aria-label'), /剩余 3 秒/)
    if (cards === 1) await page.screenshot({path:screenshot(`word-ui-prestudy-${reviewMode ? 'review' : 'new'}.png`),fullPage:true})
    await page.waitForTimeout(2150)
    assert.equal(await card.isVisible(), true, 'Card cannot close before the 3-second countdown')
    await card.waitFor({state:'detached',timeout:2500})
    assert.ok(Date.now()-start >= 2800, 'Countdown lasts 3 seconds')
  } else {
    assert.equal(await page.locator('.word-prestudy').count(),0,'Review words and repeated errors do not open a card')
  }
  await page.locator('.answer-feedback').waitFor()
  const after = await savedProgress(q.wordId)
  assert.equal(after.attempts, (before?.attempts || 0) + 1,'One click creates exactly one observation')
  assert.equal(await page.locator('.word-today-progress').count(),0,'Answering does not restore the hint bar')
  const feedbackText = await page.locator('.answer-feedback').innerText()
  assert.ok(feedbackText.includes(`掌握估计 ${beforeScore.toFixed(1)}% → ${after.score.toFixed(1)}%`),'Answer feedback still follows saved progress')
  if (!correct) assert.equal(after.score,beforeScore,'Errors preserve existing progress rules')
  if (correct && !answer.autoAdvanceProbeDone) {
    answer.autoAdvanceProbeDone = true
    await page.locator('.answer-feedback').waitFor({ state: 'detached', timeout: 2500 })
    const nextQuestion = await pendingQuestion()
    assert.ok(nextQuestion && nextQuestion.id !== q.id, 'Correct answer automatically advances after feedback')
    assert.equal(await page.locator('.meaning-options').count(), 0, 'Automatic next question resets recall reveal')
  } else {
    await page.locator('.answer-feedback button.primary-action').click()
  }
  attempts++
  return q
}

async function learningSnapshot() {
  return page.evaluate(async date => {
    const state = await (await import('/src/store/wordAnswerOutbox.js')).wordGrowth()
    return JSON.stringify({progress:state.days[date].wordProgress,answers:state.days[date].wordAnswers,memory:state.wordMemory})
  },date)
}

async function matching(expected, testWrong = true) {
  const game = page.locator('.word-matching')
  await game.waitFor()
  const snapshot = await learningSnapshot()
  const left = game.getByRole('group',{name:'英文单词'})
  const right = game.getByRole('group',{name:'中文意思'})
  assert.equal(await left.getByRole('button').count(), expected.length)
  assert.equal(await right.getByRole('button').count(), expected.length)
  assert.equal(await game.getByRole('button',{name:'继续',exact:true}).count(),0,'Continue appears only after all pairs')
  if (testWrong) {
    const first = expected[0], other = expected.find(w=>w.chinese!==first.chinese)
    await left.getByRole('button',{name:first.spelling,exact:true}).click()
    await right.getByRole('button',{name:other.chinese,exact:true}).first().click()
    assert.equal(await game.locator('.pair-wrong').count(),2)
    assert.equal(await game.locator('.pair-wrong').first().evaluate(e=>getComputedStyle(e).animationName),'word-pair-shake')
    await page.screenshot({path:screenshot('word-ui-matching-wrong.png'),fullPage:true})
    await game.locator('.pair-wrong').first().waitFor({state:'detached'})
  }
  if (expected.length>5) {
    assert.equal(await left.evaluate(e=>e.scrollHeight>e.clientHeight),true,'English column scrolls')
    assert.equal(await right.evaluate(e=>e.scrollHeight>e.clientHeight),true,'Chinese column scrolls')
  }
  for (const word of expected) {
    // Select the Chinese side first too, so either selection order works.
    await right.getByRole('button',{name:word.chinese,exact:true}).filter({visible:true}).first().click()
    await left.getByRole('button',{name:word.spelling,exact:true}).click()
    assert.equal(await game.locator('.pair-correct').count(),2,'Correct pair turns green first')
    await game.locator('.pair-correct').first().waitFor({state:'detached'})
    assert.equal(await left.getByRole('button',{name:word.spelling,exact:true}).isDisabled(),true)
  }
  await game.getByText('✓ 正确！',{exact:true}).waitFor()
  assert.equal(await game.locator('.matched').count(),expected.length*2)
  assert.equal(await learningSnapshot(),snapshot,'Matching makes no changes to scheduling, progress or observations')
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
  await page.screenshot({path:screenshot(`word-ui-matching-complete-${expected.length}.png`),fullPage:true})
  await game.getByRole('button',{name:'继续',exact:true}).click()
}

try {
  await page.goto(`${base}/word-local-test`)
  await page.locator('.word-plan-start').click()
  await page.locator('.recognition-quiz').waitFor()
  for (const width of [320,390,1440]) {
    await page.setViewportSize({width,height:900})
    await page.waitForTimeout(100)
    const sizes = await page.locator('.recognition-word h1').evaluate(e=>({available:e.clientWidth,text:e.firstElementChild.getBoundingClientRect().width,font:parseFloat(getComputedStyle(e).fontSize),lineHeight:e.getBoundingClientRect().height,scroll:document.documentElement.scrollWidth,viewport:innerWidth}))
    assert.ok(sizes.text<=sizes.available+1,JSON.stringify(sizes))
    assert.ok(sizes.scroll<=sizes.viewport,JSON.stringify(sizes))
    if (width===320) assert.ok(sizes.font<52,'Long word shrinks on narrow screens')
    await page.screenshot({path:screenshot(`word-ui-long-${width}.png`),fullPage:true})
  }
  await page.setViewportSize({width:390,height:844})
  await answer(false)
  if (reviewMode) {
    await answer(true)
    await answer(false)
  }
  // The first retry of w0 is wrong again; it must not show another pre-study card.
  let repeated = false
  while (await page.locator('.recognition-quiz').count()) {
    const q = await pendingQuestion()
    const wrongAgain = q.wordId==='w0' && !repeated
    if (wrongAgain) repeated=true
    await answer(!wrongAgain)
    assert.ok(attempts<75,'Group practice converges')
  }
  assert.equal(cards,1,'Only the first error of a new word opens a card')
  await matching(words.slice(0,reviewMode?3:11))
  await page.getByRole('heading',{name:'天连续学习！'}).waitFor()
  if (!reviewMode) {
    await page.getByRole('button',{name:'继续',exact:true}).click()
    await page.locator('.recognition-quiz').waitFor()
    while (await page.locator('.recognition-quiz').count()) await answer(true)
    await matching(words.slice(11),false)
    await page.getByRole('heading',{name:'已完成 2/2 组'}).waitFor()
  }
  assert.deepEqual(errors,[])
  const result = {result:'PASS',reviewMode,cards,attempts,hintBarRemoved:true,longWordWidths:[320,390,1440],matchingFeedback:true,matchingLeavesLearningStateUnchanged:true,
    recall:{choicesHiddenBeforeReveal:true,fourChoicesAfterReveal:true,revealWritesNothing:true,refreshResetsReveal:true,retryResetsReveal:true,correctAutoAdvanceResetsReveal:answer.autoAdvanceProbeDone},
    screenshots:['recall-mobile-hidden-initial.png','recall-mobile-revealed-initial.png','recall-desktop-hidden-initial.png','recall-desktop-revealed-initial.png',
      'recall-mobile-hidden-retry.png','recall-mobile-revealed-retry.png','recall-desktop-hidden-retry.png','recall-desktop-revealed-retry.png'].map(name=>`${screenshots}/${name}`)}
  fs.writeFileSync(screenshot('result.json'), `${JSON.stringify(result,null,2)}\n`)
  console.log(JSON.stringify(result))
} catch(error) {
  console.log({errors,text:await page.locator('body').innerText()})
  throw error
} finally {
  await browser.close()
  await server?.close()
}
