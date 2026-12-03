import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { fetch, EnvHttpProxyAgent } from 'undici'
const manifest = JSON.parse(await readFile('.tmp/exercise-recording-release/manifest.json', 'utf8'))
const sha = bytes => createHash('sha256').update(bytes).digest('hex')
async function get(url) {
  let error
  for (let i = 0; i < 3; i++) {
    try {
      const response = await fetch(url, { dispatcher: new EnvHttpProxyAgent(), headers: { Origin: 'https://ycx.lununl.cn' }, signal: AbortSignal.timeout(30000) })
      assert(response.ok, `${response.status}: ${url}`)
      return { response, bytes: Buffer.from(await response.arrayBuffer()) }
    } catch (err) { error = err }
  }
  throw error
}
if (process.argv.includes('--assets')) {
  let next = 0
  const checks = []
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (next < manifest.files.length) {
      const file = manifest.files[next++]
      const { response, bytes } = await get(new URL(file.key, manifest.baseUrl).href)
      assert.equal(sha(bytes), file.sha256, file.key)
      if (/\.(js|css)$/.test(file.key)) {
        assert(response.headers.get('content-type')?.startsWith(file.contentType), `MIME: ${file.key}`)
        assert(['*', 'https://ycx.lununl.cn'].includes(response.headers.get('access-control-allow-origin')), `CORS: ${file.key}`)
      }
      if (file.key.endsWith('ai-daily-exercise-prompt.txt')) {
        assert(bytes.toString().includes('"type": "recording"'))
        assert(bytes.toString().includes('所有选择题答案字母存在'))
      }
      checks.push({ key: file.key, bytes: bytes.length, sha256: file.sha256 })
    }
  }))
  await writeFile(manifest.root + '/verified.json', JSON.stringify({ version: manifest.version, verifiedAt: new Date().toISOString(), files: checks }, null, 2))
  console.log(JSON.stringify({ result: 'PASS', files: checks.length, bytes: checks.reduce((n, f) => n + f.bytes, 0) }))
}
if (process.argv.includes('--entries')) {
  const checks = []
  for (const url of ['https://ycx.lununl.cn/', manifest.host + '/study/index.html']) {
    const { response, bytes } = await get(url + '?release=' + manifest.version)
    let html = bytes.toString()
    const injected = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)].filter(match => match[1].includes('__CF$cv$params'))
    for (const script of injected) html = html.replace(script[0], '')
    assert.equal(sha(html), manifest.htmlSha256, url)
    assert(html.includes(manifest.entry) && html.includes('data-exercise-recording="v1"'))
    if (url.startsWith('https://ycx.lununl.cn')) assert(response.headers.get('permissions-policy')?.includes('microphone=(self)'))
    checks.push({ url, status: response.status, sha256: sha(html), permissionsPolicy: response.headers.get('permissions-policy') })
  }
  await writeFile(manifest.root + '/entry-verification.json', JSON.stringify({ version: manifest.version, verifiedAt: new Date().toISOString(), checks }, null, 2))
  console.log(JSON.stringify({ result: 'PASS', checks }))
}
if (process.argv.includes('--prompt')) {
  const { response, bytes } = await get('https://ycx.lununl.cn/exercise-templates/ai-daily-exercise-prompt.txt?release=' + manifest.version)
  const expected = await readFile('public/exercise-templates/ai-daily-exercise-prompt.txt')
  assert.equal(sha(bytes), sha(expected), 'The original prompt download URL must serve the updated prompt')
  assert(bytes.toString().includes('"type": "recording"'))
  const result = { status: response.status, recording: true, sha256: sha(bytes) }
  await writeFile(manifest.root + '/prompt-verification.json', JSON.stringify(result, null, 2))
  console.log(JSON.stringify({ result: 'PASS', prompt: result }))
}
