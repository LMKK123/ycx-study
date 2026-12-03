import { canPlaceCollectible } from './collectionSlots.js'
// All dates before November 2026 belong to S1; later months use Shanghai time.
export function currentCollectionSeason(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit' }).formatToParts(date)
  return Math.max(1, (Number(parts.find(p => p.type === 'year').value) - 2026) * 12 + Number(parts.find(p => p.type === 'month').value) - 9)
}
export function seasonLabel(season) {
  if (season === 1) return 'S1 · 2026.11 之前'
  const date = new Date(Date.UTC(2026, 8 + season, 1))
  return `S${season} · ${date.getUTCFullYear()}.${String(date.getUTCMonth() + 1).padStart(2, '0')}`
}
export const itemSeason = item => item.season || 1
export const seasonItems = (items, season) => items.filter(item => itemSeason(item) === season)
export function seasonSlots(state, season, items) {
  const available = new Map(seasonItems(items, season).map(item => [item.id,item]))
  return Object.fromEntries(Object.entries(state.seasonSlots?.[season] || state.slots || {}).filter(([slot, id]) => available.has(id) && state.inventory?.[id] > 0 && canPlaceCollectible(Number(slot),available.get(id),season)))
}
export function sortedCollection(items, inventory) {
  const rank = { red: 0, gold: 1, blue: 2, green: 3, white: 4 }
  return [...items].sort((a, b) => Number(!!inventory[b.id]) - Number(!!inventory[a.id]) || rank[a.quality] - rank[b.quality])
}
export function collectionCounts(state, items, season) {
  const owned = items.filter(item => state.inventory?.[item.id] > 0)
  return { season: owned.filter(item => itemSeason(item) === season).length, red: owned.filter(item => item.quality === 'red').reduce((sum, item) => sum + state.inventory[item.id], 0) }
}
