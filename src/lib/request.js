// Bound the entire response (including its body), not just the response headers.
// Only reads may be retried: a failed write may already have reached the server.
export function createBoundedFetch(fetchImpl = (...args) => globalThis.fetch(...args), timeoutMs = 12000) {
  return async (input, init = {}) => {
    const method = (init.method || input?.method || 'GET').toUpperCase()
    const url = typeof input === 'string' ? input : input.url || String(input)
    const readOnly = ['GET', 'HEAD'].includes(method) ||
      (method === 'POST' && ['/rest/v1/rpc/get_study_growth', '/v1/rdb/rest/rpc/get_study_growth', '/v1/rdb/rest/rpc/get_study_growth_since'].includes(new URL(url).pathname))
    const callerSignal = init.signal || input?.signal
    for (let attempt = 0; ; attempt++) {
      if (callerSignal?.aborted) throw new DOMException('请求已取消', 'AbortError')
      const controller = new AbortController()
      let timer
      let cancel
      try {
        const interrupted = new Promise((_, reject) => {
          cancel = () => {
            controller.abort()
            reject(new DOMException('请求已取消', 'AbortError'))
          }
          if (callerSignal?.aborted) return cancel()
          callerSignal?.addEventListener('abort', cancel, { once: true })
          timer = setTimeout(() => {
            controller.abort()
            reject(new DOMException('连接超时，请检查网络后重试。', 'AbortError'))
          }, timeoutMs)
        })
        const response = await Promise.race([
          interrupted,
          (async () => {
            const result = await fetchImpl(input, { ...init, signal: controller.signal })
            const body = await result.arrayBuffer()
            return new Response([101, 204, 205, 304].includes(result.status) || method === 'HEAD' ? null : body, {
              status: result.status, statusText: result.statusText, headers: result.headers
            })
          })()
        ])
        if (readOnly && attempt === 0 && [502, 503, 504].includes(response.status)) continue
        return response
      } catch (error) {
        if (callerSignal?.aborted) throw error
        if (readOnly && attempt === 0) continue
        // Prevent the SDK from multiplying the retries already performed here.
        throw new DOMException(error?.message || '网络连接失败，请稍后重试。', 'AbortError')
      } finally {
        clearTimeout(timer)
        callerSignal?.removeEventListener('abort', cancel)
      }
    }
  }
}
