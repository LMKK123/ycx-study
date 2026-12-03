import {readFile,writeFile}from'node:fs/promises'
import{createRequire}from'node:module'
const {hash}=createRequire(import.meta.url)('blake3-wasm')
const path=process.env.STUDY_RELEASE_MANIFEST||'.tmp/word-sync-release/manifest.json'
const m=JSON.parse(await readFile(path,'utf8')),old=JSON.parse(await readFile('.tmp/security-hardening/release/manifest.json','utf8'))
const bytes=await readFile(m.directory+'/index.html')
const key=hash(bytes.toString('base64')+'html').toString('hex').slice(0,32)
m.manifest={...old.manifest,'/index.html':{hash:key,size:bytes.length}}
m.lookup={...old.lookup,[key]:'index.html'}
await writeFile(path,JSON.stringify(m,null,2))
console.log(JSON.stringify({manifest:m.manifest,directory:m.directory,lookup:m.lookup}))
