import { browserStorage } from '../lib/browserStorage.js'
import { database } from '../lib/cloudbase.js'
import { requireCurrentUser, getCurrentUser, isAdminActing } from '../lib/auth'

// 手绘作品单独走一条本地队列：IndexedDB 先落地，后台逐张同步到 learner_word_sketches。
// 画作不会进入 wordAnswerOutbox 或 days[date]，作答队列里只有选项快照。
const prefix = 'study-word-sketch-v1:'
// 迁移脚本对 sketch_data 的上限；超出时先缩放再压缩，仍超出则拒绝保存。
export const MAX_SKETCH_LENGTH = 65536
let running = null
let timer = null
let retryMs = 2000
let syncError = ''
let activeUser = null
function notify() { window.dispatchEvent(new Event('study-word-sketch-sync-changed')) }
const keyFor = (user, wordId) => `${prefix}${user}:${wordId}`
const readRecord = (user, wordId) => JSON.parse(browserStorage.getItem(keyFor(user, wordId)) || 'null')
export async function getSketchedWordIds(user = requireCurrentUser()) {
  await browserStorage.refresh(`${prefix}${user}:`)
  const localIds = Object.keys(localSketchMap(user))
  const cloudIds = []
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await database.from('learner_word_sketches').select('word_id')
      .eq('learner_id', user).order('word_id').range(offset, offset + 499)
    if (error) {
      const missingTable = ['PGRST205', '42P01'].includes(error.code)
        || /could not find the table ['"]public\.learner_word_sketches['"] in the schema cache/i.test(error.message || '')
      if (missingTable) return new Set(localIds)
      throw error
    }
    cloudIds.push(...(data || []).map(row => row.word_id))
    if ((data || []).length < 500) break
  }
  return new Set([...localIds, ...cloudIds])
}
function entries(user) {
  return browserStorage.keys(`${prefix}${user}:`).map(key => ({ key, ...JSON.parse(browserStorage.getItem(key)) }))
    .sort((a, b) => a.savedAt.localeCompare(b.savedAt) || a.key.localeCompare(b.key))
}

export function localSketchMap(user = requireCurrentUser()) {
  const map = {}
  if (isAdminActing()) return map
  for (const record of entries(user)) if (record.sketch) map[record.wordId] = record.sketch
  return map
}

export async function saveWordSketchLocal(wordId, spelling, sketch) {
  if (isAdminActing()) return
  const user = requireCurrentUser()
  const record = { wordId, spelling, sketch, savedAt: new Date().toISOString(), synced: false }
  await browserStorage.setItem(keyFor(user, wordId), JSON.stringify(record))
  kickSketchSync()
  return record
}

// 进入背词页时把云端画作合并进本地缓存。未同步的本机新作优先于云端旧图。
// 云端读取失败（例如迁移尚未执行）时退回本地缓存，不影响手绘和答题。
export async function loadWordSketches(words, user = requireCurrentUser()) {
  const local = localSketchMap(user)
  if (isAdminActing() || !words.length) return local
  const ids = [...new Set(words.map(word => word.id).filter(Boolean))]
  try {
    await browserStorage.refresh(`${prefix}${user}:`)
    const { data, error } = await database.from('learner_word_sketches').select('word_id,sketch_data,updated_at').eq('learner_id', user).in('word_id', ids)
    if (error) throw error
    if (getCurrentUser() !== user) return localSketchMap(user)
    const spellings = new Map(words.map(word => [word.id, word.spelling]))
    const writes = []
    for (const row of data || []) {
      const record = readRecord(user, row.word_id)
      if ((record && !record.synced) || record?.sketch === row.sketch_data) continue
      writes.push([keyFor(user, row.word_id), JSON.stringify({ wordId: row.word_id, spelling: spellings.get(row.word_id) || '', sketch: row.sketch_data, savedAt: row.updated_at, synced: true })])
    }
    if (writes.length) await browserStorage.batch(writes)
  } catch { /* Local sketches remain usable; the next visit retries. */ }
  return localSketchMap(user)
}

export function sketchSyncStatus() {
  const user = getCurrentUser()
  if (user !== activeUser) { syncError = ''; activeUser = user }
  const pending = user && !isAdminActing() ? entries(user).filter(record => !record.synced).length : 0
  return { pending, error: syncError, syncing: !!running && pending > 0 }
}

export async function flushSketchSync() {
  if (running) return running
  if (!getCurrentUser() || isAdminActing() || navigator.onLine === false) return
  const user = requireCurrentUser()
  activeUser = user
  clearTimeout(timer)
  running = (async () => {
    const work = async () => {
      await browserStorage.refresh(`${prefix}${user}:`)
      for (const record of entries(user).filter(item => !item.synced).slice(0, 8)) {
        if (getCurrentUser() !== user) return
        // One row per request keeps each payload at the sketch size limit and
        // preserves partial progress when a later sketch fails.
        const { error } = await database.from('learner_word_sketches').upsert({
          learner_id: user, word_id: record.wordId, sketch_data: record.sketch, updated_at: record.savedAt
        }, { onConflict: 'learner_id,word_id' })
        if (error) throw error
        if (getCurrentUser() !== user) return
        await browserStorage.setItem(record.key, JSON.stringify({ ...record, synced: true }))
        notify()
      }
    }
    if (navigator.locks) await navigator.locks.request(`${prefix}${user}`, work)
    else await work()
    syncError = ''; retryMs = 2000
  })().catch(error => {
    if (getCurrentUser() === user) syncError = error?.message || '画作同步暂时失败'
    retryMs = Math.min(30000, retryMs * 2)
  }).finally(() => {
    running = null
    notify()
    if (getCurrentUser() && !isAdminActing() && (syncError || sketchSyncStatus().pending)) timer = setTimeout(kickSketchSync, retryMs)
  })
  notify()
  return running
}
export function kickSketchSync() { void flushSketchSync() }
window.addEventListener('online', kickSketchSync)
window.addEventListener('study-storage-changed', event => {
  if (event.detail?.keys?.some(key => key.startsWith(prefix))) { notify(); kickSketchSync() }
})

function canvasDataUrl(canvas, type, quality) {
  const url = canvas.toDataURL(type, quality)
  return url.startsWith(`data:${type}`) ? url : ''
}
// 手绘画布只有黑白线条，WebP 0.72 通常 3-8KB；浏览器不支持 WebP 时退回 PNG。
export function exportCompressedSketch(canvas) {
  const webp = canvasDataUrl(canvas, 'image/webp', 0.72)
  let url = webp || canvasDataUrl(canvas, 'image/png')
  if (url.length > MAX_SKETCH_LENGTH && canvas.width > 200) {
    const smaller = document.createElement('canvas')
    smaller.width = smaller.height = 200
    smaller.getContext('2d').drawImage(canvas, 0, 0, 200, 200)
    url = (webp && canvasDataUrl(smaller, 'image/webp', 0.6)) || canvasDataUrl(smaller, 'image/png')
  }
  if (!url || url.length > MAX_SKETCH_LENGTH) throw new Error('画作太大，无法保存，请简化后重试。')
  return url
}
