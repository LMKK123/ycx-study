import assert from 'node:assert/strict'
import {readFile,writeFile}from'node:fs/promises'
import {createHash}from'node:crypto'
import {fetch,EnvHttpProxyAgent}from'undici'
const m=JSON.parse(await readFile('.tmp/large-profile-release/manifest.json','utf8'))
const reports=await Promise.all(['https://ycx.lununl.cn/',m.host+'/study/index.html'].map(async url=>{
  const response=await fetch(url+'?release='+m.version,{dispatcher:new EnvHttpProxyAgent(),signal:AbortSignal.timeout(20000)})
  assert.equal(response.status,200,url)
  let html=await response.text()
  const injected=[...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)].filter(match=>match[1].includes('__CF$cv$params'))
  for(const script of injected)html=html.replace(script[0],'')
  const sha256=createHash('sha256').update(html).digest('hex')
  assert.equal(sha256,m.htmlSha256,url)
  assert(html.includes(m.entry)&&html.includes('data-word-sync="large-profile-v2"'))
  return{url,status:response.status,version:m.version,applicationSha256:sha256,cloudflareProtectionScripts:injected.length}
}))
await writeFile(m.root+'/entry-verification.json',JSON.stringify({verifiedAt:new Date().toISOString(),reports},null,2))
console.log(JSON.stringify({result:'PASS',reports}))
