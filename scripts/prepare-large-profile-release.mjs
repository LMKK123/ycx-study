import assert from 'node:assert/strict'
import { readFile, writeFile, mkdir, cp } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { transform } from 'esbuild'
import { protectHtml } from './security-policy.mjs'
const require = createRequire(import.meta.url)
const { parse } = require('@babel/parser')
const traverse = require('@babel/traverse').default
const generate = require('@babel/generator').default
const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const old = JSON.parse(await readFile('.tmp/word-sync-release/manifest.json','utf8'))
const root = '.tmp/large-profile-release'
await mkdir(root,{recursive:true})
// Downloaded from live static hosting with the CloudBase connector.
const oldHtml = await readFile(root+'/live-domestic-index.html','utf8')
assert(oldHtml.includes('private-media-v3-csp') && oldHtml.includes(old.entry), 'Live baseline has changed; inspect before publishing')
await writeFile(root+'/previous-index.html',oldHtml)

function functions(source, names) {
  const ast=parse(source,{sourceType:'module'}), found=new Map()
  for(const item of ast.program.body){const node=item.declaration||item;if(node.type==='FunctionDeclaration'&&names.includes(node.id.name))found.set(node.id.name,source.slice(node.start,node.end))}
  for(const name of names) assert(found.has(name),name)
  return [...found.values()].join('\n')
}
async function bind(source, globals, declarations) {
  // Bind free variables temporarily so Babel renames assignment targets too.
  const localNames=new Set(parse(source,{sourceType:'module'}).program.body.filter(n=>n.type==='FunctionDeclaration').map(n=>n.id.name))
  const ast=parse('let '+Object.keys(globals).filter(name=>!localNames.has(name)).join(',')+';\n'+source,{sourceType:'module'})
  traverse(ast,{Program(path){for(const [from,to]of Object.entries({...globals,...declarations}))path.scope.rename(from,to)}})
  ast.program.body.shift()
  const code=generate(ast).code
  return (await transform(code,{minifyWhitespace:true,minifySyntax:true,minifyIdentifiers:false,target:'es2022'})).code
}
function replaceFunction(source,name,replacement){
  const ast=parse(source,{sourceType:'module',allowUndeclaredExports:true}), nodes=ast.program.body.filter(n=>n.type==='FunctionDeclaration'&&n.id.name===name)
  assert.equal(nodes.length,1,name)
  return source.slice(0,nodes[0].start)+replacement+source.slice(nodes[0].end)
}
const source=await readFile('src/store/wordAnswerOutbox.js','utf8')
const helpers=functions(await readFile('src/lib/wordAnswerSync.js','utf8'),['growthChanges','markWordEventSynced'])
const outboxPatch=await bind(functions(source,['wordSyncStatus','projectWordEvent','batchCommit','saveAnswerBatch','flushWordAnswers'])+'\n'+helpers,
  {getCurrentUser:'D',requireCurrentUser:'A',isAdminActing:'W',activeUser:'se',syncError:'j',entries:'U',cachedGrowthRecord:'qe',
    running:'C',timer:'Pe',retryMs:'L',notify:'B',prefix:'V',getGrowth:'Ce',updateGrowth:'Te',applyDailyWordAnswer:'ie',
    isGroupRetry:'J',passedWordIds:'Ve',cachedWordGroup:'br',invalidateQueueCache:'ke',toStudyKey:'G',kickWordSync:'X'},
  {wordSyncStatus:'Or',projectWordEvent:'We',flushWordAnswers:'Rr',batchCommit:'__wsCommit',saveAnswerBatch:'__wsSave',growthChanges:'__wsChanges',markWordEventSynced:'__wsMark'})
const growthPatch=await bind(functions(await readFile('src/store/growth.js','utf8'),['read','cache','updateGrowth'])+'\n'+functions(await readFile('src/lib/growthStorage.js','utf8'),['readGrowthRecord'])+'\n'+functions(await readFile('src/lib/wordAnswerSync.js','utf8'),['growthChanges']),
  {requireCurrentUser:'A',isAdminActing:'ne',getCurrentUser:'j',pendingReads:'z',syncedRow:'ce',emptyGrowth:'Z',growthRpc:'ee',
    cache:'X',modes:'x',trackCloudOperation:'J',serialized:'ie',readLocal:'ae',cachedGrowthRecord:'At',saveGrowthRecord:'Ye',prefix:'H',snapshots:'re',record:'Q'},
  {updateGrowth:'te',read:'Qe',cache:'X',readGrowthRecord:'Je',growthChanges:'__largeChanges'})
