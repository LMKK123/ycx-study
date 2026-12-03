import { browserStorage } from './browserStorage.js'
const origins = new Set(['https://ycx.lununl.cn', 'https://ycx-d0gvm56pa0e15ba9d-1406516883.tcloudbaseapp.com'])
const profilePattern = /^[a-z0-9_-]{1,32}$/
const keyFor = profile => `raz-react-progress-v2:${profile}`
function valid(value) {
  if (typeof value !== 'string' || value.length > 262144) return false
  try {
    const data = JSON.parse(value)
    return data && typeof data.pages === 'object' && !Array.isArray(data.pages) && data.pages !== null && Object.values(data.pages).every(page => Number.isInteger(page) && page >= 0 && page < 100000)
  } catch { return false }
}
function parentOrigin() {
  try {
    const url = new URL(location.href)
    const origin = url.searchParams.get('parentOrigin') || new URL(document.referrer).origin
    return origins.has(origin) || origin === location.origin ? origin : null
  } catch { return null }
}
export function installParentReaderProgressBridge() {
  window.addEventListener('message', async event => {
    const data = event.data
    if (!data || !['study-reader-ready', 'study-reader-progress'].includes(data.type) || !profilePattern.test(data.profile || '')) return
    const frame = [...document.querySelectorAll('iframe[title="RAZ 绘本点读"]')].find(frame => frame.contentWindow === event.source)
    if (!frame) return
    const url = new URL(frame.src)
    if (event.origin !== url.origin || url.searchParams.get('profile') !== data.profile) return
    try {
      await browserStorage.ready()
      if (data.type === 'study-reader-ready') event.source.postMessage({ type: 'study-reader-seed', profile: data.profile, value: browserStorage.getItem(keyFor(data.profile)) }, event.origin)
      else if (valid(data.value)) await browserStorage.updateItem(keyFor(data.profile), existing =>
        !valid(existing) || Number(JSON.parse(data.value).updatedAt || 0) >= Number(JSON.parse(existing).updatedAt || 0) ? data.value : existing)
    } catch { /* Reader keeps its own saved copy if the parent's storage is full. */ }
  })
}
export async function initializeReaderProgressBridge() {
  await browserStorage.ready()
  const profile = new URLSearchParams(location.search).get('profile')
  const origin = parentOrigin()
  if (window.parent === window || !profilePattern.test(profile || '') || !origin || origin === location.origin) return Promise.resolve()
  return new Promise((resolve, reject) => {
    let timer
    const done = () => { clearTimeout(timer); window.removeEventListener('message', receive); resolve() }
    const receive = async event => {
      if (event.source !== window.parent || event.origin !== origin || event.data?.type !== 'study-reader-seed' || event.data.profile !== profile) return
      clearTimeout(timer)
      try {
        const incoming = event.data.value, key = keyFor(profile)
        if (valid(incoming)) await browserStorage.updateItem(key, existing => !valid(existing) || Number(JSON.parse(incoming).updatedAt || 0) >= Number(JSON.parse(existing).updatedAt || 0) ? incoming : existing)
      } catch (error) { reject(error) }
      done()
    }
    window.addEventListener('message', receive)
    timer = setTimeout(done, 1500)
    window.parent.postMessage({ type: 'study-reader-ready', profile }, origin)
  })
}
export function publishReaderProgress(value) {
  const profile = new URLSearchParams(location.search).get('profile'), origin = parentOrigin()
  if (window.parent !== window && origin && profilePattern.test(profile || '') && valid(value)) window.parent.postMessage({ type: 'study-reader-progress', profile, value }, origin)
}
