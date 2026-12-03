import { currentCollectionSeason, itemSeason, seasonSlots } from '../lib/collectionSeasons.js'
import { canPlaceCollectible, slotQuality } from '../lib/collectionSlots.js'
import { qualityOf, collectiblesForUser, collectionItemsForUser } from '../data/collectibles'
import { loadCollectionCatalog } from './collectionCatalog'
import { browserStorage } from '../lib/browserStorage.js'
import { database } from '../lib/cloudbase'
import { requireCurrentUser, isAdminActing, getAdminUser, getCurrentUser, getGrowthToken, invalidateGrowthSession } from '../lib/auth'
import { adjustCollectionInventory, collectionSnapshot } from '../lib/collectionManagement.js'
import { mergeLegacyGrowth, migrationId } from '../lib/growthMigration'
import { drawCollectible, collectibleOf } from '../data/collectibles'
import { toStudyKey } from '../utils/date'
import { trackCloudOperation } from './cloudSync'
import { readGrowthRecord, saveGrowthRecord, backupGrowthRecord, cachedGrowthRecord } from '../lib/growthStorage'
import { growthChanges } from '../lib/wordAnswerSync'

const prefix = 'study-growth-v1:'
const modes = new Map()
const chains = new Map()
const pendingReads = new Map()
export const emptyGrowth = () => ({ days: {}, inventory: {}, slots: {}, lights: {}, draws: [], units: [], spelling: {}, courseSessions: {} })
export const getStorageMode = () => modes.get(getCurrentUser()) || 'cloud'
async function readLocal(user) {
  return await readGrowthRecord(user) || { revision: 0, data: emptyGrowth() }
}
async function growthRpc(name, user, args = {}) {
  const token = getGrowthToken()
  if (!token) { await invalidateGrowthSession(); throw new Error('请重新登录一次，验证后自动同步原有收藏。') }
  const response = await database.rpc(name, { p_user: user, p_token: token, ...args })
  if (response.error?.code === '28000') { await invalidateGrowthSession(); throw new Error('云端登录已过期，请重新登录，原有收藏仍会保留。') }
  return response
}
async function read(user, allowLocal) {
  const local = allowLocal ? await readLocal(user) : null
  const known = local?.synced === true && local.data && Number.isInteger(local.revision) ? local : null
  const { data, error } = await growthRpc('get_study_growth_since', user, { p_revision: known?.revision ?? null })
  if (error) {
    if (allowLocal && ['PGRST202', 'PGRST205', '42P01'].includes(error.code)) {
      const local = await readLocal(user)
      if (!local.data) throw new Error('云端暂不可用，本机缓存无法读取，请保留网站数据并稍后重试。')
      modes.set(user, 'local')
      return { ...local, localOnly: true }
    }
    throw error
  }
  modes.set(user, 'cloud')
  if (data?.unchanged) {
    if (!known || data.revision !== known.revision) throw new Error('学习档案版本不匹配，请重新同步。')
    return { data: known.data, revision: known.revision }
  }
  return data || { revision: 0, data: emptyGrowth() }
}
async function cache(user, row, allowLocal) {
  if (!allowLocal) return
  const current = cachedGrowthRecord(user)
  if (current?.revision === row.revision && current.synced === !row.localOnly && current.data === row.data) return
  await saveGrowthRecord(user, { data: row.data, revision: row.revision, synced: !row.localOnly })
}
function serialized(user, run) {
  const task = async () => {
    if (!globalThis.navigator?.locks) return run()
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 30000)
    try {
      return await navigator.locks.request(prefix + user, { signal: controller.signal }, () => {
        clearTimeout(timer)
        return run()
      })
    } catch (error) {
      if (controller.signal.aborted) throw new Error('其他页面正在同步，请稍后重新加载。')
      throw error
    } finally { clearTimeout(timer) }
  }
  const chain = chains.get(user) || Promise.resolve()
  const pending = chain.then(task, task)
  const settled = pending.catch(() => {})
  chains.set(user, settled)
  settled.then(() => { if (chains.get(user) === settled) chains.delete(user) })
  return pending
}
async function syncedRow(user, allowLocal) {
  const local = allowLocal ? await readLocal(user) : null
  const pending = local && local.synced !== true && browserStorage.getItem(prefix + user)
  // A developer preview must never import this computer's legacy records.
  const preview = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)
  const id = pending && !preview ? await migrationId(local.data) : null
  const allowCache = allowLocal && !(preview && pending)
  for (let attempt = 0; attempt < 5; attempt++) {
    const row = await read(user, allowLocal)
    if (row.localOnly) return row
    if (!id || row.data._localImports?.[id]) { await cache(user, row, allowCache); return { ...row, preserveLocal: !allowCache } }
    // Keep the original snapshot even if saving succeeds but its response is lost.
    await backupGrowthRecord(user, id, local)
    const data = mergeLegacyGrowth(row.data, local.data)
    data._localImports = { ...data._localImports, [id]: new Date().toISOString() }
    modes.set(user, 'pending')
    const response = await growthRpc('save_study_growth_secure', user, { p_revision: row.revision, p_data: data })
    if (response.error) throw response.error
    if (!response.data) continue
    const saved = { data, revision: row.revision + 1 }
    await cache(user, saved, allowLocal)
    modes.set(user, 'cloud')
    window.dispatchEvent(new Event('study-growth-changed'))
    return saved
  }
  throw new Error('另一个设备正在保存，请稍后再试。')
}
export async function getGrowth() {
  const user = requireCurrentUser(), allowLocal = !isAdminActing()
  const key = `${user}:${allowLocal}`
  let pending = pendingReads.get(key)
  if (!pending) {
    let confirmed = false
    pending = trackCloudOperation(user, 'growth-check', () => serialized(user, async () => {
      const row = await syncedRow(user, allowLocal)
      confirmed = !row.localOnly && (!allowLocal || !row.preserveLocal)
      return { ...emptyGrowth(), ...row.data }
    }), { checking: true, confirmed: () => confirmed })
    pendingReads.set(key, pending)
  }
  try { return structuredClone(await pending) }
  finally { if (pendingReads.get(key) === pending) pendingReads.delete(key) }
}
function collectionManager(user, expectedActor) {
  if (!/^[a-z0-9_-]{1,32}$/.test(user || '')) throw new Error('无效学生账号')
  const admin = getAdminUser(), current = getCurrentUser()
  const actor = admin ? `admin:${admin}` : current === user ? `student:${current}` : null
  if (!actor || (expectedActor && actor !== expectedActor)) throw new Error('请在当前学生后台管理藏品，管理其他学生需要管理员身份')
  return actor
}
export async function getStudentCollection(user) {
  const actor = collectionManager(user)
  return serialized(user, async () => {
    collectionManager(user, actor)
    const row = await read(user, false)
    collectionManager(user, actor)
    return collectionSnapshot(row.data)
  })
}
export async function adjustStudentCollectible(user, itemId, delta) {
  const actor = collectionManager(user)
  return trackCloudOperation(user, 'collection-admin', () => serialized(user, async () => {
    for (let attempt = 0; attempt < 5; attempt++) {
      collectionManager(user, actor)
      // Always read the server: never import an administrator's local cache.
      const row = await read(user, false)
      if (!collectionItemsForUser(user, row.data?.inventory).some(item => item.id === itemId)) throw new Error('此藏品不在该学生的奖池或已有收藏中')
      const next = structuredClone(row.data || {})
      adjustCollectionInventory(next, itemId, delta)
      collectionManager(user, actor)
      const response = await growthRpc('save_study_growth_changes', user, { p_revision: row.revision, p_changes: growthChanges(row.data || {}, next) })
      if (response.error) throw response.error
      if (!response.data) continue
      window.dispatchEvent(new Event('study-growth-changed'))
      return collectionSnapshot(next)
    }
    throw new Error('学生正在同步收藏，请刷新后再试')
  }))
}
export async function updateGrowth(mutate, { commit } = {}) {
  const user = requireCurrentUser()
  const allowLocal = !isAdminActing()
  // A subsequent read must wait behind this write, not reuse an older read.
  pendingReads.delete(`${user}:${allowLocal}`)
  const run = async () => {
    let optimistic = allowLocal ? await readLocal(user) : null
    for (let attempt = 0; attempt < 5; attempt++) {
      const reuse = optimistic?.synced === true && optimistic.data && Number.isInteger(optimistic.revision)
      const row = reuse ? optimistic : await syncedRow(user, allowLocal)
      optimistic = null
      if (getCurrentUser() !== user) throw new Error('账号已切换，请重新进入学习。')
      if (commit && row.localOnly) throw new Error('云端暂不可用，答题记录将在恢复后补传。')
      const next = { ...emptyGrowth(), ...structuredClone(row.data) }
      const result = mutate(next)
      const changes = growthChanges(row.data, next)
      // No-op saves still validate a cached revision, but never upload history.
      if (!changes.length && !commit) {
        if (reuse) { attempt--; continue }
        return { state: next, result }
      }
      const saved = { data: next, revision: row.revision + 1, localOnly: row.localOnly }
      if (!row.localOnly) {
        const operation = commit?.(row.data, next, result, changes)
        const response = await growthRpc(operation?.name || 'save_study_growth_changes', user,
          operation ? { p_revision: row.revision, ...operation.args } : { p_revision: row.revision, p_changes: changes })
        if (response.error) {
          if (reuse && ['PGRST202', 'PGRST205', '42P01'].includes(response.error.code)) continue
          throw response.error
        }
        if (!response.data) continue
        modes.set(user, 'cloud')
      }
      await cache(user, saved, allowLocal && !row.preserveLocal)
      window.dispatchEvent(new Event('study-growth-changed'))
      return { state: next, result }
    }
    throw new Error('另一个设备正在保存，请稍后再试。')
  }
  return trackCloudOperation(user, 'growth', () => serialized(user, run), { confirmed: () => modes.get(user) === 'cloud' })
}

