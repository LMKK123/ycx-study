import { mkdir, writeFile } from 'node:fs/promises'

const worker = `const YOUDAO_TTS_URL = 'https://openapi.youdao.com/ttsapi'
const YOUDAO_VOICE = 'youmeimei'
const AUDIO_CACHE_SECONDS = 2592000

function json(data, status = 200) {
  return Response.json(data, {
    status,
    headers: { 'Cache-Control': 'no-store' }
  })
}

function signingInput(text) {
  return text.length <= 20
    ? text
    : \`\${text.slice(0, 10)}\${text.length}\${text.slice(-10)}\`
}

async function sha256(text) {
  const bytes = new TextEncoder().encode(text)
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
}

function serviceError(message, status = 500) {
  const error = new Error(message)
  error.status = status
  return error
}

function readText(value) {
  const text = String(value || '').trim()
  if (!text || text.length > 100) {
    throw serviceError('发音文本长度必须为 1–100 个字符', 400)
  }
  return text
}

async function audioKey(text) {
  return \`youdao/\${YOUDAO_VOICE}/v1/\${await sha256(text.toLowerCase())}.mp3\`
}

async function synthesize(text, env) {
  if (!env.YOUDAO_APP_KEY || !env.YOUDAO_APP_SECRET) {
    throw serviceError('有道语音服务尚未配置', 503)
  }

  const salt = crypto.randomUUID()
  const curtime = Math.floor(Date.now() / 1000).toString()
  const sign = await sha256(
    env.YOUDAO_APP_KEY + signingInput(text) + salt + curtime + env.YOUDAO_APP_SECRET
  )
  const body = new URLSearchParams({
    q: text,
    appKey: env.YOUDAO_APP_KEY,
    salt,
    sign,
    signType: 'v3',
    curtime,
    format: 'mp3',
    speed: '0.9',
    volume: '1',
    voiceName: YOUDAO_VOICE
  })

  let upstream
  try {
    upstream = await fetch(YOUDAO_TTS_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
      body,
      signal: AbortSignal.timeout(7000)
    })
  } catch {
    throw serviceError('有道语音服务连接超时', 504)
  }

  const contentType = upstream.headers.get('Content-Type') || ''
  if (!upstream.ok || !contentType.toLowerCase().startsWith('audio/')) {
    let detail = '有道语音合成失败'
    try {
      const result = await upstream.json()
      if (result?.errorCode) detail += \` (\${result.errorCode})\`
    } catch {
      // Keep the generic message when Youdao does not return JSON.
    }
    throw serviceError(detail, 502)
  }

  return {
    bytes: await upstream.arrayBuffer(),
    contentType
  }
}

function audioResponse(body, contentType = 'audio/mpeg', cacheStatus = 'miss', etag = null) {
  const headers = new Headers({
    'Content-Type': contentType,
    'Cache-Control': \`private, max-age=\${AUDIO_CACHE_SECONDS}, immutable\`,
    'X-Content-Type-Options': 'nosniff',
    'X-TTS-Cache': cacheStatus
  })
  if (etag) headers.set('ETag', etag)
  return new Response(body, {
    status: 200,
    headers
  })
}

async function getAudio(request, env) {
  if (request.method !== 'GET') throw serviceError('仅支持 GET 请求', 405)
  const text = readText(new URL(request.url).searchParams.get('q'))
  const key = await audioKey(text)

  if (env.TTS_AUDIO) {
    const stored = await env.TTS_AUDIO.get(key)
    if (stored) {
      return audioResponse(
        stored.body,
        stored.httpMetadata?.contentType || 'audio/mpeg',
        'hit',
        stored.httpEtag
      )
    }
  }

  const generated = await synthesize(text, env)
  if (env.TTS_AUDIO) {
    await env.TTS_AUDIO.put(key, generated.bytes, {
      httpMetadata: { contentType: generated.contentType },
      customMetadata: { voice: YOUDAO_VOICE }
    })
  }
  return audioResponse(generated.bytes, generated.contentType)
}

async function prepareAudio(request, env) {
  if (request.method !== 'POST') throw serviceError('仅支持 POST 请求', 405)
  if (!env.TTS_AUDIO) throw serviceError('发音文件存储尚未配置', 503)

  let payload
  try {
    payload = await request.json()
  } catch {
    throw serviceError('请求内容格式不正确', 400)
  }
  const text = readText(payload?.q)
  const key = await audioKey(text)
  if (await env.TTS_AUDIO.head(key)) return json({ status: 'cached' })

  const generated = await synthesize(text, env)
  await env.TTS_AUDIO.put(key, generated.bytes, {
    httpMetadata: { contentType: generated.contentType },
    customMetadata: { voice: YOUDAO_VOICE }
  })
  return json({ status: 'created' })
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    try {
      if (url.pathname === '/api/tts') return await getAudio(request, env)
      if (url.pathname === '/api/tts/prepare') return await prepareAudio(request, env)
    } catch (error) {
      return json({ error: error?.message || '发音服务暂时不可用' }, error?.status || 500)
    }

    const response = await env.ASSETS.fetch(request)
    if (response.status !== 404) return response

    url.pathname = '/'
    return env.ASSETS.fetch(new Request(url, request))
  }
}
`

await mkdir(new URL('../dist/server/', import.meta.url), { recursive: true })
await writeFile(new URL('../dist/server/index.js', import.meta.url), worker)
