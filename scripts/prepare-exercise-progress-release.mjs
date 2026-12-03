import assert from 'node:assert/strict'
import { readFile, writeFile, mkdir, cp } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { resolve, basename } from 'node:path'
import { build, transform } from 'esbuild'
import { protectHtml } from './security-policy.mjs'
const require=createRequire(import.meta.url), {parse}=require('@babel/parser')
const traverse=require('@babel/traverse').default, generate=require('@babel/generator').default
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
const old=JSON.parse(await readFile('.tmp/large-profile-release/manifest.json','utf8'))
const root='.tmp/exercise-progress-release'
await mkdir(root,{recursive:true})
const live=await readFile(root+'/live-domestic-index.html','utf8')
assert.equal(sha(live),old.htmlSha256,'Live homepage differs from the approved baseline')
await writeFile(root+'/previous-index.html',live)
const sources=new Map()
for(const f of old.files){const bytes=await readFile(old.release+'/'+f.key);assert.equal(sha(bytes),f.sha256,f.key);sources.set(f.key,bytes)}
function extract(source,name){const nodes=parse(source,{sourceType:'module',plugins:['jsx']}).program.body.map(n=>n.declaration||n);const fn=nodes.find(n=>n.type==='FunctionDeclaration'&&n.id.name===name);assert(fn,name);return source.slice(fn.start,fn.end)}
function replaceFunction(source,name,code){const ast=parse(source,{sourceType:'module'});const fn=ast.program.body.find(n=>n.type==='FunctionDeclaration'&&n.id.name===name);assert(fn,name);return source.slice(0,fn.start)+code+source.slice(fn.end)}
async function bind(source,globals,renames){
 const declarations=new Set(parse(source,{sourceType:'module'}).program.body.filter(n=>n.type==='FunctionDeclaration').map(n=>n.id.name))
 const ast=parse('let '+Object.keys(globals).filter(n=>!declarations.has(n)).join(',')+';\n'+source,{sourceType:'module'})
 traverse(ast,{Program(path){for(const[from,to]of Object.entries({...globals,...renames}))path.scope.rename(from,to)}})
 ast.program.body.shift()
 return (await transform(generate(ast).code,{minifyWhitespace:true,minifySyntax:true,minifyIdentifiers:false,target:'es2022'})).code
}
const store=await readFile('src/store/exercises.js','utf8')
const helper=await bind(extract(await readFile('src/lib/exerciseDailyReport.js','utf8'),'buildExerciseDailyReport'),
 {exerciseDayProgress:'B',exerciseCorrectText:'Ze',isTextExercise:'K'}, {buildExerciseDailyReport:'__exerciseDailyReport'})
const report=await bind(extract(store,'getExerciseAdminReport'),
 {requireCurrentUser:'_',loadActiveContent:'L',loadAttempts:'N',getGrowth:'J',getDailyReviewPlan:'ze',summarizeExerciseAttempts:'fe',buildExerciseDailyReport:'__exerciseDailyReport',isTextExercise:'K',exerciseCorrectText:'Ze'}, {getExerciseAdminReport:'Nr'})
const review=await bind(extract(store,'getDailyReviewPlan'),
 {loadActiveContent:'L',database:'v',requireCurrentUser:'_',getGrowth:'J',throwIf:'A',loadAttempts:'N',summarizeExerciseAttempts:'fe',exerciseDayProgress:'B',pendingExerciseDeferrals:'be',isExerciseDeferred:'z'}, {getDailyReviewPlan:'ze'})
let daily=sources.get('assets/dailyLearning-CWL7hC6J.js').toString()
daily=replaceFunction(daily,'Nr',report)
daily=replaceFunction(daily,'ze',review)
daily=helper+daily
parse(daily,{sourceType:'module'})
sources.set('assets/dailyLearning-CWL7hC6J.js',Buffer.from(daily))

// Compile only the changed exercise UI. All shared state stays in the live chunks.
const proxies={
 react:`import{c as React}from './index-CPayKPxF.js';export default React;export const {useState,useEffect,useRef,useCallback,useMemo}=React;`,
 'react/jsx-runtime':`import{j}from './index-CPayKPxF.js';export const {jsx,jsxs,Fragment}=j;`,
 auth:`export{r as requireCurrentUser,g as getCurrentUser}from './index-CPayKPxF.js';`,
 exercises:`export{V as answerExercise,U as getExerciseQueue,F as getDailyReviewPlan,Q as getRecentExerciseActivity,R as getTodayExerciseMistakes,B as getExerciseAdminReport}from './dailyLearning-CWL7hC6J.js';`,
 daily:`export{T as getDailyExercises}from './dailyLearning-CWL7hC6J.js';`,
 speaker:`export{p as playWord}from './WordSpeaker-kJqEufLY.js';`,
 feedback:`export{A as AnswerFeedbackToggle,C as CorrectAnswerFeedback}from './AnswerFeedback-CrkBMBjx.js';`,
 correct:`export{a as default}from './AnswerFeedback-CrkBMBjx.js';`,
 sound:`export{u as default}from './AnswerFeedback-CrkBMBjx.js';`
}
const plugin={name:'live-exercise-dependencies',setup(b){
 b.onResolve({filter:/.*/},args=>{
  if(args.namespace==='live-proxy')return {path:args.path,external:true}
  let key
  if(args.path==='react'||args.path==='react/jsx-runtime')key=args.path
  else if(/(?:^|\/)lib\/auth(?:\.js)?$/.test(args.path))key='auth'
  else if(/(?:^|\/)store\/exercises(?:\.js)?$/.test(args.path))key='exercises'
  else if(/(?:^|\/)store\/dailyLearning(?:\.js)?$/.test(args.path))key='daily'
  else if(/(?:^|\/)WordSpeaker(?:\.jsx)?$/.test(args.path))key='speaker'
  else if(/(?:^|\/)AnswerFeedback(?:\.jsx)?$/.test(args.path))key='feedback'
  else if(/useCorrectAutoAdvance(?:\.js)?$/.test(args.path))key='correct'
  else if(/useAnswerFeedback(?:\.js)?$/.test(args.path))key='sound'
  if(key)return{path:key,namespace:'live-proxy'}
 })
 b.onLoad({filter:/.*/,namespace:'live-proxy'},args=>({contents:proxies[args.path],loader:'js'}))
}}
const options={bundle:true,format:'esm',platform:'browser',minify:true,write:false,jsx:'automatic',target:'es2022',plugins:[plugin],logLevel:'silent'}
const center=await build({...options,entryPoints:['src/components/ExerciseCenter.jsx'],outfile:resolve(root,'build/center.js')})
const centerJs=center.outputFiles.find(f=>f.path.endsWith('.js')).text
sources.set('assets/ExerciseCenter-D7I42681.js',Buffer.from(centerJs))
const centerCss=old.files.find(f=>/^assets\/ExerciseCenter-.*\.css$/.test(f.key)).key
sources.set(centerCss,Buffer.concat([sources.get(centerCss),Buffer.from('\n'),center.outputFiles.find(f=>f.path.endsWith('.css')).contents]))
const adminSource=await readFile('src/components/ExerciseAdmin.jsx','utf8')
const reportSource=extract(adminSource,'ExerciseReport').replace('function ExerciseReport({ dateKey, onDateChange, onLibrary })',
 'export default function ExerciseReport({ dateKey, onDateChange, onLibrary, YesterdayReview, MistakeLeaderboard, DailyReviewPlan })')
