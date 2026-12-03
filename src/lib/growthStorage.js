import { browserStorage } from './browserStorage.js'

const prefix = 'study-growth-v1:'
const snapshots = new Map()
export function cachedGrowthRecord(user) {
  const raw = browserStorage.getItem(prefix + user)
  if (!raw) return null
  const cached = snapshots.get(user)
  if (cached?.raw === raw) return cached.row
  const row = JSON.parse(raw)
  snapshots.set(user, { raw, row })
  return row
}
export async function readGrowthRecord(user) {
  await browserStorage.refresh(prefix + user, true)
  try { return cachedGrowthRecord(user) }
  catch { throw new Error('本机学习档案无法读取，请先导出备份后联系维护者。') }
}
export async function saveGrowthRecord(user, row) {
  try { await browserStorage.setItem(prefix + user, JSON.stringify(row)) }
  catch (error) {
    // The cloud receipt stays authoritative when optional caching fails.
    if (!row.synced) throw new Error('本机记录尚未保存，请保留页面并重试。', { cause: error })
    snapshots.set(user, { raw: browserStorage.getItem(prefix + user), row })
    return
  }
  snapshots.set(user, { raw: browserStorage.getItem(prefix + user), row })
}
export async function backupGrowthRecord(user, id, row) {
  await browserStorage.updateItem(`${prefix}backup:${user}:${id}`, existing => existing ?? JSON.stringify(row))
}
