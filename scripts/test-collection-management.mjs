import assert from 'node:assert/strict'
import { adjustCollectionInventory } from '../src/lib/collectionManagement.js'

const profile = { inventory: { phoenix: 3, voyager: 1 }, lights: { phoenix: 2 }, slots: { 0: 'phoenix', 4: 'voyager', 7: 'phoenix' }, draws: [{ id: 'earned', itemId: 'phoenix' }], days: { today: { study: 'keep' } } }
const history = structuredClone(profile.draws), days = structuredClone(profile.days)
assert.equal(adjustCollectionInventory(profile, 'phoenix', -1), 2)
assert.equal(profile.lights.phoenix, 1)
assert.equal(profile.slots[0], 'phoenix')
adjustCollectionInventory(profile, 'phoenix', -1)
assert.equal(profile.lights.phoenix, 0)
adjustCollectionInventory(profile, 'phoenix', -1)
assert.equal(profile.inventory.phoenix, undefined)
assert.equal(profile.lights.phoenix, undefined)
assert.deepEqual(profile.slots, { 4: 'voyager' })
adjustCollectionInventory(profile, 'phoenix', 3)
assert.equal(profile.inventory.phoenix, 3)
assert.equal(profile.lights.phoenix, undefined, 'Adding copies does not auto-upgrade lights')
assert.deepEqual(profile.draws, history)
assert.deepEqual(profile.days, days)
assert.equal(profile.inventory.voyager, 1)
for (const delta of [0, NaN, Infinity, .5, -4, Number.MAX_SAFE_INTEGER]) assert.throws(() => adjustCollectionInventory(profile, 'phoenix', delta))
assert.throws(() => adjustCollectionInventory(profile, 'unknown', 1))
console.log('PASS: counts, light downgrade, removing all placements, preserving other items/study/history, invalid quantities.')
