import { database } from '../lib/cloudbase'
import { getAdminUser, getCurrentUser, getGrowthToken } from '../lib/auth'
import { collectionCatalogSnapshot, setCollectionCatalog } from '../lib/collectionCatalogRegistry'
import { canEditCollectionItem, canDeleteCollectionItem, collectionItemChanges } from '../lib/collectionItemEditing'

let pending
let mutation = 0
const actor = () => getAdminUser() || getCurrentUser()
async function rpc(name, args = {}) {
  const user = actor(), token = getGrowthToken()
  if (!user || !token) throw new Error('请先登录后管理奖池')
  const { data, error } = await database.rpc(name, { p_user: user, p_token: token, ...args })
  if (error) throw new Error(error.message || '奖池服务暂不可用')
  if (actor() !== user || getGrowthToken() !== token) throw new Error('账号已切换，请重新打开奖池')
  return data
}
export async function loadCollectionCatalog() {
  const key = `${actor()}:${getGrowthToken()}`
  if (pending?.key === key) return pending.promise
  const started = mutation
  const promise = rpc('get_collection_catalog', { p_include_deleted: true, p_include_builtin: true }).then(data => {
    if (!Array.isArray(data)) throw new Error('奖池数据格式错误，请稍后重新加载')
    if (started === mutation) setCollectionCatalog(data)
    return data
  })
  pending = { key, promise }
  try { return await promise } finally { if (pending?.promise === promise) pending = null }
}
export async function publishCollectionItem(item, model, thumbnail) {
  const user = actor(), token = getGrowthToken()
  if (!user || !token) throw new Error('请先登录后管理奖池')
  if (!getAdminUser() && (item.targets?.length !== 1 || item.targets[0] !== user)) throw new Error('当前后台只能为本账号添加奖池')
  // Authorize before uploading. The server also checks scope when saving.
  await rpc('authorize_collection_import', { p_targets: item.targets })
  const bucket = database.storage.from('collectibles')
  // Stable per-import IDs make retrying a lost response idempotent.
  for (const [extension, bytes, contentType] of [['glb', model, 'model/gltf-binary'], ['png', thumbnail, 'image/png']]) {
    if (actor() !== user || getGrowthToken() !== token) throw new Error('账号已切换，请重新打开奖池')
    const { error } = await bucket.upload(`${user}/${item.id}.${extension}`, bytes, { upsert: true, contentType })
    if (error) throw new Error(`模型上传失败：${error.message || error}`)
  }
  if (actor() !== user || getGrowthToken() !== token) throw new Error('账号已切换，请重新打开奖池')
  const modelUrl = bucket.getPublicUrl(`${user}/${item.id}.glb`).data.publicUrl
  const imageUrl = bucket.getPublicUrl(`${user}/${item.id}.png`).data.publicUrl
  await rpc('publish_collection_item', { p_item: { ...item, modelUrl, imageUrl } })
  mutation++; pending = null
  await loadCollectionCatalog()
}

export async function updateCollectionItem(item, values) {
  const user = actor(), admin = getAdminUser()
  const changes = collectionItemChanges(values)
  if (!canEditCollectionItem(item, user, admin)) throw new Error('当前后台只能编辑本账号专属的奖品，其他奖品需要总管理员身份')
  if (!admin && (changes.targets?.length !== 1 || changes.targets[0] !== user)) throw new Error('当前后台只能为本账号添加奖池')
  const saved = await rpc('update_collection_item', { p_item_id: item.id, p_expected: item, p_changes: changes })
  if (!saved || saved.id !== item.id || typeof saved.name !== 'string') throw new Error('保存回执无效，请刷新奖池核对')
  // Apply the acknowledged metadata immediately; never touch any growth record.
  mutation++
  setCollectionCatalog(collectionCatalogSnapshot().map(entry => entry.id === saved.id ? saved : entry))
  return saved
}

export async function deleteCollectionItem(item) {
  if (!canDeleteCollectionItem(item, actor(), getAdminUser())) throw new Error('当前后台只能删除本账号专属的奖品，其他奖品需要总管理员身份')
  const saved = await rpc('delete_collection_item', { p_item_id: item.id, p_expected: item })
  if (!saved || saved.id !== item.id || saved.deleted !== true) throw new Error('删除回执无效，请刷新奖池核对')
  mutation++
  // Keep the definition for earned inventory, room models and draw history.
  setCollectionCatalog([...collectionCatalogSnapshot().filter(entry => entry.id !== saved.id), saved])
  return saved
}
