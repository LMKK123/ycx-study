import assert from 'node:assert/strict'
import { readFile, writeFile, mkdir, cp, readdir } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { resolve, extname } from 'node:path'
import { build, transform } from 'esbuild'
import { fetch, EnvHttpProxyAgent } from 'undici'
import { protectHtml } from './security-policy.mjs'
const require = createRequire(import.meta.url), { parse } = require('@babel/parser')
const traverse = require('@babel/traverse').default, generate = require('@babel/generator').default
const sha = value => createHash('sha256').update(value).digest('hex')
const old = JSON.parse(await readFile('.tmp/exercise-progress-release/manifest.json', 'utf8'))
const root = '.tmp/exercise-recording-release'
await mkdir(root, { recursive: true })
const response = await fetch(old.host + '/study/index.html?recording-baseline=' + Date.now(), { dispatcher: new EnvHttpProxyAgent(), signal: AbortSignal.timeout(30000) })
assert(response.ok)
const live = await response.text()
assert.equal(sha(live), old.htmlSha256, 'Live version changed; reassess baseline before publishing')
await writeFile(root + '/previous-index.html', live)
const sources = new Map()
for (const file of old.files) {
  const bytes = await readFile(old.release + '/' + file.key)
  assert.equal(sha(bytes), file.sha256, file.key)
  sources.set(file.key, bytes)
}
function extract(source, name) {
  const node = parse(source, { sourceType: 'module', plugins: ['jsx'] }).program.body.map(n => n.declaration || n).find(n => n.type === 'FunctionDeclaration' && n.id.name === name)
  assert(node, name)
  return source.slice(node.start, node.end)
}
function replaceFunction(source, name, code) {
  const node = parse(source, { sourceType: 'module' }).program.body.find(n => n.type === 'FunctionDeclaration' && n.id.name === name)
  assert(node, name)
  return source.slice(0, node.start) + code + source.slice(node.end)
}
async function bind(source, names) {
  const declarations = new Set(parse(source, { sourceType: 'module' }).program.body.filter(n => n.type === 'FunctionDeclaration').map(n => n.id.name))
  const ast = parse('let ' + Object.keys(names).filter(n => !declarations.has(n)).join(',') + ';\n' + source, { sourceType: 'module' })
  traverse(ast, { Program(path) { for (const [from, to] of Object.entries(names)) path.scope.rename(from, to) } })
  ast.program.body.shift()
  return (await transform(generate(ast).code, { minifyWhitespace: true, minifySyntax: true, target: 'es2022' })).code
}
const model = await build({ stdin: { contents: `export * from './src/lib/exerciseTypes.js';export {validateExerciseRows,validateDailyExercisePackage} from './src/lib/exerciseImport.js'`, resolveDir: process.cwd() }, bundle: true, write: false, minify: true, format: 'esm', target: 'es2022' })
sources.set('assets/exercise-recording-model.js', Buffer.from(model.outputFiles[0].contents))
// Patch the shared type model in place so old daily-plan readers decode recording
// questions too. Keep all word sync and large-profile code from the live version.
let outbox = sources.get('assets/wordAnswerOutbox-DY-6BiLI.js').toString()
for (const [symbol, name] of Object.entries({ kr: 'normalizeExerciseType', Gr: 'exerciseCorrectText', Nr: 'evaluateExerciseAnswer', $r: 'encodeExerciseContent', jr: 'decodeExerciseContent' })) {
  outbox = replaceFunction(outbox, symbol, `function ${symbol}(...args){return __recordingModel.${name}(...args)}`)
}
assert(outbox.includes('const ze=e=>["fill","sentence_order","preposition_match"]'))
outbox = outbox.replace('const ze=e=>["fill","sentence_order","preposition_match"].includes(e==null?void 0:e.questionType)', 'const ze=__recordingModel.isTextExercise')
outbox = 'import * as __recordingModel from "./exercise-recording-model.js";' + outbox
sources.set('assets/wordAnswerOutbox-DY-6BiLI.js', Buffer.from(outbox))

