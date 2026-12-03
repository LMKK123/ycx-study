import { readStudySession } from './sessionFetch.js'

// Compatibility for the already published UI: keep canonical object addresses
// in learning records and resolve private media only when it is displayed.
export function installPrivateMediaResolver({ env, publishableKey }) {
  if (globalThis.__studyPrivateMediaResolver) return
  globalThis.__studyPrivateMediaResolver = true
  const base = 'https://' + env + '.api.tcloudbasegateway.com/v1/storages'
  const cache = new Map()
  const jobs = new WeakMap()
  const nativeSet = Element.prototype.setAttribute
  const privateKey = value => {
    try {
      const url = new URL(value, location.href)
      if (url.origin !== new URL(base).origin) return null
      const match = url.pathname.match(/^\/v1\/storages\/object\/public\/(media|study-private)\/(.+)$/)
      if (!match) return null
      const key = decodeURIComponent(match[2])
      if (key.split('/').some(part => !part || part === '.' || part === '..') || key.includes('\\')) return null
      if (match[1] === 'media' && /^(raz-reader|web-assets|tts)\//.test(key)) return null
      return key
    } catch { return null }
  }
  const signedUrl = async key => {
    const session = readStudySession()
    if (!session) throw new Error('附件需要登录后查看')
    const cacheKey = session.token + ':' + key
    const old = cache.get(cacheKey)
    if (old && old.expires > Date.now()) return old.promise
    const promise = (async () => {
      const encoded = key.split('/').map(encodeURIComponent).join('/')
      const response = await fetch(base + '/object/sign/study-private/' + encoded, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + publishableKey, 'Content-Type': 'application/json', 'X-Csrfcode': 'study-v1.' + session.token },
        body: JSON.stringify({ expiresIn: 300 }), signal: AbortSignal.timeout(12000)
      })
      if (!response.ok) throw new Error('附件访问被拒绝')
      const data = await response.json()
      const value = data.fullSignedURL || data.signedURL || data.signedUrl || data.url
      if (typeof value !== 'string') throw new Error('附件链接无效')
      const url = new URL(value, base + '/')
      if (url.protocol !== 'https:' || url.origin !== new URL(base).origin) throw new Error('附件链接来源无效')
      return url.href
    })()
    cache.set(cacheKey, { expires: Date.now() + 240000, promise })
    promise.catch(() => cache.delete(cacheKey))
    return promise
  }
  const resolve = (node, attr, original, key) => {
    let current = jobs.get(node)
    if (!current) { current = {}; jobs.set(node, current) }
    const ticket = {}
    current[attr] = ticket
    void signedUrl(key).then(url => {
      if (jobs.get(node)?.[attr] === ticket) {
        nativeSet.call(node, attr, url)
        node.removeAttribute('data-private-media-error')
      }
    }).catch(() => {
      if (jobs.get(node)?.[attr] === ticket) nativeSet.call(node, 'data-private-media-error', '需要登录或无权访问')
    })
  }
  const relevant = (node, attr) => /^(src|poster)$/.test(attr) || attr === 'href' && node.tagName === 'A'
  Element.prototype.setAttribute = function(attr, value) {
    const key = relevant(this, attr) && privateKey(String(value))
    if (key) { resolve(this, attr, value, key); return }
    if (relevant(this, attr) && jobs.get(this)) delete jobs.get(this)[attr]
    return nativeSet.call(this, attr, value)
  }
  for (const [type, attr] of [[HTMLImageElement,'src'],[HTMLMediaElement,'src'],[HTMLSourceElement,'src'],[HTMLVideoElement,'poster'],[HTMLAnchorElement,'href']]) {
    const descriptor = Object.getOwnPropertyDescriptor(type.prototype, attr)
    if (!descriptor?.set || !descriptor.configurable) continue
    Object.defineProperty(type.prototype, attr, { ...descriptor, set(value) {
      const key = privateKey(String(value))
      if (key) resolve(this, attr, value, key)
      else { if (jobs.get(this)) delete jobs.get(this)[attr]; descriptor.set.call(this, value) }
    } })
  }
  const visit = node => {
    if (!(node instanceof Element)) return
    for (const attr of ['src','poster',...(node.tagName === 'A' ? ['href'] : [])]) {
      const value = node.getAttribute(attr), key = value && privateKey(value)
      if (key) { node.removeAttribute(attr); resolve(node, attr, value, key) }
    }
    node.querySelectorAll('[src],[poster],a[href]').forEach(child => {
      for (const attr of ['src','poster',...(child.tagName === 'A' ? ['href'] : [])]) {
        const value = child.getAttribute(attr), key = value && privateKey(value)
        if (key) { child.removeAttribute(attr); resolve(child, attr, value, key) }
      }
    })
  }
  new MutationObserver(records => { for (const record of records) {
    if (record.type === 'attributes') visit(record.target)
    else record.addedNodes.forEach(visit)
  } }).observe(document.documentElement,{childList:true,subtree:true,attributes:true,attributeFilter:['src','poster','href']})
  visit(document.documentElement)
}

