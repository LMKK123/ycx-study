import assert from 'node:assert/strict'
import {readFile,writeFile,mkdir,cp,readdir} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {extname} from 'node:path'
import {createRequire} from 'node:module'
import {build} from 'esbuild'
import {loadEnv} from 'vite'
import {protectHtml} from './security-policy.mjs'
const previous=JSON.parse(await readFile('.tmp/cos-fullsite/manifest.json','utf8'))
const root='.tmp/security-hardening/release'
await mkdir(root,{recursive:true})
const env=loadEnv('production',process.cwd(),'VITE_')
const result=await build({stdin:{contents:`import{startNativeLogin}from'./src/nativeStartup.js';startNativeLogin(${JSON.stringify({entry:previous.entry,env:env.VITE_CLOUDBASE_ENV_ID,publishableKey:env.VITE_CLOUDBASE_PUBLISHABLE_KEY})});`,resolveDir:process.cwd()},bundle:true,platform:'browser',format:'iife',minify:true,write:false,define:{'import.meta.env':'{}'}})
const boot=result.outputFiles[0].text.replace(/<\/script/gi,'<\\/script')
assert(boot.length<20000)
const old=await readFile(previous.hosting+'/index.html','utf8')
const tag=/<script data-study-startup="native-v2"[^>]*>[\s\S]*?<\/script>/
assert(tag.test(old))
const html=protectHtml(old.replace(tag,`<script data-study-startup="native-v2" data-security="private-media-v3-csp" data-entry="${previous.entry}">${boot}</script>`))
await writeFile(root+'/index.html',html)
const directory=root+'/cloudflare-dist'
await cp(previous.directory,directory,{recursive:true})
await cp('public/_headers',directory+'/_headers')
await writeFile(directory+'/index.html',html)
const {hash}=createRequire(import.meta.url)('blake3-wasm')
const manifest={},lookup={}
async function scan(dir,prefix=''){for(const item of await readdir(dir,{withFileTypes:true})){const key=prefix+item.name;if(item.isDirectory()){await scan(dir+'/'+item.name,key+'/');continue}if(['_headers','_redirects'].includes(item.name))continue;const bytes=await readFile(dir+'/'+item.name);const h=hash(bytes.toString('base64')+extname(key).slice(1)).toString('hex').slice(0,32);manifest['/'+key]={hash:h,size:bytes.length};lookup[h]=key}}
await scan(directory)
const headers=await readFile('public/_headers','utf8')
await writeFile(root+'/manifest.json',JSON.stringify({directory,manifest,lookup,htmlSha256:createHash('sha256').update(html).digest('hex'),directUrl:previous.directUrl,headers}))
console.log(JSON.stringify({bytes:html.length,bootBytes:boot.length,files:Object.keys(manifest).length}))

