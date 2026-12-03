import { createRequire } from 'node:module'
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { toStudyKey } from '../src/utils/date.js'
import { wordExamples } from '../src/data/wordExamples.js'
import { initialWordDayProgress, observeWordDay } from '../src/lib/wordKnowledge.js'
import { applyBatchModel, applyGrowthChangesModel } from './word-batch-test-model.mjs'
const require = createRequire(import.meta.url)
const { chromium } = require(process.env.STUDY_PLAYWRIGHT_PATH || 'C:/Users/15899/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright')
const server = process.env.STUDY_PREVIEW_URL ? null : await (await import('vite')).createServer({server:{host:'127.0.0.1',port:0,hmr:false}})
if (server) await server.listen()
const base = process.env.STUDY_PREVIEW_URL || `http://127.0.0.1:${server.httpServer.address().port}`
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
  window.__answerSoundNotes = []
  const NativeAudioContext = window.AudioContext
  window.AudioContext = class extends NativeAudioContext {
    createOscillator() {
      const oscillator = super.createOscillator()
      const setFrequency = oscillator.frequency.setValueAtTime.bind(oscillator.frequency)
      oscillator.frequency.setValueAtTime = (frequency, time) => {
        window.__answerSoundNotes.push(frequency)
        return setFrequency(frequency, time)
      }
      return oscillator
    }
  }
  window.Audio = class {
    play() { const ended = this.onended; this.onplaying?.(); setTimeout(() => ended?.(), 25); return Promise.resolve() }
    pause() {}
    removeAttribute() {}
    load() {}
  }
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
    const spelling = document.querySelector('.recognition-word h1')?.textContent
    return groups.flatMap(group => group.questions).find(q => pending(q) && q.word.spelling === spelling)
  }, date)
}

