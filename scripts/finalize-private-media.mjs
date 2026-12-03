import assert from 'node:assert/strict'
import {readFile,writeFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {createInterface} from 'node:readline'
const config=JSON.parse(await readFile('.tmp/cloudbase-migration/client-config.json','utf8'))
const report=JSON.parse(await readFile('.tmp/security-hardening/private-transfer.json','utf8'))
assert.equal(report.length,31)
if(process.stdin.isTTY)process.stdin.setRawMode(true)
console.log('READY: finalize private media using an approved temporary credential')
const lines=createInterface({input:process.stdin,terminal:false})
let credential
for await(const line of lines){credential=JSON.parse(line);lines.close();break}
assert(credential?.key)
const base='https://'+config.envId+'.api.tcloudbasegateway.com/v1/storages'
const headers={Authorization:'Bearer '+credential.key}
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
const verified=[]
for(const file of report){
 assert(file.verified&&!file.name.includes('..')&&!/^(raz-reader|web-assets|tts)\//.test(file.name))
 const encoded=file.name.split('/').map(encodeURIComponent).join('/')
 for(const bucket of ['media','study-private']){
  const response=await fetch(base+'/object/'+bucket+'/'+encoded,{headers,signal:AbortSignal.timeout(30000)})
  assert(response.ok,'Verify '+bucket+' '+response.status)
  assert.equal(sha(Buffer.from(await response.arrayBuffer())),file.sha256,'Original and private copy must still match the backup')
 }
 const backup=await readFile('.tmp/security-hardening/private-backup/'+file.name);assert.equal(sha(backup),file.sha256)
 const blocked=await fetch(base+'/object/public/study-private/'+encoded,{method:'HEAD',signal:AbortSignal.timeout(15000)});assert(blocked.status>=400)
 verified.push(file.name)
}
assert.equal(verified.length,31)
console.log('ALL_COPIES_AND_BACKUPS_REVERIFIED')
const removed=[]
for(const name of verified){
 const encoded=name.split('/').map(encodeURIComponent).join('/')
 const response=await fetch(base+'/object/media/'+encoded,{method:'DELETE',headers,signal:AbortSignal.timeout(30000)})
 assert(response.ok,'Remove verified public duplicate '+response.status)
 const denied=await fetch(base+'/object/public/media/'+encoded,{method:'HEAD',cache:'no-store',signal:AbortSignal.timeout(15000)})
 assert(denied.status>=400,'Old public link must stop working')
 removed.push(name)
 await writeFile('.tmp/security-hardening/private-public-cleanup.json',JSON.stringify({removed,verified:verified.length,completed:removed.length===31,updatedAt:new Date().toISOString()},null,2))
 console.log(JSON.stringify({publicDuplicatesRemoved:removed.length,total:31}))
}
console.log('PRIVATE_MIGRATION_COMPLETE')
process.exit(0)

