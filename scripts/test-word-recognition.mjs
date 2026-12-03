import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { runInNewContext } from 'node:vm'
import { transformWithEsbuild } from 'vite'
import { buildRecognitionChoice, isCloze, RECOGNITION_NONE_OPTION } from '../src/lib/twoPassWords.js'
import * as practice from '../src/lib/dailyWordPractice.js'
import * as knowledge from '../src/lib/wordKnowledge.js'
import * as memory from '../src/lib/wordMemory.js'
import * as learningPlan from '../src/lib/learningPlan.js'
import { createCloudbaseRpc } from '../src/lib/cloudbaseRpc.js'

const date = '2026-10-17'
const word = { id: 'w', spelling: 'ocean', chinese: '海洋' }
const choice = buildRecognitionChoice(word, [word], 'stable')
assert.equal(choice.options.length, 4, 'Single-word groups still have four Chinese options')
assert.equal(new Set(choice.options).size, 4)
assert.equal(choice.options[choice.correctIndex], choice.noneIsCorrect ? RECOGNITION_NONE_OPTION : word.chinese)
assert.ok(choice.options.includes(RECOGNITION_NONE_OPTION))
assert.deepEqual(choice, buildRecognitionChoice(word, [word], 'stable'))
assert.ok(choice.options.every(text => /[\u3400-\u9fff]/.test(text)))

const group = [word, ...['河流', '山峰', '森林', '天空', '草地'].map((chinese, n) => ({ id: `g-${n}`, chinese }))]
const meanings = new Set(group.map(w => w.chinese))
const nonePositions = new Set(), answerPositions = new Set()
let noneCount = 0
for (let n = 0; n < 2000; n++) {
  const generated = buildRecognitionChoice(word, [...group, { id: 'same', chinese: '海洋；大海' }, { id: 'duplicate', chinese: '河流' }], `question-${n}`)
  assert.equal(generated.options.length, 4)
  assert.equal(new Set(generated.options).size, 4)
  assert.ok(generated.options.every(text => text === RECOGNITION_NONE_OPTION || meanings.has(text)), 'Use only this group when it has enough distinct meanings')
  assert.equal(generated.options.includes(word.chinese), !generated.noneIsCorrect)
  assert.equal(generated.options[generated.correctIndex], generated.noneIsCorrect ? RECOGNITION_NONE_OPTION : word.chinese)
  nonePositions.add(generated.options.indexOf(RECOGNITION_NONE_OPTION))
  answerPositions.add(generated.correctIndex)
  if (generated.noneIsCorrect) noneCount++
}
assert.equal(nonePositions.size, 4, 'None can occupy every option position')
assert.equal(answerPositions.size, 4)
assert.ok(noneCount > 220 && noneCount < 380, 'None is sometimes the correct answer (about 15%)')
for (const pool of [[], [word], [word, { chinese: ' 海洋 ' }, { chinese: '海洋；大海' }]]) {
  const generated = buildRecognitionChoice(word, pool, 'short-group')
  assert.equal(generated.options.length, 4)
  assert.equal(new Set(generated.options).size, 4)
  assert.ok(!generated.options.includes('海洋；大海'))
}
const retrySession = { id: 'group', questions: group.map((word, position) => ({ id: `q-${position}`, wordId: word.id, word, position, selectedIndex: 0 })) }
const retried = practice.appendGroupRetries(retrySession, {}, [word.id])
assert.deepEqual(retried.questions.at(-1).options, buildRecognitionChoice(word, group, retried.questions.at(-1).id).options, 'Round retries still draw from the whole daily group')

let progress = knowledge.initialWordDayProgress({ days: {} }, word.id, date)
for (let n = 0; n < 4; n++) progress = knowledge.observeWordDay(progress, true, false)
assert.equal(progress.passed, true, 'Recognition alone can pass without a sentence probe')
assert.equal(progress.secondSeen, false)

