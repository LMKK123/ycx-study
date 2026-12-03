import { publicAssetUrl } from '../lib/publicAssets.js'
import { collectionCatalogSnapshot } from '../lib/collectionCatalogRegistry.js'
// Add an entry and an optional /public/collectibles/*.glb model to extend the room.
// IDs are permanent save-game keys. Never reuse or rename an existing ID.
export const QUALITIES = [
  { id: 'white', name: '白 · 普通', color: '#cbd5da', probability: 50 },
  { id: 'green', name: '绿 · 精良', color: '#79c694', probability: 28 },
  { id: 'blue', name: '蓝 · 稀有', color: '#75b6ef', probability: 15 },
  { id: 'gold', name: '金 · 史诗', color: '#eec566', probability: 6 },
  { id: 'red', name: '红 · 传说', color: '#ee7d78', probability: 1 }
]
export const COLLECTIBLES = [
  { id: 'voyager', name: '远行手提箱', quality: 'white', shape: 'case', color: '#997755', description: '把今天学到的知识，装进行囊。' },
  { id: 'little-planet', name: '桌上行星', quality: 'white', shape: 'planet', color: '#a8bbb0', description: '每一圈轨道，都是一次温柔的重复。' },
  { id: 'memory-book', name: '记忆之书', quality: 'white', shape: 'book', color: '#b48563', description: '每一页，都留下了认真学习的痕迹。' },
  { id: 'forest-vase', name: '林间陶瓶', quality: 'green', shape: 'vase', color: '#8eac85', description: '收藏一小片森林的安静。' },
  { id: 'explorer', name: '探索者望远镜', quality: 'green', shape: 'telescope', color: '#adbc96', description: '好奇心，让远方近了一点。' },
  { id: 'ocean-crystal', name: '深海晶簇', quality: 'blue', shape: 'crystal', color: '#72b8cd', description: '从深海带回的一束蓝色微光。' },
  { id: 'moon-clock', name: '月相时计', quality: 'blue', shape: 'clock', color: '#8babc8', description: '记录坚持，也为休息留出时间。' },
  { id: 'sun-instrument', name: '日曜天球仪', quality: 'gold', shape: 'armillary', color: '#e4be68', description: '小小的书桌，也能容下整个宇宙。' },
  { id: 'golden-cup', name: '曙光奖杯', quality: 'gold', shape: 'cup', color: '#dabb6f', description: '献给每一次重新尝试的勇气。' },
  // Keep the existing save key so owned copies, lights, slots and draw history update together.
  { id: 'phoenix', name: '战术毛毛虫', quality: 'red', shape: 'caterpillar', color: '#76b8cf', description: '戴好战术头盔的小小探索者，带着勇气继续前进。', imageUrl: publicAssetUrl('collectibles/tactical-caterpillar-original-v2.png'), modelUrl: publicAssetUrl('collectibles/tactical-caterpillar-original-v2.glb'), roomRotationY: Math.PI / 2 },
  { id: 'paper-plane', name: '纸翼信使', season: 2, quality: 'white', shape: 'paper-plane', color: '#cadbdc', description: '把一个小小的想法，折成飞向远方的翅膀。' },
  { id: 'pencil-cup', name: '彩铅笔筒', season: 2, quality: 'white', shape: 'pencil-cup', color: '#d79a67', description: '五颜六色的笔尖，准备画出下一个好点子。' },
  { id: 'sailboat', name: '乘风帆船', season: 2, quality: 'white', shape: 'sailboat', color: '#73a9b5', description: '扬起小帆，把每一天的进步送向新海岸。' },
  { id: 'camera', name: '胶片相机', season: 2, quality: 'white', shape: 'camera', color: '#9a8879', description: '咔嚓一声，收藏发现新知识的瞬间。' },
  { id: 'cactus', name: '沙漠花园', season: 2, quality: 'green', shape: 'cactus', color: '#7daa80', description: '慢慢长大，也能在自己的季节开花。' },
  { id: 'windmill', name: '田野风车', season: 2, quality: 'green', shape: 'windmill', color: '#a7b886', description: '让好奇的风，推着四片叶子轻轻转动。' },
  { id: 'teapot', name: '午后茶壶', season: 2, quality: 'green', shape: 'teapot', color: '#8fb5ac', description: '认真之后歇一歇，让灵感在茶香里冒泡。' },
  { id: 'mushroom-house', name: '蘑菇小屋', season: 2, quality: 'green', shape: 'mushroom-house', color: '#c77d62', description: '林间亮着一扇小窗，等你带来今天的新故事。' },
  { id: 'rocket', name: '星航火箭', season: 2, quality: 'blue', shape: 'rocket', color: '#84b8d2', description: '倒数三秒，带着勇气和问题一起出发。' },
  { id: 'submarine', name: '深潜探测艇', season: 2, quality: 'blue', shape: 'submarine', color: '#d4b66b', description: '穿过深蓝海水，寻找还没有见过的答案。' },
  { id: 'jellyfish', name: '流光水母', season: 2, quality: 'blue', shape: 'jellyfish', color: '#9a9ddd', description: '柔软的触须，牵着深海里一串闪亮的梦。' },
  { id: 'snow-globe', name: '极地雪景球', season: 2, quality: 'blue', shape: 'snow-globe', color: '#9bcbd3', description: '把一场安静的雪，留在掌心的小小世界。' },
  { id: 'castle', name: '晨曦城堡', season: 2, quality: 'gold', shape: 'castle', color: '#d9bd78', description: '一块块积累的知识，筑成迎接晨光的城堡。' },
  { id: 'airship', name: '云端飞艇', season: 2, quality: 'gold', shape: 'airship', color: '#d7ad66', description: '乘着金色气囊，去云朵背后看看。' },
  { id: 'hourglass', name: '星砂沙漏', season: 2, quality: 'gold', shape: 'hourglass', color: '#dcb96c', description: '一粒星砂，一点收获，时间会看见你的坚持。' },
  { id: 'mechanical-owl', name: '发条猫头鹰', season: 2, quality: 'gold', shape: 'mechanical-owl', color: '#bd9a5a', description: '转动发条，睁大眼睛，把世界看得更仔细。' },
  { id: 'dragon', name: '赤焰幼龙', season: 2, quality: 'red', shape: 'dragon', color: '#bd665f', description: '还不会喷大火的小龙，已经学会勇敢尝试。' },
  { id: 'phoenix-bird', name: '不灭火鸟', season: 2, quality: 'red', shape: 'phoenix-bird', color: '#e8a052', description: '每一次重新振翅，都闪着比昨天更亮的光。' },
  { id: 'moon-palace', name: '月宫琼楼', season: 2, quality: 'red', shape: 'moon-palace', color: '#b1bddc', description: '月牙托起一座宫殿，盛满遥远又温柔的想象。' },
  { id: 'star-whale', name: '星海鲸', season: 2, quality: 'red', shape: 'star-whale', color: '#778dc9', description: '游过星河的鲸，把所有小小的梦想背在身上。' }
]
export const qualityOf = id => QUALITIES.find(q => q.id === id) || QUALITIES[0]
export function collectionPoolItems() {
  const catalog = collectionCatalogSnapshot(), ids = new Set(catalog.map(item => item.id))
  return [...COLLECTIBLES.filter(item => !ids.has(item.id)).map(item => ({ ...item, builtin: true, season: item.season || 1, targets: null })), ...catalog]
}
export const collectibleOf = (id, username = '') => builtinItemsForUser(String(username || '').trim().toLowerCase()).find(item => item.id === id) || collectionCatalogSnapshot().find(item => item.id === id)
// A presentation override keeps the earned save key and rarity unchanged.
const YCJ_COLLECTIBLES = COLLECTIBLES.map(item => item.id === 'phoenix' ? {
  id: item.id, quality: item.quality, name: '金色大便', shape: 'golden-poop', color: '#efbd35',
  description: '金光闪闪的特别珍藏，头顶还飘着一缕缕烟。'
} : item)
const LZH_COLLECTIBLES = COLLECTIBLES.map(item => item.id === 'phoenix' ? {
  ...item, name: '毛绒小伙伴', shape: 'fluffy-friend', color: '#d8bba4',
  description: '软乎乎的小伙伴，陪你收藏每一天的进步。',
  imageUrl: publicAssetUrl('collectibles/fluffy-little-friend-v1.png'),
  modelUrl: publicAssetUrl('collectibles/fluffy-little-friend-v1.glb'), roomRotationY: 0
} : item)
const builtinItemsForUser = user => user === 'ycj' ? YCJ_COLLECTIBLES : user === 'lzh' ? LZH_COLLECTIBLES : COLLECTIBLES
const userCatalogs = new Map()
let cachedCatalog
export function collectiblesForUser(username) {
  const user = String(username || '').trim().toLowerCase()
  const catalog = collectionCatalogSnapshot()
  if (cachedCatalog !== catalog) { userCatalogs.clear(); cachedCatalog = catalog }
  if (userCatalogs.has(user)) return userCatalogs.get(user)
  const base = builtinItemsForUser(user)
  const retired = new Set(catalog.filter(item => item.deleted).map(item => item.id))
  const activeBase = retired.size ? base.filter(item => !retired.has(item.id)) : base
  const extra = catalog.filter(item => !item.builtin && !item.deleted && (!item.targets || item.targets.includes(user)))
  const result = extra.length ? [...activeBase, ...extra] : activeBase
  userCatalogs.set(user, result)
  return result
}
// Changes to a prize's audience affect future draws, not ownership already earned.
export function collectionItemsForUser(username, inventory = {}) {
  const eligible = collectiblesForUser(username)
  const ids = new Set(eligible.map(item => item.id))
  // Resolve owned built-ins through the user's presentation, including phoenix variants.
  const definitions = [...builtinItemsForUser(String(username || '').trim().toLowerCase()), ...collectionCatalogSnapshot().filter(item => !item.builtin)]
  const archived = definitions.filter(item => inventory[item.id] > 0 && !ids.has(item.id))
  return archived.length ? [...eligible, ...archived] : eligible
}
export function lightLevel(count = 0) { return Math.max(0, Math.min(2, count - 1)) }
export function drawCollectible(random = Math.random, season = null, items = COLLECTIBLES) {
  let value = random() * 100
  let quality = QUALITIES.at(-1)
  for (const candidate of QUALITIES) {
    value -= candidate.probability
    if (value < 0) { quality = candidate; break }
  }
  const retired = new Set(collectionCatalogSnapshot().filter(item => item.deleted).map(item => item.id))
  const pool = items.filter(item => !item.deleted && !retired.has(item.id) && item.quality === quality.id && (season == null || (item.season || 1) === season))
  if (!pool.length) throw new Error('本赛季藏品尚未开放，抽奖机会会保留。')
  return pool[Math.min(pool.length - 1, Math.floor(random() * pool.length))]
}