async function savedProgress(wordId) {
  return page.evaluate(async ({date,wordId}) => (await (await import('/src/store/wordAnswerOutbox.js')).wordGrowth()).days[date]?.wordProgress?.[wordId], {date,wordId})
}
let corrections = 0, attempts = 0
async function answer(correct) {
  const q = await pendingQuestion()
  const before = await savedProgress(q.wordId)
  assert.equal(await page.locator('.word-today-progress').count(), 0, 'Entire hint bar is removed from the DOM')
  assert.equal(await page.getByText(/今日掌握估计|答错不减进度/).count(), 0, 'Hint text is absent')
  const beforeScore = before?.score ?? initialWordDayProgress(profile.data, q.wordId, date).score
  const reveal = page.locator('.word-recall-reveal')
  if (await reveal.count()) {
    await reveal.click()
    await page.locator('.meaning-options').waitFor()
  }
  const reducedMotion = corrections > 1
  await page.emulateMedia({ reducedMotion: reducedMotion ? 'reduce' : 'no-preference' })
  const optionSize = await page.locator('.meaning-option-text').first().evaluate(e => parseFloat(getComputedStyle(e).fontSize))
  const soundOffset = await page.evaluate(() => window.__answerSoundNotes.length)
  await page.evaluate(() => {
    window.__correctionTimeline = {}
    const observer = new MutationObserver(() => {
      const text = document.querySelector('.recognition-correction-text')
      const times = window.__correctionTimeline
      if (text && !times.started) {
        times.started = performance.now()
        const animation = text.getAnimations()[0]
        times.animated = !!animation
        if (animation) animation.finished.then(() => { times.finished = performance.now() })
        else times.finished = times.started
      }
      if (document.querySelector('.recognition-next')) {
        times.next = performance.now()
        observer.disconnect()
      }
      if (times.started && !text) {
        times.advanced = performance.now()
        observer.disconnect()
      }
    })
    observer.observe(document.body, { childList: true, subtree: true })
  })
  await page.locator('.meaning-options button').nth(correct ? q.correctIndex : (q.correctIndex + 1) % q.options.length).click()
  await page.locator('.recognition-correction').waitFor()
  assert.equal(await page.locator('.recognition-correction-text').innerText(), q.options[q.correctIndex])
  assert.equal(await page.locator('.meaning-options, .correct-answer-pop').count(), 0, 'Both results replace options with the centered meaning and adjacent icon')
  assert.equal(await page.locator(`.recognition-correction.${correct ? 'is-correct' : 'is-incorrect'} .recognition-result-icon`).count(), 1)
  const after = await savedProgress(q.wordId)
  assert.equal(after.attempts, (before?.attempts || 0) + 1, 'One click creates exactly one observation')
  const notes = await page.evaluate(offset => window.__answerSoundNotes.slice(offset), soundOffset)
  assert.deepEqual(notes, correct ? [659.25, 880] : [330, 220], 'Each answer plays its matching sound exactly once')
  if (correct) {
    await page.locator('.recognition-correction-text').evaluate(async e => { await Promise.all(e.getAnimations().map(a => a.finished)) })
    const layout = await page.locator('.recognition-result').evaluate(e => {
      const rect = e.getBoundingClientRect(), text = e.querySelector('.recognition-correction-text').getBoundingClientRect(), icon = e.querySelector('svg').getBoundingClientRect()
      return { center: (text.left + icon.right) / 2, target: (rect.left + rect.right) / 2, gap: icon.left - text.right }
    })
    assert.ok(Math.abs(layout.center - layout.target) < 2, JSON.stringify(layout))
    assert.ok(layout.gap >= 10, 'Tick sits beside the meaning')
    if (!answer.correctScreenshot) {
      answer.correctScreenshot = true
      await page.screenshot({ path: '.tmp/word-correction/correct-390.png', fullPage: true })
    }
    await page.locator('.recognition-correction').waitFor({ state: 'detached' })
    const times = await page.evaluate(() => window.__correctionTimeline)
    assert.equal(times.animated, !reducedMotion)
    assert.ok(times.advanced - times.finished >= 480, `Correct feedback remains for 0.5s after animation: ${JSON.stringify(times)}`)
  } else {
    corrections++
    const meaning = page.locator('.recognition-correction-text')
    await meaning.waitFor()
    assert.equal(await meaning.innerText(), q.options[q.correctIndex])
    assert.equal(await page.locator('.meaning-options, .answer-feedback, .word-prestudy').count(), 0, 'Wrong answer leaves only the plain meaning and next action')
    assert.equal(await page.getByText('一起记住这个词：').count(), 0)
    assert.equal(await page.locator('.recognition-next').count(), 0, 'Next button is absent during the transition and reading delay')
    await page.locator('.recognition-next').waitFor()
    const times = await page.evaluate(() => window.__correctionTimeline)
    assert.equal(times.animated, !reducedMotion, 'Reduced motion skips the movement')
    assert.ok(times.next - times.finished >= 480, `Next appears 0.5s after animation: ${JSON.stringify(times)}`)
    assert.equal(await page.locator('.recognition-word h1').innerText(), q.word.spelling, 'Wrong answer stays on the current word')
    assert.equal(after.score, beforeScore, 'Errors preserve existing progress rules')
    const layout = await meaning.evaluate(e => {
      const style = getComputedStyle(e), word = document.querySelector('.recognition-word').getBoundingClientRect()
      return { font: parseFloat(style.fontSize), border: style.borderWidth, top: e.getBoundingClientRect().top, wordBottom: word.bottom }
    })
    assert.ok(layout.font > optionSize, 'Correct meaning is larger than an option')
    assert.equal(layout.border, '0px', 'Correct meaning has no border')
    assert.ok(layout.top >= layout.wordBottom, 'Correct meaning sits beneath the word')
    if (corrections === 1) {
      await mkdir('.tmp/word-correction', { recursive: true })
      for (const width of [320, 390, 1440]) {
        await page.setViewportSize({ width, height: 844 })
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
        await page.screenshot({ path: `.tmp/word-correction/${reviewMode ? 'review' : 'new'}-${width}.png`, fullPage: true })
      }
      await page.setViewportSize({ width: 390, height: 844 })
      await page.waitForTimeout(600)
      assert.equal(await page.locator('.recognition-word h1').innerText(), q.word.spelling, 'Waiting never automatically advances a wrong answer')
    }
    await page.locator('.recognition-next').click()
  }
  await page.locator('.word-recall-reveal, .word-matching').first().waitFor()
  assert.equal(await page.locator('.recognition-correction, .recognition-next').count(), 0, 'Next question resets all correction state')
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
  await matchingRound(expected, testWrong)
}

