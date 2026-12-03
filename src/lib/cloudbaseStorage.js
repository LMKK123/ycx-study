import { registerStorage } from '@cloudbase/js-sdk/storage'
import { createBoundedFetch } from './request.js'
import { withStudySession } from './sessionFetch.js'

// Use the SDK's PG storage component with our existing authenticated transport.
// Initializing its unrelated Auth/app runtime would create Web Storage caches.
// registerStorage accepts only registerComponent; its published Context contract
// is { config, request }. No SDK login state is needed for the PG gateway.
export function createStorage({ env, publishableKey, region }) {
  const origin = `https://${env}.api.tcloudbasegateway.com`
  const request = createBoundedFetch(withStudySession((...args) => globalThis.fetch(...args), env))
  class StorageContext {
    config = { env, region, accessKey: publishableKey }
    request = {
      getBaseEndPoint: () => origin,
      async fetch({ url, stream, withCredentials, shouldThrowOnError, ...options }) {
        if (new URL(url).origin !== origin) throw new Error('上传服务地址不匹配')
        const headers = new Headers(options.headers)
        headers.set('Authorization', `Bearer ${publishableKey}`)
        const response = await request(url, { ...options, headers })
        return {
          data: stream ? response.body : response.headers.get('content-type')?.includes('application/json') ? response.json() : response.text(),
          statusCode: response.status, header: response.headers, response
        }
      }
    }
  }
  registerStorage({
    registerComponent(component) {
      if (component.IIFE) component.entity.call(StorageContext)
    }
  })
  const storage = new StorageContext().storage
  if (!storage?.from) throw new Error('CloudBase 上传组件初始化失败')
  return storage
}
