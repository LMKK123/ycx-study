import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { runInNewContext } from 'node:vm'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { transformWithEsbuild } from 'vite'
import * as dateUtils from '../src/utils/date.js'
import { makeWordPlan, planProgress, canRetryWord, spellingMatches, selectExerciseRound } from '../src/lib/learningPlan.js'
import { drawCollectible, QUALITIES, COLLECTIBLES } from '../src/data/collectibles.js'
const words = n => Array.from({length:n},(_,i)=>({id:`n${i}`}))
const due = n => Array.from({length:n},(_,i)=>({id:`r${i}`}))
const normal=makeWordPlan(words(100),due(40))
assert.equal(normal.ids.length,55);assert.equal(normal.newIds.length,15)
assert.equal(makeWordPlan(words(100),due(70)).newIds.length,0)
assert.equal(makeWordPlan(words(100),due(120)).newIds.length,0)
assert.equal(makeWordPlan(words(100),[]).ids.length,15)
assert.equal(new Set(normal.ids).size,55)
assert.equal(planProgress(normal,['r1','r1','r2']).completed,2)
assert.equal(planProgress({ids:[]},[]).complete,false)
const a=(correct)=>({wordId:'x',selectedIndex:0,isCorrect:correct})
assert.equal(canRetryWord([a(false)],'x'),true)
assert.equal(canRetryWord([a(false),a(false),a(false)],'x'),false)
assert.equal(canRetryWord([a(false),a(true)],'x'),false)
assert(spellingMatches(' Post   office ','post office'))
assert(!spellingMatches('musuem','museum'))
assert(!spellingMatches('museums','museum'))
assert(spellingMatches('don’t',"don't"))
assert.equal(QUALITIES.reduce((n,q)=>n+q.probability,0),100)
for(const [value,quality] of [[0,'white'],[.4999,'white'],[.5,'green'],[.78,'blue'],[.93,'gold'],[.99,'red'],[.9999,'red']]) {
  let calls=0;assert.equal(drawCollectible(()=>calls++===0?value:0).quality,quality)
}
for(const quality of QUALITIES) assert(COLLECTIBLES.some(item=>item.quality===quality.id))
assert.equal(new Set(COLLECTIBLES.map(item=>item.id)).size,COLLECTIBLES.length)
assert.equal(selectExerciseRound(Array.from({length:12},()=>({stem:'short'}))).length,5)
assert.equal(selectExerciseRound(Array.from({length:12},()=>({stem:'long'.repeat(60)}))).length,2)
console.log('Upgrade logic: 55-word capacity, backlog, distinct progress, bounded retries, spelling and probability boundaries passed.')

// Render the home components in memory, without a browser, server, or live data.
const source = await readFile(new URL('../src/components/DailyHome.jsx', import.meta.url), 'utf8')
const { code } = await transformWithEsbuild(source, 'DailyHome.jsx', { jsx: 'automatic', format: 'cjs', sourcemap: false })
const require = createRequire(import.meta.url)
const componentModule = { exports: {} }
const mocks = {
  './DateSelector': () => null,
  './TaskItem': () => null,
  './CloudSyncStatus': () => null,
  './AccountSwitcher': () => null,
  './ClassmateSidebar': () => null,
  '../hooks/useStudyRoom': () => ({}),
  '../store/dailyLearning': {},
  '../store/growth': { REWARDS: [], getStorageMode: () => 'local' },
  '../utils/date': dateUtils
}
runInNewContext(code, {
  module: componentModule,
  exports: componentModule.exports,
  require: name => {
    if (name === 'react' || name === 'react/jsx-runtime') return require(name)
    if (Object.hasOwn(mocks, name)) return mocks[name]
    throw new Error(`Unexpected home test import: ${name}`)
  }
})
const { default: DailyHome, LearningEntry } = componentModule.exports
const entryModule = { id: 'words', number: '01', title: '单词认读', label: 'VOCABULARY', kind: '每天的积累', description: '新词与复习', detail: '每词两遍', verb: '认读', action: () => {} }
const entryProps = { module: entryModule, isToday: true, pending: false }
const renderEntry = props => renderToStaticMarkup(createElement(LearningEntry, { ...entryProps, ...props }))
const activeStats = { required: true, progress: { total: 55, completed: 11, complete: false } }
const activeEntry = renderEntry({ stats: activeStats })
assert.match(activeEntry, /data-state="ready"/)
assert.match(activeEntry, /继续认读/)
assert.match(activeEntry, /width:20%/)
assert.match(activeEntry, /aria-labelledby="study-title-words study-action-words"/)
assert.match(activeEntry, /aria-describedby="study-description-words study-status-words"/)
assert.equal(LearningEntry({ ...entryProps, stats: activeStats }).props.onClick, entryModule.action)
const loadingEntry = renderEntry({ pending: true, stats: activeStats })
assert.match(loadingEntry, /aria-busy="true"/)
assert.match(loadingEntry, /开始今日份的学习吧！/)
assert.doesNotMatch(loadingEntry, /正在读取学习进度/)
assert.doesNotMatch(loadingEntry, /study-entry-count|study-entry-progress|继续认读/)
const loadedEntry = renderEntry({ stats: { progress: { total: 55, completed: 0, complete: false } } })
assert.match(loadedEntry, /study-entry-count"><b>0<\/b><span>\/ 55 个/)
assert.doesNotMatch(loadedEntry, /开始今日份的学习吧！/)
const emptyEntry = renderEntry({ stats: { progress: { total: 0, completed: 0 } } })
assert.match(emptyEntry, /按自己的节奏来/)
assert.doesNotMatch(emptyEntry, /study-entry-progress|NaN|Infinity/)
const errorEntry = renderEntry({ stats: { ...activeStats, error: 'offline' } })
assert.match(errorEntry, /data-state="error"/)
assert.match(errorEntry, /重新进入/)
assert.doesNotMatch(errorEntry, /study-entry-count|study-entry-progress/)
assert.match(renderEntry({ error: 'offline' }), /data-state="error"/)
const doneEntry = renderEntry({ module: { ...entryModule, id: 'exercises', title: '每日练习', verb: '练习' }, stats: { progress: { total: 16, completed: 16, complete: true } } })
assert.match(doneEntry, /今日已完成所有练习 ✓/)
assert.match(doneEntry, /再次进入/)
assert.match(doneEntry, /width:100%/)
assert.match(renderEntry({ stats: { progress: { total: 1, completed: 2 } } }), /width:100%/)
for (const id of ['words', 'exercises', 'course']) {
  const historicalEntry = renderEntry({ module: { ...entryModule, id }, stats: activeStats, isToday: false })
  assert.match(historicalEntry, /disabled=""/)
  assert.match(historicalEntry, /仅限当天学习/)
}
const today = new Date()
const homeProps = { username: 'Learner', selectedDate: today, today, dateKey: dateUtils.toStudyKey(), tasks: [], loading: true }
const home = renderToStaticMarkup(createElement(DailyHome, homeProps))
assert.equal((home.match(/class="study-entry study-entry--/g) || []).length, 3)
assert.ok(home.indexOf('learning-desk-grid') < home.indexOf('daily-task-panel'))
assert.doesNotMatch(home, /learning-shortcut|quick-learning|回到今天/)
const history = renderToStaticMarkup(createElement(DailyHome, { ...homeProps, dateKey: '2020-01-01', selectedDate: new Date(2020, 0, 1) }))
assert.match(history, /回到今天/)
assert.equal((history.match(/仅限当天学习/g) || []).length, 2)
console.log('Home rendering: three entries, progress, loading, empty, error, completion, history and action wiring passed without a preview.')
