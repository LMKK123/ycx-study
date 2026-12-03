import { readFile, writeFile } from 'node:fs/promises'
import { join, extname } from 'node:path'
import { createRequire } from 'node:module'
import { createInterface } from 'node:readline'

// A short-lived upload session from the Cloudflare plugin. No account API token
// is read here; the completion token stays in the ignored session directory.
const sessionPath = process.argv[2]
if (!sessionPath) throw new Error('Provide a private assets-upload-session JSON file')
let session
if (sessionPath === '--stdin') {
  if (process.stdin.isTTY) process.stdin.setRawMode(true)
  console.log('Ready for upload session JSON on stdin.')
  const input = createInterface({ input: process.stdin, terminal: false })
  for await (const line of input) {
    session = JSON.parse(line)
    input.close()
    break
  }
  if (!session) throw new Error('Missing upload session')
} else {
  session = JSON.parse(await readFile(sessionPath, 'utf8'))
}
const buildDirectory = session.directory || 'dist'
const mime = file => ({ '.js': 'application/javascript', '.css': 'text/css', '.html': 'text/html' })[extname(file)] || 'application/octet-stream'
const { hash } = createRequire(import.meta.url)('blake3-wasm')
let completion = session.jwt
const uploads = await Promise.all(session.buckets.map(async bucket => {
  const form = new FormData()
  for (const fileHash of bucket) {
    const rel = session.lookup[fileHash]
    if (!rel || rel.includes('..')) throw new Error('Unknown asset in upload session')
    const bytes = await readFile(join(buildDirectory, rel))
    if (hash(bytes.toString('base64') + extname(rel).slice(1)).toString('hex').slice(0, 32) !== fileHash) throw new Error(`Asset changed since session creation: ${rel}`)
    form.append(fileHash, new Blob([bytes.toString('base64')], { type: mime(rel) }), fileHash)
  }
  const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${session.accountId}/workers/assets/upload?base64=true`, {
    method: 'POST', headers: { Authorization: `Bearer ${session.jwt}` }, body: form, signal: AbortSignal.timeout(60000)
  })
  const result = await response.json()
  if (!response.ok || !result.success) throw new Error(JSON.stringify({ status: response.status, errors: result.errors }))
  if (result.result?.jwt) completion = result.result.jwt
  return bucket.length
}))
if (sessionPath === '--stdin') {
  // The orchestrator captures this result without rendering the short-lived
  // token or writing it to disk.
  process.stdout.write(JSON.stringify({ uploaded: uploads.reduce((n, size) => n + size, 0), jwt: completion }) + '\n')
} else {
  await writeFile(sessionPath.replace(/\.json$/, '-completion.json'), JSON.stringify({ jwt: completion }))
  console.log(`Uploaded ${uploads.reduce((n, size) => n + size, 0)} changed assets; completion token saved privately.`)
}