// Server transactions share the same local write queue as normal growth saves.
// Their returned revision must replace the cache before a subsequent CAS write.
export async function runGrowthOperation(name, args) {
  const user = requireCurrentUser(), allowLocal = !isAdminActing()
  pendingReads.delete(`${user}:${allowLocal}`)
  return trackCloudOperation(user, 'growth-operation', () => serialized(user, async () => {
    if (getCurrentUser() !== user) throw new Error('账号已切换，请重新进入学习。')
    // Import any legacy local profile before the server edits its daily plan.
    if (allowLocal && browserStorage.getItem(prefix + user) && (await readLocal(user)).synced !== true) {
      await syncedRow(user, allowLocal)
    }
    const response = await growthRpc(name, user, args)
    if (getCurrentUser() !== user) throw new Error('账号已切换，请重新进入学习。')
    if (!response.error && response.data?.growth) {
      await cache(user, response.data.growth, allowLocal)
      window.dispatchEvent(new Event('study-growth-changed'))
    }
    return response
  }), { confirmed: response => !response.error && modes.get(user) !== 'local' })
}
export const REWARDS = [
  { id: 'words', name: '完成每日单词', short: '单词打卡' },
  { id: 'exercises', name: '完成每日练习', short: '习题打卡' },
  { id: 'all', name: '完成今日全部任务', short: '全部完成' }
]
export async function syncDailyRewards(date, { words, exercises, course, tasks }) {
  if (date !== toStudyKey()) return
  const all = !words?.error && !exercises?.error && !course?.error && (tasks.length > 0 || words?.required || exercises?.required || course?.required) && tasks.every(t => t.completed) && (!words?.required || words.complete) && (!exercises?.required || exercises.complete) && (!course?.required || course.complete)
  const eligible = { words: !!words?.complete, exercises: !!exercises?.complete, all }
  return updateGrowth(state => {
    const day = state.days[date] ||= {}
    day.rewards ||= {}
    for (const [id, ok] of Object.entries(eligible)) if (ok) day.rewards[id] ||= { earnedAt: new Date().toISOString() }
  })
}
export function availableTickets(state) {
  return Object.entries(state.days).flatMap(([date, day]) => Object.entries(day.rewards || {}).filter(([, r]) => !r.used).map(([id]) => ({ date, id }))).sort((a, b) => a.date.localeCompare(b.date))
}
export async function drawReward() {
  await loadCollectionCatalog()
  const random = () => { const numbers = new Uint32Array(1); crypto.getRandomValues(numbers); return numbers[0] / 4294967296 }
  const item = drawCollectible(random, currentCollectionSeason(), collectiblesForUser(requireCurrentUser()))
  return updateGrowth(state => {
    const ticket = availableTickets(state)[0]
    if (!ticket) throw new Error('暂时没有抽奖机会，完成今天的学习后再来。')
    const entry = { id: crypto.randomUUID(), itemId: item.id, date: ticket.date, source: ticket.id, at: new Date().toISOString() }
    state.days[ticket.date].rewards[ticket.id].used = entry.id
    state.inventory[item.id] = (state.inventory[item.id] || 0) + 1
    state.draws.unshift(entry)
    return entry
  })
}
export async function placeCollectible(slot, itemId, season = currentCollectionSeason()) {
  if (!Number.isInteger(slot) || slot < 0 || slot >= 48) throw new Error('无效展位')
  const item = collectibleOf(itemId)
  return updateGrowth(state => {
    if (itemId && (!item || !(state.inventory[itemId] > 0))) throw new Error('还没有获得这件藏品')
    if (!Number.isInteger(season) || season < 1 || season > currentCollectionSeason()) throw new Error('无效赛季')
    if (itemId && itemSeason(item) !== season) throw new Error('这件藏品不属于当前赛季')
    if (itemId && !canPlaceCollectible(slot,item,season)) throw new Error(`此展位只能放入${qualityOf(slotQuality(slot,season)).name.split(' · ')[0]}色藏品`)
    state.seasonSlots ||= {}
    state.seasonSlots[season] = seasonSlots(state, season, collectionItemsForUser(requireCurrentUser(), state.inventory))
    const slots = state.seasonSlots[season]
    // A collection is displayed once. Duplicates upgrade its illumination.
    if (itemId) for (const [other, id] of Object.entries(slots)) if (id === itemId) delete slots[other]
    if (itemId) slots[slot] = itemId
    else delete slots[slot]
  })
}

export async function upgradeCollectible(itemId) {
  return updateGrowth(state => {
    const level = state.lights[itemId] || 0
    if (level >= 2 || (state.inventory[itemId] || 0) < level + 2) throw new Error('再获得一件同款藏品后即可升级灯光。')
    state.lights[itemId] = level + 1
  })
}