const store = await readFile('src/store/exercises.js', 'utf8')
let daily = sources.get('assets/dailyLearning-CWL7hC6J.js').toString()
daily = replaceFunction(daily, 'Be', 'function Be(...args){return __recordingModel.validateExerciseRows(...args)}')
daily = replaceFunction(daily, 'We', 'function We(...args){return __recordingModel.validateDailyExercisePackage(...args)}')
const names = { requireCurrentUser: '_', pendingExerciseAnswers: 'Z', genId: 'T', trackCloudOperation: 'Ne', database: 'v', MEDIA_BUCKET: '__recordingBucket', RECORDING_PREFIX: '__recordingModel.RECORDING_PREFIX', saveExerciseAnswer: 'Mr', toStudyKey: 'k', isTextExercise: 'K', evaluateExerciseAnswer: 'Ke', throwIf: 'A', loadAttempts: 'N', exerciseDayProgress: 'B' }
// Namespace member expressions cannot be scope-renamed; use a standalone import.
names.RECORDING_PREFIX = '__recordingPrefix'
daily = replaceFunction(daily, 'lt', await bind(extract(store, 'answerExercise'), { ...names, answerExercise: 'lt' }))
daily = replaceFunction(daily, 'Mr', await bind(extract(store, 'saveExerciseAnswer'), names))
daily = replaceFunction(daily, '__exerciseDailyReport', await bind(extract(await readFile('src/lib/exerciseDailyReport.js', 'utf8'), 'buildExerciseDailyReport'), { exerciseDayProgress: 'B', exerciseCorrectText: 'Ze', isTextExercise: 'K', buildExerciseDailyReport: '__exerciseDailyReport' }))
daily = replaceFunction(daily, 'Nr', await bind(extract(store, 'getExerciseAdminReport'), { requireCurrentUser: '_', loadActiveContent: 'L', loadAttempts: 'N', getGrowth: 'J', getDailyReviewPlan: 'ze', summarizeExerciseAttempts: 'fe', buildExerciseDailyReport: '__exerciseDailyReport', isTextExercise: 'K', exerciseCorrectText: 'Ze', getExerciseAdminReport: 'Nr' }))
daily = 'import * as __recordingModel from "./exercise-recording-model.js";import{RECORDING_PREFIX as __recordingPrefix}from"./exercise-recording-model.js";import{MEDIA_BUCKET as __recordingBucket}from"./cloudbase-CWi2zanm.js";' + daily
sources.set('assets/dailyLearning-CWL7hC6J.js', Buffer.from(daily))

