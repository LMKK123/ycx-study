import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {createRequire} from 'node:module'
const {chromium}=createRequire(import.meta.url)(process.env.STUDY_PLAYWRIGHT_PATH||'playwright')
const compiled=await build({stdin:{contents:"import{installPrivateMediaResolver}from'./src/lib/privateMediaResolver.js';installPrivateMediaResolver({env:'isolated-test',publishableKey:'public-test-key'});",resolveDir:process.cwd()},bundle:true,platform:'browser',format:'iife',write:false})
const browser=await chromium.launch({channel:'msedge',headless:true})
const context=await browser.newContext()
const token='a'.repeat(64),requests=[]
const api='https://isolated-test.api.tcloudbasegateway.com/v1/storages'
const pixel=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aB1sAAAAASUVORK5CYII=','base64')
await context.route('**/*',async route=>{
 const req=route.request(),url=new URL(req.url());requests.push({url:url.href,method:req.method(),headers:req.headers()})
 if(url.hostname==='ycx.lununl.cn')return route.fulfill({contentType:'text/html',body:'<html><body></body></html>'})
 if(url.pathname.includes('/object/sign/study-private/')&&req.method()==='POST'){
  assert.equal(req.headers()['x-csrfcode'],'study-v1.'+token)
  assert.deepEqual(req.postDataJSON(),{expiresIn:300})
  if(url.pathname.includes('stale'))await new Promise(r=>setTimeout(r,150))
  return route.fulfill({headers:{'Access-Control-Allow-Origin':'*'},json:{signedURL:api+'/object/sign/study-private/'+url.pathname.split('/').at(-1)+'?token=short-test-signature'}})
 }
 return route.fulfill({contentType:'image/png',body:pixel,headers:{'Access-Control-Allow-Origin':'*'}})
})
const page=await context.newPage()
try{
 await page.goto('https://ycx.lununl.cn/security-test')
 await page.evaluate(token=>{localStorage.setItem('study-helper-session','student');localStorage.setItem('study-growth-session:student',JSON.stringify({token,expires_at:'2099-01-01'}))},token)
 await page.addScriptTag({content:compiled.outputFiles[0].text})
 await page.evaluate(api=>{const img=document.createElement('img');img.id='private';img.src=api+'/object/public/media/student/private.png';document.body.append(img)},api)
 await page.waitForFunction(()=>document.getElementById('private').naturalWidth===1)
 assert(!requests.some(r=>r.url.includes('/object/public/media/student/')))
 const signs=requests.filter(r=>r.method==='POST').length
 await page.evaluate(api=>{const img=document.createElement('img');img.id='public';img.setAttribute('src',api+'/object/public/media/raz-reader/public.png');document.body.append(img)},api)
 await page.waitForFunction(()=>document.getElementById('public').naturalWidth===1)
 assert.equal(requests.filter(r=>r.method==='POST').length,signs,'Public reader files do not require a signature')
 await page.evaluate(api=>{const img=document.createElement('img');img.id='stale';img.src=api+'/object/public/media/student/stale.png';document.body.append(img);img.src=api+'/object/public/media/raz-reader/new.png'},api)
 await page.waitForTimeout(250)
 assert((await page.locator('#stale').getAttribute('src')).includes('/raz-reader/new.png'),'An old signature must not overwrite a newer source')
 await page.evaluate(api=>{localStorage.removeItem('study-growth-session:student');const img=document.createElement('img');img.id='denied';img.src=api+'/object/public/media/student/denied.png';document.body.append(img)},api)
 await page.locator('#denied[data-private-media-error]').waitFor({state:'attached'})
 assert.equal(await page.locator('#denied').getAttribute('src'),null)
 console.log('PASS: private media uses short-lived signed URLs, public reader stays direct, stale async results cannot overwrite images, and missing sessions fail closed.')
}finally{await browser.close()}

