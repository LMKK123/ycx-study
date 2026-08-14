import assert from 'node:assert/strict'
import worker from '../worker/index.js'

const originalFetch = globalThis.fetch
const storedAudio = new Map()
let youdaoCalls = 0
let storageWrites = 0

globalThis.fetch = async (input, init = {}) => {
  const url = typeof input === 'string' ? input : input.url
  const method = init.method || 'GET'

  if (url === 'https://openapi.youdao.com/ttsapi') {
    youdaoCalls += 1
    return new Response(new Uint8Array([73, 68, 51, 3, 0, 0]), {
      headers: { 'Content-Type': 'audio/mpeg' }
    })
  }

  const publicPrefix = 'https://example.supabase.co/storage/v1/object/public/media/'
  const uploadPrefix = 'https://example.supabase.co/storage/v1/object/media/'
  if (url.startsWith(publicPrefix)) {
    const key = url.slice(publicPrefix.length)
    const bytes = storedAudio.get(key)
    if (!bytes) return new Response(null, { status: 404 })
    return new Response(method === 'HEAD' ? null : bytes, {
      headers: { 'Content-Type': 'audio/mpeg', ETag: 'test-etag' }
    })
  }
  if (url.startsWith(uploadPrefix) && method === 'POST') {
    storageWrites += 1
    storedAudio.set(url.slice(uploadPrefix.length), new Uint8Array(init.body))
    return Response.json({ Key: url.slice(uploadPrefix.length) })
  }

  throw new Error(`Unexpected fetch: ${method} ${url}`)
}

const env = {
  ASSETS: { fetch: () => new Response('asset') },
  YOUDAO_APP_KEY: 'test-app-key',
  YOUDAO_APP_SECRET: 'test-app-secret',
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'test-publishable-key',
  SUPABASE_STORAGE_BUCKET: 'media'
}

try {
  const prepareRequest = () => new Request('https://example.com/api/tts/prepare', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ q: 'hello' })
  })

  const first = await worker.fetch(prepareRequest(), env)
  assert.equal(first.status, 200)
  assert.deepEqual(await first.json(), { status: 'created' })

  const second = await worker.fetch(prepareRequest(), env)
  assert.equal(second.status, 200)
  assert.deepEqual(await second.json(), { status: 'cached' })

  const playback = await worker.fetch(new Request('https://example.com/api/tts?q=hello'), env)
  assert.equal(playback.status, 200)
  assert.equal(playback.headers.get('X-TTS-Cache'), 'hit')
  assert.equal(playback.headers.get('Content-Type'), 'audio/mpeg')
  assert.deepEqual(new Uint8Array(await playback.arrayBuffer()), new Uint8Array([73, 68, 51, 3, 0, 0]))
  assert.equal(youdaoCalls, 1)
  assert.equal(storageWrites, 1)

  console.log('TTS Worker 测试通过：首次写入 Supabase，第二次命中缓存，播放直接读取 MP3。')
} finally {
  globalThis.fetch = originalFetch
}