const inputs=old.files.filter(f=>f.key!=='index.html'), files=[]
const patched=[]
for(const file of inputs){
  let bytes=await readFile(old.release+'/'+file.key)
  assert.equal(sha(bytes),file.sha256,'Baseline changed: '+file.key)
  if(file.key.endsWith('/wordAnswerOutbox-DY-6BiLI.js')){
    let code=bytes.toString()
    // Remove only the three sync functions; append source-derived replacements.
    for(const name of ['Or','We','Rr','__wsCommit','__wsSave','__wsChanges','__wsMark'])code=replaceFunction(code,name,'')
    const exportStart=code.lastIndexOf('export{');assert(exportStart>0)
    code=code.slice(0,exportStart)+outboxPatch+code.slice(exportStart)
    parse(code,{sourceType:'module'});bytes=Buffer.from(code);patched.push(file.key)
  }
  if(file.key.endsWith('/App-CXPLxubl.js')){
    let code=bytes.toString()
    for(const name of ['te','Qe','X','Je'])code=replaceFunction(code,name,'')
    const exportStart=code.lastIndexOf('export{');assert(exportStart>0)
    code=code.slice(0,exportStart)+growthPatch+code.slice(exportStart)
    parse(code,{sourceType:'module'});bytes=Buffer.from(code);patched.push(file.key)
  }
  if(file.key.endsWith('/cloudbase-CWi2zanm.js')){
    let code=bytes.toString(),literal='"/v1/rdb/rest/rpc/get_study_growth"'
    assert.equal(code.split(literal).length-1,1)
    code=code.replace(literal,literal+',"/v1/rdb/rest/rpc/get_study_growth_since"')
    parse(code,{sourceType:'module'});bytes=Buffer.from(code);patched.push(file.key)
  }
  files.push({...file,bytes})
}
assert.equal(patched.length,3)
const version='sync-large-'+sha(files.map(f=>f.key+':'+sha(f.bytes)).join('\n')).slice(0,16)
const prefix='study/releases/'+version, baseUrl=old.host+'/'+prefix+'/'
const release=root+'/hosting/'+prefix
for(const file of files){
  const bytes=/\.(js|html|css|json|txt)$/.test(file.key)?Buffer.from(file.bytes.toString().replaceAll(old.baseUrl,baseUrl)):file.bytes
  const path=release+'/'+file.key;await mkdir(path.slice(0,path.lastIndexOf('/')),{recursive:true});await writeFile(path,bytes)
  file.bytes=bytes;file.sha256=sha(bytes);file.size=bytes.length
}
const entry=old.entry.replace(old.baseUrl,baseUrl)
const html=protectHtml(oldHtml.replaceAll(old.baseUrl,baseUrl).replace(/data-word-sync="[^"]*"/,'data-word-sync="large-profile-v2"'))
assert(html.includes(entry))
await writeFile(release+'/index.html',html)
await mkdir(root+'/hosting/study',{recursive:true});await writeFile(root+'/hosting/study/index.html',html)
// Keep immutable legacy assets for already-open pages; only mutable HTML moves.
const directory=root+'/cloudflare-dist'
await cp(old.directory,directory,{recursive:true})
await writeFile(directory+'/index.html',html)
await cp('public/_headers',directory+'/_headers')
const manifest={root,version,prefix,baseUrl,entry,release,directory,host:old.host,patched,previousHtmlSha256:sha(oldHtml),htmlSha256:sha(html),
  files:files.map(({bytes,...f})=>f).concat({key:'index.html',size:Buffer.byteLength(html),sha256:sha(html),contentType:'text/html'})}
await writeFile(root+'/manifest.json',JSON.stringify(manifest,null,2))
console.log(JSON.stringify({version,patched,files:manifest.files.length,bytes:manifest.files.reduce((n,f)=>n+f.size,0),entry}))
