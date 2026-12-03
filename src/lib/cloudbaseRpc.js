import { createBoundedFetch } from './request.js'

// SDK 3.10.2 replaces false/null RPC bodies with {}. The application's CAS
// and login RPCs need the original scalar values from the official PG API.
export function createCloudbaseRpc(envId, publishableKey, fetchImpl = createBoundedFetch()) {
  const base = `https://${envId}.api.tcloudbasegateway.com/v1/rdb/rest/rpc/`
  return async (name, args = {}) => {
    if (!/^[a-z][a-z0-9_]*$/.test(name)) throw new Error('无效的数据库函数名称')
    try {
      const response = await fetchImpl(base + name, {
        method: 'POST',
        headers: { Authorization: `Bearer ${publishableKey}`, 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(args)
      })
      const text = await response.text()
      const body = text ? JSON.parse(text) : null
      if (!response.ok) {
        // CloudBase prefixes PostgreSQL SQLSTATEs; callers use PostgREST codes
        // for legacy-RPC fallback, expired sessions and revision conflicts.
        const code = typeof body?.code === 'string' ? body.code.replace(/^DATABASE_([0-9A-Z]{5})$/, '$1') : body?.code
        return { data: null, error: { ...(body && typeof body === 'object' ? body : {}), code, message: body?.message || `数据库请求失败 (${response.status})` } }
      }
      return { data: body, error: null }
    } catch (error) {
      return { data: null, error: { message: error.message, code: error.name } }
    }
  }
}