async function moduleWithMocks(file, mocks) {
  const { code } = await transformWithEsbuild(await readFile(new URL(file, import.meta.url), 'utf8'), file, { format: 'cjs' })
  const module = { exports: {} }
  runInNewContext(code, { module, exports: module.exports, crypto: globalThis.crypto, require: name => {
    assert.ok(Object.hasOwn(mocks, name), `Unexpected import ${name}`)
    return mocks[name]
  } })
  return module.exports
}
const first = { id: 'question-w', wordId: word.id, word, position: 0, sessionId: 's', ...choice }
const sentence = { ...first, id: 'cloze-s-w', position: 1 }
const retry = { ...sentence, id: 'cloze-retry-s-w-2', position: 2, isGroupRetry: true }
const state = { days: { [date]: { wordAnswers: {
  [first.id]: { selectedIndex: choice.correctIndex, isCorrect: true, answeredAt: `${date}T02:00:00Z` },
  [sentence.id]: { selectedIndex: 0, isCorrect: true, answeredAt: `${date}T02:00:10Z` }
}, wordRetryQuestions: { [retry.id]: retry } } } }
const store = await moduleWithMocks('../src/store/twoPassWords.js', {
  '../lib/auth': { requireCurrentUser: () => 'test' }, './growth': {},
  '../lib/twoPassWords': { isCloze }, '../utils/date': {},
  '../lib/dailyWordPractice': practice, '../lib/wordKnowledge': knowledge,
  '../lib/learningPlan': learningPlan,
  './wordAnswerOutbox': { wordGrowth: async () => structuredClone(state), cacheWordGroup: () => {} }
  , './wordMemory': { loadWordMemoryBaselines: async () => ({}) }, '../lib/wordMemory': memory
})
const original = { id: 's', date, questions: [first, sentence, retry] }
const hydrated = await store.hydrateTwoPassSession(original)
assert.ok(hydrated.questions.every(q => !isCloze(q)))
assert.equal(hydrated.questions.at(-1).id.startsWith('recognition-retry-'), true)
assert.equal(hydrated.questions.at(-1).position, 3, 'Do not reuse positions occupied by removed legacy questions')
assert.equal(hydrated.practiceState.days[date].wordProgress.w.score.toFixed(1), '80.0')
assert.equal(hydrated.historicalQuestions.length, 2)
const reopened = await store.hydrateTwoPassSession(hydrated)
assert.equal(reopened.practiceState.days[date].wordProgress.w.score.toFixed(1), '80.0', 'Refresh preserves answered sentence evidence')
assert.equal(reopened.questions.at(-1).id, hydrated.questions.at(-1).id)

// Reopen a group saved before the option change, from either local cache or
// cloud rows. Only pending questions are regenerated; answers keep their snapshot.
let migrationState = { days: { [date]: {} } }
const migrationStore = await moduleWithMocks('../src/store/twoPassWords.js', {
  '../lib/auth': { requireCurrentUser: () => 'test' }, './growth': {},
  '../lib/twoPassWords': { isCloze }, '../utils/date': {},
  '../lib/dailyWordPractice': practice, '../lib/wordKnowledge': knowledge,
  '../lib/learningPlan': learningPlan,
  './wordAnswerOutbox': { wordGrowth: async () => structuredClone(migrationState), cacheWordGroup: async () => {} },
  './wordMemory': { loadWordMemoryBaselines: async () => ({}) }, '../lib/wordMemory': memory
})
const oldGroup = { id: 'saved-group', date, questions: group.map((word, position) => ({
  id: `saved-${word.id}`, sessionId: 'saved-group', wordId: word.id, word, position,
  options: [word.chinese, '旧干扰一', '旧干扰二', '旧干扰三'], correctIndex: 0,
  selectedIndex: position === 1 ? 0 : null, isCorrect: position === 1 ? true : null
})) }
oldGroup.questions.push({ ...oldGroup.questions[0], id: 'recognition-retry-saved-w', position: group.length, isGroupRetry: true })
const upgraded = await migrationStore.hydrateTwoPassSession(oldGroup)
assert.deepEqual(upgraded.questions[1].options, oldGroup.questions[1].options, 'Historical choices remain intact')
for (const q of upgraded.questions.filter(q => q.selectedIndex == null)) {
  assert.ok(q.options.includes(RECOGNITION_NONE_OPTION), 'Previously saved initial and retry questions use new choices')
  assert.ok(q.options.every(text => text === RECOGNITION_NONE_OPTION || meanings.has(text)))
}
assert.deepEqual((await migrationStore.hydrateTwoPassSession(upgraded)).questions.map(q => q.options), upgraded.questions.map(q => q.options), 'Refresh preserves pending option order')
const migratedQuestion = upgraded.questions[0]
practice.applyDailyWordAnswer(upgraded.practiceState, {
  practiceVersion: knowledge.WORD_KNOWLEDGE_VERSION, date, user: 'test', mode: 'learn',
  question: migratedQuestion, previousQuestions: upgraded.questions,
  firstQuestionId: migratedQuestion.id, firstAnswer: migratedQuestion,
  selectedIndex: migratedQuestion.correctIndex, answeredAt: `${date}T03:00:00Z`
})
migrationState = upgraded.practiceState
assert.deepEqual(migrationState.days[date].wordChoices[migratedQuestion.id].options, migratedQuestion.options)
const fromCloud = await migrationStore.hydrateTwoPassSession(oldGroup)
assert.deepEqual(fromCloud.questions[0].options, migratedQuestion.options, 'Saved answer restores actual displayed choices over stale cloud rows')
assert.equal(fromCloud.questions[0].selectedIndex, migratedQuestion.correctIndex)
assert.equal(fromCloud.questions[0].isCorrect, true)