const entry=`import React,{useState,useEffect}from'react';import{getExerciseAdminReport}from'./src/store/exercises';import{isTextExercise,exerciseCorrectText}from'./src/lib/exerciseTypes';import ExerciseDailyReport from'./src/components/ExerciseDailyReport.jsx';\n${extract(adminSource,'optionLabel')}\n${extract(adminSource,'formatAttemptTime')}\n${reportSource}`
const admin=await build({...options,stdin:{contents:entry,loader:'jsx',resolveDir:process.cwd()},outfile:resolve(root,'build/report.js')})
sources.set('assets/exercise-daily-report.js',Buffer.from(admin.outputFiles.find(f=>f.path.endsWith('.js')).contents))
let adminJs=sources.get('assets/Admin-C4-SgHRO.js').toString()
adminJs=replaceFunction(adminJs,'za','function za(props){return e.jsx(__ExerciseReport,{...props,YesterdayReview:Ua,MistakeLeaderboard:Ba,DailyReviewPlan:_a})}')
adminJs='import __ExerciseReport from "./exercise-daily-report.js";'+adminJs
parse(adminJs,{sourceType:'module'})
sources.set('assets/Admin-C4-SgHRO.js',Buffer.from(adminJs))
const adminCss=old.files.find(f=>/^assets\/Admin-.*\.css$/.test(f.key)).key
sources.set(adminCss,Buffer.concat([sources.get(adminCss),Buffer.from('\n'),admin.outputFiles.find(f=>f.path.endsWith('.css')).contents]))
const patched=[...sources].filter(([key,bytes])=>old.files.find(f=>f.key===key)?.sha256!==sha(bytes)).map(([key])=>key)
assert.deepEqual(patched.sort(),['assets/Admin-C4-SgHRO.js',adminCss,'assets/ExerciseCenter-D7I42681.js',centerCss,'assets/dailyLearning-CWL7hC6J.js','assets/exercise-daily-report.js'].sort())
const version='exercise-progress-'+sha(patched.map(key=>key+sha(sources.get(key))).join('\n')).slice(0,16)
const prefix='study/releases/'+version,baseUrl=old.host+'/'+prefix+'/',release=root+'/hosting/'+prefix,directory=root+'/cloudflare-dist'
const files=[]
for(const[key,original]of sources){
 if(key==='index.html')continue
 const bytes=/\.(js|css|html|json|txt)$/.test(key)?Buffer.from(original.toString().replaceAll(old.baseUrl,baseUrl)):original
 if(key.endsWith('.js'))parse(bytes.toString(),{sourceType:'module'})
 const path=release+'/'+key;await mkdir(path.slice(0,path.lastIndexOf('/')),{recursive:true});await writeFile(path,bytes)
 files.push({key,size:bytes.length,sha256:sha(bytes),contentType:old.files.find(f=>f.key===key)?.contentType||'application/javascript'})
}
const html=protectHtml(live.replaceAll(old.baseUrl,baseUrl).replace('data-word-sync="large-profile-v2"','data-word-sync="large-profile-v2" data-exercise-progress="resume-report-v1"'))
await writeFile(release+'/index.html',html)
files.push({key:'index.html',size:Buffer.byteLength(html),sha256:sha(html),contentType:'text/html'})
await mkdir(root+'/hosting/study',{recursive:true});await writeFile(root+'/hosting/study/index.html',html)
await cp(old.directory,directory,{recursive:true});await writeFile(directory+'/index.html',html)
const manifest={root,version,prefix,baseUrl,entry:old.entry.replace(old.baseUrl,baseUrl),release,directory,host:old.host,patched,files,htmlSha256:sha(html),previousHtmlSha256:sha(live)}
await writeFile(root+'/manifest.json',JSON.stringify(manifest,null,2))
console.log(JSON.stringify({version,patched,files:files.length,bytes:files.reduce((sum,f)=>sum+f.size,0),entry:manifest.entry}))
