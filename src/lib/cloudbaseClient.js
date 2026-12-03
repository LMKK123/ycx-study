// Use CloudBase's own PostgreSQL query builder without the full SDK, AI,
// realtime, document database and storage runtimes in the startup dependency.
import { generatePGClient } from '@cloudbase/wx-cloud-client-sdk'
import { createBoundedFetch } from './request.js'
import { createCloudbaseRpc } from './cloudbaseRpc.js'
import { withStudySession } from './sessionFetch.js'

export function createCloudbaseClient({ env, publishableKey, region = 'ap-shanghai' }, fetchImpl) {
  if (!env || !publishableKey) throw new Error('CloudBase 环境 ID 或 Publishable Key 尚未配置')
  const base = `https://${env}.api.tcloudbasegateway.com/v1`
  const bounded = createBoundedFetch(withStudySession(fetchImpl || ((...args) => globalThis.fetch(...args)), env))
  const request = (url, init = {}) => {
    const headers = new Headers(init.headers)
    headers.set('Authorization', `Bearer ${publishableKey}`)
    return bounded(url, { ...init, headers })
  }
  const rdb = generatePGClient({}, { pgBaseUrl: `${base}/rdb/rest`, fetch: request })()
  let storage
  let loading
  const loadStorage = () => loading ||= import('./cloudbaseStorage.js').then(module => {
    storage = module.createStorage({ env, publishableKey, region })
    return storage
  }).catch(error => { loading = null; throw error })
  const client = {
    from: (...args) => rdb.from(...args),
    rpc: createCloudbaseRpc(env, publishableKey, request),
    storage: {
      from(bucket) {
        return {
          async upload(...args) {
            try { return await (await loadStorage()).from(bucket).upload(...args) }
            catch (error) { return { data: null, error } }
          },
          getPublicUrl(path, options) {
            if (storage) return storage.from(bucket).getPublicUrl(path, options)
            const key = [bucket, ...path.split('/')].map(encodeURIComponent).join('/')
            return { data: { publicUrl: `${base}/storages/object/public/${key}` } }
          }
        }
      }
    }
  }
  return client
}
