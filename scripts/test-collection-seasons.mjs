import assert from 'node:assert/strict'
import {currentCollectionSeason,seasonLabel,seasonItems,seasonSlots,sortedCollection,collectionCounts} from '../src/lib/collectionSeasons.js'
import {COLLECTIBLES,drawCollectible} from '../src/data/collectibles.js'
import {adjustCollectionInventory} from '../src/lib/collectionManagement.js'
import {COLLECTION_SLOTS,slotQuality,canPlaceCollectible} from '../src/lib/collectionSlots.js'
assert.equal(currentCollectionSeason(new Date('2026-10-31T15:59:59Z')),1)
for (const date of ['2024-01-01T00:00:00Z', '2026-01-01T00:00:00Z', '2026-09-15T00:00:00Z']) assert.equal(currentCollectionSeason(new Date(date)),1)
assert.equal(seasonLabel(1),'S1 · 2026.11 之前')
assert.equal(currentCollectionSeason(new Date('2026-10-31T16:00:00Z')),2)
assert.equal(currentCollectionSeason(new Date('2026-12-31T16:00:00Z')),4)
assert.equal(seasonLabel(2),'S2 · 2026.11')
assert.equal(seasonItems(COLLECTIBLES,1).length,10)
assert.equal(seasonItems(COLLECTIBLES,2).length,20)
for(const season of [1,2]) for(const roll of [0,.5,.78,.93,.99]) {let n=0;const item=drawCollectible(()=>n++?0:roll,season);assert.equal(item.season||1,season)}
assert.throws(()=>drawCollectible(()=>0,3),/尚未开放/)
const state={inventory:{voyager:1,rocket:3,dragon:2},slots:{0:'voyager',1:'rocket'},lights:{rocket:2},seasonSlots:{2:{0:'rocket',2:'rocket',15:'dragon',44:'rocket'}}}
assert.deepEqual(seasonSlots(state,1,COLLECTIBLES),{0:'voyager'})
const snapshot=structuredClone(state)
assert.deepEqual(seasonSlots(state,2,COLLECTIBLES),{0:'rocket',15:'dragon'})
assert.deepEqual(state,snapshot,'Reading incompatible placements must preserve inventory, lights and original data')
assert.equal(COLLECTION_SLOTS.length,48)
assert.deepEqual(COLLECTION_SLOTS.map(slot=>slot.id),Array.from({length:48},(_,i)=>i))
const qualities=['white','green','blue','gold','red']
const byArea=[...COLLECTION_SLOTS].sort((a,b)=>a.width*a.height-b.width*b.height)
for(let i=1;i<byArea.length;i++) assert(qualities.indexOf(byArea[i].quality)>=qualities.indexOf(byArea[i-1].quality),'Larger bays must never require a lower quality')
for(const quality of qualities) assert(COLLECTION_SLOTS.filter(slot=>slot.quality===quality).length>=4,'Every S2 collectible must have its own compatible bay')
for(const slot of COLLECTION_SLOTS) for(const quality of qualities) {
  assert.equal(slotQuality(slot.id,1),null)
  assert(canPlaceCollectible(slot.id,{quality},1),'S1 keeps unrestricted placement')
  for(const season of [2,3,20]) assert.equal(canPlaceCollectible(slot.id,{quality},season),quality===slot.quality)
}
for(const slot of [-1,48,1.5,NaN,'0',null]) assert.equal(canPlaceCollectible(slot,{quality:'red'},2),false)
const sorted=sortedCollection(seasonItems(COLLECTIBLES,2),state.inventory)
assert.equal(sorted[0].id,'dragon');assert.equal(sorted[1].id,'rocket')
assert.equal(sorted.slice(2).length,18)
assert.deepEqual(collectionCounts(state,COLLECTIBLES,2),{season:2,red:2})
adjustCollectionInventory(state,'rocket',-3);assert.deepEqual(state.seasonSlots[2],{15:'dragon'})
console.log('PASS: Shanghai month boundary, S2 November, archive slots, season-only draws, empty-season protection, owned/rarity ordering and cleanup.')
