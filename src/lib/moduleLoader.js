// The same guard covers startup and every later dynamic feature import.
// A timed-out import is not cancelled: a late successful download can still
// populate the browser cache. Writes are never part of module retries.
export function installModuleLoader({ timeoutMs = 20000, onFailure = () => {} } = {}) {
  const pending = new Map()
  const report = error => {
    const failure = new Error(/超时/.test(error?.message || '') ? error.message : '功能文件下载失败，请重新加载或返回登录页。', { cause: error })
    onFailure(failure)
    return failure
  }
  const bounded = promise => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('功能文件下载超时，请重试或返回首页。')), timeoutMs)
    promise.then(resolve, reject).finally(() => clearTimeout(timer))
  })
  const load = url => {
    if (pending.has(url)) return pending.get(url)
    const operation = (async () => {
      try {
        try { return await bounded(import(/* @vite-ignore */ url)) }
        catch (error) {
          // Retry network failures once. Do not evaluate a second module
          // identity, which could duplicate React and application stores.
          if (/功能文件下载超时/.test(error.message)) throw error
          return await bounded(import(/* @vite-ignore */ url))
        }
      } catch (error) {
        pending.delete(url)
        throw report(error)
      }
    })()
    pending.set(url, operation)
    return operation
  }
  window.__studyLoadModule = load
  window.__studyAwaitModule = promise => bounded(promise).catch(error => { throw report(error) })
  return load
}
