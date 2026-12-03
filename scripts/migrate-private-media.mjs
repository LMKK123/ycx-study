import assert from 'node:assert/strict'
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {createInterface} from 'node:readline'
const config=JSON.parse(await readFile('.tmp/cloudbase-migration/client-config.json','utf8'))
const files=JSON.parse(await readFile('.tmp/security-hardening/private-files.json','utf8'))
const base='https://'+config.envId+'.api.tcloudbasegateway.com/v1/storages'
const sha=x=>createHash('sha256').update(x).digest('hex')
if(process.stdin.isTTY)process.stdin.setRawMode(true)
console.log('READY: temporary migration credential on stdin; never saved')
const lines=createInterface({input:process.stdin,terminal:false})
let credential
for await(const line of lines){credential=JSON.parse(line);lines.close();break}
assert(credential?.key)
const headers={Authorization:'Bearer '+credential.key}
const report=[]
for(let i=0;i<files.length;i++){
 const f=files[i];assert(!f.name.includes('..'))
 const path=f.name.split('/').map(encodeURIComponent).join('/')
 const source=await fetch(base+'/object/public/media/'+path,{signal:AbortSignal.timeout(30000)})
 assert(source.ok,'Read original attachment')
 const bytes=Buffer.from(await source.arrayBuffer()),hash=sha(bytes),type=source.headers.get('content-type')||'application/octet-stream'
 const local='.tmp/security-hardening/private-backup/'+f.name
 await mkdir(local.slice(0,local.lastIndexOf('/')),{recursive:true});await writeFile(local,bytes)
 const uploaded=await fetch(base+'/object/study-private/'+path,{method:'POST',headers:{...headers,'Content-Type':type,'X-Upsert':'true'},body:bytes,signal:AbortSignal.timeout(30000)})
 assert(uploaded.ok,'Private copy '+uploaded.status+' '+await uploaded.text())
 const check=await fetch(base+'/object/study-private/'+path,{headers,signal:AbortSignal.timeout(30000)})
 assert(check.ok,'Verify private copy');assert.equal(sha(Buffer.from(await check.arrayBuffer())),hash)
 const anonymous=await fetch(base+'/object/public/study-private/'+path,{method:'HEAD',signal:AbortSignal.timeout(15000)})
 assert(anonymous.status>=400,'Private copy must not have an anonymous public URL')
 report.push({name:f.name,bytes:bytes.length,sha256:hash,verified:true})
 await writeFile('.tmp/security-hardening/private-transfer.json',JSON.stringify(report))
 console.log(JSON.stringify({copied:report.length,total:files.length}))
}
console.log('COPIES_VERIFIED')
process.exit(0)

