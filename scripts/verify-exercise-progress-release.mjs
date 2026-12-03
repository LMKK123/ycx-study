import assert from 'node:assert/strict'
import {readFile,writeFile}from'node:fs/promises'
import {createHash}from'node:crypto'
import {createRequire}from'node:module'
import {fetch,EnvHttpProxyAgent}from'undici'
const m=JSON.parse(await readFile('.tmp/exercise-progress-release/manifest.json','utf8'))
const urls=['https://ycx.lununl.cn/',m.host+'/study/index.html']
async function readUrl(url){
 let error
 for(let attempt=0;attempt<3;attempt++){
  try{const response=await fetch(url,{dispatcher:new EnvHttpProxyAgent(),signal:AbortSignal.timeout(25000)});const html=await response.text();return{response,html}}
  catch(e){error=e}
 }
 throw error
}
const reports=await Promise.all(urls.map(async url=>{
 const result=await readUrl(url+'?release='+m.version),response=result.response
 assert.equal(response.status,200,url)
 let html=result.html
 const injected=[...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)].filter(match=>match[1].includes('__CF$cv$params'))
 for(const script of injected)html=html.replace(script[0],'')
 const hash=createHash('sha256').update(html).digest('hex')
 assert.equal(hash,m.htmlSha256,url)
 assert(html.includes(m.entry)&&html.includes('data-exercise-progress="resume-report-v1"'))
 assert(html.includes('data-study-security-policy="v1"'))
 if(url.startsWith('https://ycx.lununl.cn'))assert(response.headers.get('content-security-policy')?.includes("object-src 'none'"))
 return{url,status:response.status,sha256:hash,cloudflareInjectedScripts:injected.length}
}))
const {chromium}=createRequire(import.meta.url)(process.env.STUDY_PLAYWRIGHT_PATH||'C:/Users/15899/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright')
await writeFile(m.root+'/http-entry-verification.json',JSON.stringify({version:m.version,reports},null,2))
const proxyUrl=process.env.https_proxy||process.env.HTTPS_PROXY||process.env.http_proxy||process.env.HTTP_PROXY
const proxy=proxyUrl?new URL(proxyUrl):null
const browser=await chromium.launch({channel:'msedge',headless:true,...proxy?{proxy:{server:proxy.origin,...proxy.username?{username:decodeURIComponent(proxy.username),password:decodeURIComponent(proxy.password)}:{}}}:{}})
const smoke=[]
try{
 for(const url of urls){
  const context=await browser.newContext({viewport:{width:390,height:844}})
  await context.addInitScript(()=>{window.__csp=[];document.addEventListener('securitypolicyviolation',e=>window.__csp.push(e.effectiveDirective+':'+e.blockedURI))})
  const page=await context.newPage(),errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.goto(url+'?release='+m.version,{waitUntil:'domcontentloaded'})
  const consent=page.getByText('确定访问',{exact:true})
  if(await consent.isVisible())await consent.click()
  try {await page.getByRole('button',{name:/登录|进入学习|开始学习|开始今天/}).first().waitFor({timeout:20000})}
  catch(error){await page.screenshot({path:'docs/preview/exercise-resume-live-failure.png',fullPage:true});console.log(JSON.stringify({url,errors,body:(await page.locator('body').innerText()).slice(0,1500),csp:await page.evaluate(()=>window.__csp)}));throw error}
  await page.screenshot({path:`docs/preview/exercise-resume-live-${smoke.length?'domestic':'original'}-mobile.png`,fullPage:true})
  const imported=await page.evaluate(async base=>{
   const [center,admin]=await Promise.all([import(base+'assets/ExerciseCenter-D7I42681.js'),import(base+'assets/Admin-C4-SgHRO.js')])
   return{center:typeof center.default,admin:typeof admin.default}
  },m.baseUrl)
  assert.deepEqual(imported,{center:'function',admin:'function'})
  assert.deepEqual(errors,[])
  const csp=await page.evaluate(()=>window.__csp)
  // Cloudflare injects its own challenge/analytics scripts after the immutable
  // application HTML. Keep the application policy strict and record those
  // blocked platform additions separately from application violations.
  const isOriginal=url.startsWith('https://ycx.lununl.cn')
  const injected=reports.find(r=>r.url===url)?.cloudflareInjectedScripts||0
  const platformCsp=csp.filter(value=>isOriginal&&((value==='script-src-elem:inline'&&injected>0)||value.startsWith('script-src-elem:https://static.cloudflareinsights.com/beacon.min.js/')))
  const applicationCsp=csp.filter(value=>!platformCsp.includes(value))
  assert.deepEqual(applicationCsp,[])
  smoke.push({url,modulesLoaded:true,pageErrors:errors,cspViolations:applicationCsp,blockedCloudflareAdditions:platformCsp})
  await context.close()
 }
}finally{await browser.close()}
const result={result:'PASS',version:m.version,verifiedAt:new Date().toISOString(),reports,smoke}
await writeFile(m.root+'/entry-verification.json',JSON.stringify(result,null,2))
console.log(JSON.stringify(result))
