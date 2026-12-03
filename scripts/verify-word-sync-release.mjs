import assert from 'node:assert/strict'
import {readFile,writeFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {fetch,EnvHttpProxyAgent} from 'undici'
const m=JSON.parse(await readFile(process.env.STUDY_RELEASE_MANIFEST||'.tmp/word-sync-release/manifest.json','utf8'))
const dispatcher=new EnvHttpProxyAgent(),results=[]
let index=0
await Promise.all(Array.from({length:4},async()=>{
  while(index<m.files.length){
    const f=m.files[index++],response=await fetch(m.baseUrl+f.key,{dispatcher,headers:{Origin:'https://ycx.lununl.cn'},signal:AbortSignal.timeout(30000)})
    const bytes=Buffer.from(await response.arrayBuffer())
    assert.equal(response.status,200,f.key)
    assert.equal(createHash('sha256').update(bytes).digest('hex'),f.sha256,f.key)
    const type=response.headers.get('content-type')||''
    assert(type.startsWith(f.contentType)||(f.key.endsWith('.glb')&&type.startsWith('application/octet-stream')),f.key+' MIME')
    if(f.key.endsWith('.js'))assert(['*','https://ycx.lununl.cn'].includes(response.headers.get('access-control-allow-origin')),f.key+' CORS')
    results.push({key:f.key,sha256:f.sha256,bytes:bytes.length})
  }
}))
await writeFile(m.root+'/verified.json',JSON.stringify({version:m.version,verifiedAt:new Date().toISOString(),files:results},null,2))
console.log(JSON.stringify({result:'PASS',files:results.length,bytes:results.reduce((n,r)=>n+r.bytes,0)}))
