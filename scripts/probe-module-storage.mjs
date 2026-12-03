import { loadEnv } from 'vite'
import cloudbase from '@cloudbase/js-sdk'
import { createHash } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
const env = loadEnv('production', process.cwd(), 'VITE_')
const bytes = Buffer.from('export const storageConnectivityProbe = true;\n')
const path = `web-assets/probe-${createHash('sha256').update(bytes).digest('hex').slice(0, 12)}/probe.js`
const app = cloudbase.init({ env: env.VITE_CLOUDBASE_ENV_ID, region: 'ap-shanghai', accessKey: env.VITE_CLOUDBASE_PUBLISHABLE_KEY, timeout: 20000 })
const bucket = app.storage.from('media')
const uploaded = await bucket.upload(path, bytes, { contentType: 'application/javascript', cacheControl: '31536000', upsert: true })
if (uploaded.error) throw new Error(uploaded.error.message)
const url = bucket.getPublicUrl(path).data.publicUrl
const started = Date.now()
const response = await fetch(url, { headers: { Origin: 'https://ycx.lununl.cn' }, signal: AbortSignal.timeout(20000) })
const body = await response.text()
const result = { url, status: response.status, ms: Date.now() - started, contentType: response.headers.get('content-type'), cors: response.headers.get('access-control-allow-origin'), matches: body === bytes.toString() }
await writeFile('.tmp/site-diagnostics/module-storage-probe.json', JSON.stringify(result, null, 2))
console.log(JSON.stringify(result))
process.exit(response.ok && result.matches ? 0 : 1)