const exercises = { answerExercise: 'V', getExerciseQueue: 'U', getDailyReviewPlan: 'F', getRecentExerciseActivity: 'Q', getTodayExerciseMistakes: 'R', getExerciseAdminReport: 'B', createExerciseSet: 'x', createExerciseStudyCard: 'z', deleteExerciseQuestion: 'e', deleteExerciseSet: 'y', deleteExerciseStudyCard: 'j', deleteExerciseStudyWordPair: 'k', setExerciseQuestionArchived: 'h', setExerciseSetArchived: 'f', getExerciseSets: 'c', getSetExerciseItems: 'q', importExercises: 'w', moveExerciseItem: 'A', getMistakeLeaderboard: 'D', setDailyReviewPlan: 'G', getPreviousDaySummary: 'C', getSetQuestions: 'o', addStudyCardToQuestion: 'l', getStudyCardLibrary: 'b', importDailyExercisePackage: 'i' }
const proxies = {
  react: `import{c as React}from'./index-CPayKPxF.js';export default React;export const {useState,useEffect,useRef,useCallback,useMemo}=React;`,
  'react/jsx-runtime': `import{j}from'./index-CPayKPxF.js';export const {jsx,jsxs,Fragment}=j;`,
  auth: `export{r as requireCurrentUser,g as getCurrentUser}from'./index-CPayKPxF.js';`,
  exercises: `export{${Object.entries(exercises).map(([name, symbol]) => `${symbol} as ${name}`).join(',')}}from'./dailyLearning-CWL7hC6J.js';`,
  daily: `export{T as getDailyExercises,g as getExerciseDayAdmin,m as moveDailyExercise,d as postponeDailyExercise,u as undoExercisePostponement}from'./dailyLearning-CWL7hC6J.js';`,
  tasks: `export{u as uploadMediaFiles}from'./App-CXPLxubl.js';`,
  speaker: `export{p as playWord}from'./WordSpeaker-kJqEufLY.js';`,
  feedback: `export{A as AnswerFeedbackToggle,C as CorrectAnswerFeedback}from'./AnswerFeedback-CrkBMBjx.js';`,
  correct: `export{a as default}from'./AnswerFeedback-CrkBMBjx.js';`,
  sound: `export{u as default}from'./AnswerFeedback-CrkBMBjx.js';`
}
const plugin = { name: 'recording-live-dependencies', setup(b) {
  b.onResolve({ filter: /.*/ }, args => {
    if (args.namespace === 'live-proxy') return { path: args.path, external: true }
    let key
    if (['react', 'react/jsx-runtime'].includes(args.path)) key = args.path
    else if (/(?:^|\/)lib\/auth(?:\.js)?$/.test(args.path)) key = 'auth'
    else if (/(?:^|\/)store\/exercises(?:\.js)?$/.test(args.path)) key = 'exercises'
    else if (/(?:^|\/)store\/dailyLearning(?:\.js)?$/.test(args.path)) key = 'daily'
    else if (/(?:^|\/)store\/tasks(?:\.js)?$/.test(args.path)) key = 'tasks'
    else if (/(?:^|\/)WordSpeaker(?:\.jsx)?$/.test(args.path)) key = 'speaker'
    else if (/(?:^|\/)AnswerFeedback(?:\.jsx)?$/.test(args.path)) key = 'feedback'
    else if (/useCorrectAutoAdvance(?:\.js)?$/.test(args.path)) key = 'correct'
    else if (/useAnswerFeedback(?:\.js)?$/.test(args.path)) key = 'sound'
    if (key) return { path: key, namespace: 'live-proxy' }
  })
  b.onLoad({ filter: /.*/, namespace: 'live-proxy' }, args => ({ contents: proxies[args.path], loader: 'js' }))
} }
const options = { bundle: true, format: 'esm', platform: 'browser', minify: true, write: false, jsx: 'automatic', target: 'es2022', plugins: [plugin], logLevel: 'silent' }
for (const [component, key, cssKey] of [['ExerciseCenter', 'assets/ExerciseCenter-D7I42681.js', 'assets/ExerciseCenter-DQFuPZXn.css'], ['ExerciseAdmin', 'assets/exercise-recording-admin.js', 'assets/Admin-fMIDnwv4.css']]) {
  const built = await build({ ...options, entryPoints: [`src/components/${component}.jsx`], outfile: resolve(root, `build/${component}.js`) })
  let js = built.outputFiles.find(f => f.path.endsWith('.js')).text
  // Download the new templates from this immutable domestic release.
  js = js.replace(/(["'])(\/exercise-templates\/[^"']+)\1/g, (_, quote, path) => JSON.stringify('__RECORDING_ASSET_BASE__/' + path.slice(1)))
  sources.set(key, Buffer.from(js))
  sources.set(cssKey, Buffer.concat([sources.get(cssKey), Buffer.from('\n'), built.outputFiles.find(f => f.path.endsWith('.css')).contents]))
}
let admin = sources.get('assets/Admin-C4-SgHRO.js').toString()
assert(admin.includes('function ps({onChanged:'))
admin = replaceFunction(admin, 'ps', 'function ps(props){return e.jsx(__RecordingAdmin,props)}')
sources.set('assets/Admin-C4-SgHRO.js', Buffer.from('import __RecordingAdmin from "./exercise-recording-admin.js";' + admin))
for (const name of await readdir('public/exercise-templates')) sources.set('exercise-templates/' + name, await readFile('public/exercise-templates/' + name))
const patched = [...sources].filter(([key, bytes]) => old.files.find(f => f.key === key)?.sha256 !== sha(bytes)).map(([key]) => key).filter(key => key !== 'index.html')
const version = 'exercise-recording-' + sha(patched.map(key => key + sha(sources.get(key))).join('\n')).slice(0, 16)
const prefix = 'study/releases/' + version, baseUrl = old.host + '/' + prefix + '/', release = root + '/hosting/' + prefix, directory = root + '/cloudflare-dist'
const files = []
for (const [key, original] of sources) {
  if (key === 'index.html') continue
  const bytes = /\.(js|css|html|json|txt)$/.test(key) ? Buffer.from(original.toString().replaceAll(old.baseUrl, baseUrl).replaceAll('__RECORDING_ASSET_BASE__/', baseUrl)) : original
  if (key.endsWith('.js')) parse(bytes.toString(), { sourceType: 'module' })
  const path = release + '/' + key
  await mkdir(path.slice(0, path.lastIndexOf('/')), { recursive: true }); await writeFile(path, bytes)
  files.push({ key, size: bytes.length, sha256: sha(bytes), contentType: old.files.find(f => f.key === key)?.contentType || 'application/javascript' })
}
const html = protectHtml(live.replaceAll(old.baseUrl, baseUrl).replace('<html ', '<html data-exercise-recording="v1" '))
await writeFile(release + '/index.html', html)
files.push({ key: 'index.html', size: Buffer.byteLength(html), sha256: sha(html), contentType: 'text/html' })
await mkdir(root + '/hosting/study', { recursive: true }); await writeFile(root + '/hosting/study/index.html', html)
await cp(old.directory, directory, { recursive: true }); await writeFile(directory + '/index.html', html); await cp('public/_headers', directory + '/_headers')
await cp('public/exercise-templates', directory + '/exercise-templates', { recursive: true })
const { hash } = require('blake3-wasm'), manifest = {}, lookup = {}
async function scan(dir, prefix = '') {
  for (const item of await readdir(dir, { withFileTypes: true })) {
    const key = prefix + item.name
    if (item.isDirectory()) { await scan(dir + '/' + item.name, key + '/'); continue }
    if (['_headers', '_redirects'].includes(item.name)) continue
    const bytes = await readFile(dir + '/' + item.name)
    const digest = hash(bytes.toString('base64') + extname(item.name).slice(1)).toString('hex').slice(0, 32)
    manifest['/' + key] = { hash: digest, size: bytes.length }; lookup[digest] = key
  }
}
await scan(directory)
const result = { root, version, prefix, baseUrl, entry: old.entry.replace(old.baseUrl, baseUrl), release, directory, host: old.host, patched, files, manifest, lookup, htmlSha256: sha(html), previousHtmlSha256: sha(live) }
await writeFile(root + '/manifest.json', JSON.stringify(result, null, 2))
console.log(JSON.stringify({ version, patched, files: files.length, bytes: files.reduce((n, f) => n + f.size, 0) }))
