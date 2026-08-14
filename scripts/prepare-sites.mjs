import { mkdir, writeFile } from 'node:fs/promises'

const worker = `const YOUDAO_TTS_URL = 'https://openapi.youdao.com/ttsapi'
const YOUDAO_VOICE = 'youmeimei'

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

async function synthesize(request, env) {
  if (request.method !== 'GET') {
    return json({ error: '仅支持 GET 请求' }, 405)
  }

  if (!env.YOUDAO_APP_KEY || !env.YOUDAO_APP_SECRET) {
    return json({ error: '有道语音服务尚未配置' }, 503)
  }

  const url = new URL(request.url)
  const text = (url.searchParams.get('q') || '').trim()
  if (!text || text.length > 100) {
    return json({ error: '发音文本长度必须为 1–100 个字符' }, 400)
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
    return json({ error: '有道语音服务连接超时' }, 504)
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
    return json({ error: detail }, 502)
  }

  return new Response(upstream.body, {
    status: 200,
    headers: {
      'Content-Type': contentType,
      'Cache-Control': 'private, max-age=86400',
      'X-Content-Type-Options': 'nosniff'
    }
  })
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    if (url.pathname === '/api/tts') return synthesize(request, env)

    const response = await env.ASSETS.fetch(request)
    if (response.status !== 404) return response

    url.pathname = '/'
    return env.ASSETS.fetch(new Request(url, request))
  }
}
`

await mkdir(new URL('../dist/server/', import.meta.url), { recursive: true })
await writeFile(new URL('../dist/server/index.js', import.meta.url), worker)
