import { collectibleOf } from '../data/collectibles.js'

export function adjustCollectionInventory(state, itemId, delta) {
  if (!collectibleOf(itemId)) throw new Error('无效藏品')
  if (!Number.isSafeInteger(delta) || !delta) throw new Error('请输入有效的调整数量')
  state.inventory ||= {}
  state.slots ||= {}
  state.lights ||= {}
  const count = state.inventory[itemId] || 0
  const next = count + delta
  if (!Number.isSafeInteger(next) || next < 0) throw new Error('藏品数量已变化，请刷新后再调整')
  if (next > 0) {
    state.inventory[itemId] = next
    // Adding copies unlocks upgrades but does not automatically award them.
    if (state.lights[itemId] != null) state.lights[itemId] = Math.min(state.lights[itemId], Math.max(0, Math.min(2, next - 1)))
  } else {
    delete state.inventory[itemId]
    delete state.lights[itemId]
    for (const slots of Object.values(state.seasonSlots || {})) for (const [slot, id] of Object.entries(slots)) if (id === itemId) delete slots[slot]
    for (const [slot, id] of Object.entries(state.slots)) if (id === itemId) delete state.slots[slot]
  }
  return next
}

export function collectionSnapshot(state = {}) {
  return structuredClone({ inventory: state.inventory || {}, slots: state.slots || {}, seasonSlots: state.seasonSlots || {}, lights: state.lights || {} })
}