async function matchingRound(expected, testWrong) {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  const game = page.locator('.word-matching')
  await game.waitFor()
  const snapshot = await learningSnapshot()
  const left = game.getByRole('group',{name:'英文单词'})
  const right = game.getByRole('group',{name:'中文意思'})
  assert.equal(await left.getByRole('button').count(), expected.length)
  assert.equal(await right.getByRole('button').count(), expected.length)
  assert.equal(await game.locator('.word-matching-continue').count(),0,'Continue appears only after all pairs')
  for (const column of [left, right]) {
    assert.equal(await column.evaluate(e=>e.scrollHeight>e.clientHeight),false,'All pairs fit without column scrolling')
  }
  const wrong = testWrong && expected.length > 1 && expected[0].chinese !== expected[1].chinese
  for (const [n, word] of expected.entries()) {
    // Select the Chinese side first too, so either selection order works.
    const target = wrong && n < 2 ? expected[1 - n] : word
    await right.getByRole('button',{name:target.chinese,exact:true}).and(right.locator('button:not(.paired)')).first().click()
    await left.getByRole('button',{name:word.spelling,exact:true}).click()
    assert.equal(await game.locator('.pair-correct, .pair-wrong').count(),0,'All choices remain ungraded until submission')
  }
  await game.locator('.word-matching-submit').click()
  if (wrong) {
    assert.equal(await game.locator('.pair-wrong').count(),4)
    await page.screenshot({path:'docs/preview/word-ui-matching-wrong.png',fullPage:true})
    await game.locator('.word-matching-retry').click()
    assert.equal(await left.getByRole('button').count(),2,'Only incorrect pairs return')
    for (const word of expected.slice(0,2)) {
      await left.getByRole('button',{name:word.spelling,exact:true}).click()
      await right.getByRole('button',{name:word.chinese,exact:true}).first().click()
    }
    await game.locator('.word-matching-submit').click()
  }
  await game.getByText('✓ 全部配对正确！',{exact:true}).waitFor()
  assert.equal(await learningSnapshot(),snapshot,'Matching makes no changes to scheduling, progress or observations')
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
  await page.screenshot({path:`docs/preview/word-ui-matching-complete-${expected.length}.png`,fullPage:true})
  await game.locator('.word-matching-continue').click()
}

try {
  await page.goto(`${base}/word-local-test`)
  await page.locator('.word-plan-start').click()
  await page.locator('.word-recall-reveal').waitFor()
  for (const width of [320,390,1440]) {
    await page.setViewportSize({width,height:900})
    await page.waitForTimeout(100)
    const sizes = await page.locator('.recognition-word h1').evaluate(e=>({available:e.clientWidth,text:e.firstElementChild.getBoundingClientRect().width,font:parseFloat(getComputedStyle(e).fontSize),lineHeight:e.getBoundingClientRect().height,scroll:document.documentElement.scrollWidth,viewport:innerWidth}))
    assert.ok(sizes.text<=sizes.available+1,JSON.stringify(sizes))
    assert.ok(sizes.scroll<=sizes.viewport,JSON.stringify(sizes))
    if (width===320) assert.ok(sizes.font<52,'Long word shrinks on narrow screens')
    await page.screenshot({path:`docs/preview/word-ui-long-${width}.png`,fullPage:true})
  }
  await page.setViewportSize({width:390,height:844})
  await answer(false)
  if (reviewMode) {
    await answer(true)
    await answer(false)
  }
  // The retry of w0 is wrong again; it uses the same correction with reduced motion.
  let repeated = false
  while (await page.locator('.word-recall-reveal, .meaning-options').count()) {
    const q = await pendingQuestion()
    const wrongAgain = q.wordId==='w0' && !repeated
    if (wrongAgain) repeated=true
    await answer(!wrongAgain)
    assert.ok(attempts<75,'Group practice converges')
  }
  assert.equal(corrections,reviewMode ? 3 : 2,'New, review and repeated errors all use the correction transition')
  if (!reviewMode) {
    for (const word of words.slice(5,11)) assert.equal((await savedProgress(word.id))?.attempts || 0,0,'The next six have not been studied before the first matching round')
  }
  await matching(words.slice(0,reviewMode?3:5))
  if (!reviewMode) {
    await page.locator('.word-recall-reveal').waitFor()
    assert.equal(await page.locator('.recognition-word h1').innerText(),words[5].spelling,'First matching returns to studying the next six')
    await page.locator('.studio-header button').first().click()
    await page.locator('.word-plan-start').click()
    await page.locator('.word-recall-reveal').waitFor()
    assert.equal(await page.locator('.recognition-word h1').innerText(),words[5].spelling,'Reopening resumes the next six without repeating the first matching')
    while (await page.locator('.word-recall-reveal, .meaning-options').count()) await answer(true)
    await matching(words.slice(5,11),false)
  }
  await page.getByRole('heading',{name:'天连续学习！'}).waitFor()
  if (!reviewMode) {
    await page.getByRole('button',{name:'继续',exact:true}).click()
    await page.locator('.word-recall-reveal').waitFor()
    while (await page.locator('.word-recall-reveal, .meaning-options').count()) await answer(true)
    await matching(words.slice(11),false)
    await page.getByRole('heading',{name:'已完成 2/2 组'}).waitFor()
  }
  assert.deepEqual(errors,[])
  console.log(JSON.stringify({result:'PASS',reviewMode,corrections,attempts,correctAndWrongTransitions:true,distinctAnswerSounds:true,feedbackDelayMs:500,hintBarRemoved:true,longWordWidths:[320,390,1440],matchingFeedback:true,matchingLeavesLearningStateUnchanged:true}))
} catch(error) {
  console.log({errors,text:await page.locator('body').innerText()})
  throw error
} finally {
  await browser.close()
  await server?.close()
}