for (const code of ['22023', 'DATABASE_22023']) for (const [message, questions, fallsBack] of [
  ['Both probes are required for each word', [first], true],
  ['Invalid questions', [first], true],
  ['Word missing, inactive or not owned by learner', [first], false],
  ['Invalid questions', [first, { ...first, id: 'other' }], false]
]) {
  const rpc = createCloudbaseRpc('test', 'test', async () => new Response(JSON.stringify({ code, message, requestId: 'test-request' }), { status: 400 }))
  const loading = await moduleWithMocks('../src/store/wordLoading.js', {
    '../lib/cloudbase': {}, '../lib/auth': { isAdminActing: () => false },
    './growth': { runGrowthOperation: rpc }
  })
  const operation = loading.createDailyWordGroup(date, 0, ['w'], questions)
  if (fallsBack) assert.equal(await operation, null)
  else await assert.rejects(operation, error => error.message === message)
}

// Exercise the real group creation path, including adapter -> legacy RPC
// rejection -> table inserts -> saved plan -> hydrated recognition session.
for (const [size, groupIndex, legacyNone = false] of [[1, 0], [11, 0], [11, 5], [1, 0, true]]) {
  const words = Array.from({ length: groupIndex * 11 + size }, (_, n) => ({ id: `word-${n}`, spelling: `custom-${n}`, chinese: `词义${n}` }))
  const plan = groupIndex > 4
    ? { ids: words.map(w => w.id), newIds: words.slice(11).map(w => w.id), groups: Array(5).fill('legacy-started'), target: 55,
      policy: learningPlan.GROUPED_WORD_PLAN_POLICY, settingsKey: '5:1' }
    : learningPlan.makeWordPlan(words, [])
  const saved = { days: { [date]: { wordPlan: plan } }, ...(groupIndex > 4 ? { wordPlanSettings: { newGroups: 5, reviewGroups: 1 } } : {}) }
  const rows = { word_quiz_sessions: [], word_quiz_questions: [] }
  let rpcCalls = 0
  const rpc = createCloudbaseRpc('test', 'test', async (url, options) => {
    rpcCalls++
    assert.ok(url.endsWith('/start_daily_word_group'))
    const args = JSON.parse(options.body)
    assert.equal(args.p_questions.length, size)
    assert.ok(args.p_questions.every(q => !isCloze(q)))
    if (legacyNone) {
      const question = args.p_questions[0]
      if (rpcCalls === 1) {
        assert.equal(question.options[question.correct_option], RECOGNITION_NONE_OPTION)
        return new Response(JSON.stringify({ code: 'DATABASE_22023', message: 'Word missing, inactive or not owned by learner' }), { status: 400 })
      }
      assert.equal(question.options[question.correct_option], words[0].chinese)
      saved.days[date].wordPlan.groups[0] = question.session_id
      return new Response(JSON.stringify({ session: { id: question.session_id, date, status: 'open', memoryStates: {}, questions: [{
        id: question.id, sessionId: question.session_id, wordId: question.word_id, word: words[0],
        position: 0, options: question.options, correctIndex: question.correct_option, selectedIndex: null
      }] } }), { status: 200 })
    }
    return new Response(JSON.stringify({ code: 'DATABASE_22023', message: size === 1 ? 'Invalid questions' : 'Both probes are required for each word' }), { status: 400 })
  })
  const auth = { requireCurrentUser: () => 'test', getCurrentUser: () => 'test', isAdminActing: () => false }
  const growth = { updateGrowth: async change => ({ result: change(saved) }), runGrowthOperation: rpc }
  const loading = await moduleWithMocks('../src/store/wordLoading.js', { '../lib/cloudbase': {}, '../lib/auth': auth, './growth': growth })
  const outbox = { wordGrowth: async () => saved, localWordGrowth: () => saved, cacheWordGroup: async () => {}, cacheWordDay: async () => {}, cachedWordGroup: () => null, cachedWordDay: () => null, kickWordSync: () => {} }
  const hydrate = await moduleWithMocks('../src/store/twoPassWords.js', {
    '../lib/auth': auth, './growth': growth, '../lib/twoPassWords': { isCloze }, '../utils/date': {},
    '../lib/dailyWordPractice': practice, '../lib/wordKnowledge': knowledge, './wordAnswerOutbox': outbox,
    '../lib/learningPlan': learningPlan,
    './wordMemory': { loadWordMemoryBaselines: async () => ({}) }, '../lib/wordMemory': memory
  })
  const daily = await moduleWithMocks('../src/store/dailyLearning.js', {
    '../lib/cloudbase': { database: { from: table => {
      if (table === 'learner_word_states') return { select: () => ({ eq: () => ({ in: async () => ({ data: [], error: null }) }) }) }
      return { insert: async value => { rows[table].push(...(Array.isArray(value) ? value : [value])); return { error: null } } }
    } } },
    '../lib/auth': auth, '../lib/learningPlan': learningPlan, './growth': growth, '../utils/date': { toStudyKey: () => date },
    './words': {
      getWordPlanCandidates: async () => ({ words, newQueue: words, reviewQueue: [], logs: [] }),
      getWordSession: async id => ({ id, date, questions: rows.word_quiz_questions.filter(q => q.session_id === id).map(q => ({
        id: q.id, sessionId: id, wordId: q.word_id, position: q.position, options: q.options, correctIndex: q.correct_option,
        word: words.find(w => w.id === q.word_id)
      })) })
    },
    './exercises': {}, '../lib/exerciseKnowledge': {}, '../lib/exerciseSchedule': {}, './courseWords': {}, './twoPassWords': hydrate,
    '../lib/twoPassWords': { buildRecognitionChoice: legacyNone
      ? () => ({ options: [RECOGNITION_NONE_OPTION, '河流', '山峰', '森林'], correctIndex: 0 })
      : buildRecognitionChoice, RECOGNITION_NONE_OPTION }, '../lib/dailyWordPractice': practice,
    './wordAnswerOutbox': outbox, './wordLoading': loading,
    '../lib/sketchPlanStrategy': { normalizeWordStudyMode: mode => mode, WORD_STUDY_MODES: { LEGACY: 'LEGACY' } }
  })
  const session = await daily.startWordGroup(date, groupIndex)
  assert.equal(session.questions.length, size)
  if (legacyNone) {
    assert.equal(rpcCalls, 2, 'Legacy validation retries with the real meaning')
    assert.equal(rows.word_quiz_sessions.length, 0, 'Compatible retry keeps atomic group creation')
    assert.equal(saved.days[date].wordPlan.groups[0], session.id)
    continue
  }
  assert.equal(rows.word_quiz_sessions.length, 1)
  assert.equal(saved.days[date].wordPlan.groups[groupIndex], session.id)
  assert.ok(session.questions.every(q => !isCloze(q) && q.options.length === 4))
  const groupMeanings = new Set(words.slice(groupIndex * 11, groupIndex * 11 + size).map(w => w.chinese))
  for (const q of session.questions) {
    assert.ok(q.options.includes(RECOGNITION_NONE_OPTION))
    assert.equal(q.options[q.correctIndex], q.options.includes(q.word.chinese) ? q.word.chinese : RECOGNITION_NONE_OPTION)
    if (size >= 4) assert.ok(q.options.every(text => text === RECOGNITION_NONE_OPTION || groupMeanings.has(text)), 'Group creation excludes other daily groups')
  }
  assert.equal(rpcCalls, groupIndex > 4 ? 0 : 1)
  if (groupIndex <= 4) assert.equal(loading.canPrefetchWordGroups(), false, 'Do not repeat the incompatible RPC during this page session')
  const reopened = await daily.startWordGroup(date, groupIndex)
  assert.equal(reopened.id, session.id)
  assert.equal(rows.word_quiz_sessions.length, 1, 'Reopening reuses the saved fallback group')
  assert.equal(rpcCalls, groupIndex > 4 ? 0 : 1)
}

for (const [raw, expected] of [['DATABASE_28000', '28000'], ['DATABASE_40001', '40001'], ['DATABASE_42883', '42883'], ['PGRST202', 'PGRST202'], ['DATABASE_CONNECTION_ERROR', 'DATABASE_CONNECTION_ERROR']]) {
  const rpc = createCloudbaseRpc('test', 'test', async () => new Response(JSON.stringify({ code: raw, message: 'test', requestId: 'trace' }), { status: 400 }))
  const response = await rpc('test')
  assert.equal(response.error.code, expected)
  assert.equal(response.error.requestId, 'trace')
}
console.log('Recognition passed: group-only distractors, shuffled none option and grading, short-group fallback, retries, legacy evidence, refresh, and single/11-word group creation.')
