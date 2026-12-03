import { browserStorage } from './browserStorage.js'
// This gateway allows X-Csrfcode in CORS. The opaque token is checked against
// a live server-side session hash; user names and browser roles are not trusted.
export function readStudySession(storage = browserStorage) {
  try {
    const actor = storage?.getItem('study-helper-admin-session') || storage?.getItem('study-helper-session')
    const session = actor && JSON.parse(storage.getItem('study-growth-session:' + actor) || 'null')
    return /^[0-9a-f]{64}$/.test(session?.token) && new Date(session.expires_at).getTime() > Date.now() ? session : null
  } catch { return null }
}

export function withStudySession(fetchImpl, env, storage = browserStorage) {
  const origin = `https://${env}.api.tcloudbasegateway.com`
  return (input, init = {}) => {
    const url = new URL(typeof input === 'string' ? input : input.url || String(input), globalThis.location?.href)
    if (url.origin !== origin) return fetchImpl(input, init)
    const headers = new Headers(init.headers || input?.headers)
    const method = (init.method || input?.method || 'GET').toUpperCase()
    // Older published modules still upload to the original public bucket.
    // Redirect only their object writes/signatures to the private bucket;
    // public reader requests and ordinary database requests keep their URLs.
    if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
      url.pathname = url.pathname.replace(/^\/v1\/storages\/object\/(upload\/sign\/|sign\/)?media\//, '/v1/storages/object/$1study-private/')
    }
    try {
      const session = readStudySession(storage)
      if (session) headers.set('X-Csrfcode', 'study-v1.' + session.token)
    } catch { /* Missing or expired sessions are denied by the database. */ }
    const originalUrl = typeof input === 'string' ? input : input.url || String(input)
    return fetchImpl(url.href === originalUrl ? input : input instanceof Request ? new Request(url.href, input) : url.href, { ...init, headers })
  }
}

export function installStudySessionFetch(env) {
  if (globalThis.__studySessionFetchInstalled === env) return
  globalThis.fetch = withStudySession(globalThis.fetch.bind(globalThis), env)
  globalThis.__studySessionFetchInstalled = env
}
