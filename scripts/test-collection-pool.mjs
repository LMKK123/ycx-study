import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { prepareCollectionGlb, readCollectionGlbDocument } from '../src/lib/collectionGlbImport.js'
import { COLLECTIBLES, collectiblesForUser, collectionItemsForUser, collectibleOf, drawCollectible, collectionPoolItems } from '../src/data/collectibles.js'
import { collectionItemChanges, canEditCollectionItem, canDeleteCollectionItem } from '../src/lib/collectionItemEditing.js'
import { setCollectionCatalog } from '../src/lib/collectionCatalogRegistry.js'
import { seasonSlots } from '../src/lib/collectionSeasons.js'
import { COLLECTION_SLOTS } from '../src/lib/collectionSlots.js'

const own = { id: 'custom-lzh', name: '个人奖品', quality: 'red', season: 1, targets: ['lzh'] }
const shared = { id: 'custom-all', name: '公共奖品', quality: 'blue', season: 1, targets: null }
const snapshot = { inventory: { phoenix: 3 }, slots: { 5: 'phoenix' }, lights: { phoenix: 2 }, draws: [{ itemId: 'phoenix' }] }
const before = structuredClone(snapshot)
assert.equal(collectiblesForUser('other'), COLLECTIBLES)
setCollectionCatalog([own, shared])
assert.equal(collectiblesForUser(' LZH ').find(item => item.id === 'phoenix').name, '毛绒小伙伴')
assert.equal(collectiblesForUser('ycj').find(item => item.id === 'phoenix').shape, 'golden-poop')
assert.equal(collectiblesForUser('ycx').find(item => item.id === 'phoenix').name, '战术毛毛虫')
for (const user of ['lzh', 'ycj', 'ycx', 'future-student']) {
  const items = collectiblesForUser(user)
  assert(items.some(item => item.id === shared.id))
  assert.equal(items.some(item => item.id === own.id), user === 'lzh')
  assert.equal(collectiblesForUser(user), items, 'stable scene input between catalog changes')
  const roll = drawCollectible(() => .99999, 1, items)
  assert.equal(roll.id, user === 'lzh' ? own.id : 'phoenix')
}
assert.equal(collectibleOf(own.id), own)
assert.deepEqual(snapshot, before, 'catalog publication never grants inventory or changes rewards')
assert.deepEqual(seasonSlots({ inventory: { [own.id]: 1 }, slots: { 0: own.id } }, 1, collectiblesForUser('lzh')), { 0: own.id })
assert.equal(drawCollectible(() => .9999, 2, collectiblesForUser('lzh')).season, 2)
assert(canEditCollectionItem(own,'lzh',false))
assert(!canEditCollectionItem(shared,'lzh',false))
assert(!canEditCollectionItem(own,'ycx',false))
assert(canEditCollectionItem(shared,'teacher',true))
assert.deepEqual(collectionItemChanges({ name:'  新名称  ', description:'  新介绍  ', quality:'gold', season:'2', targets:['lzh','lzh'], id:'ignored' }), { name:'新名称', description:'新介绍', quality:'gold', season:2, targets:['lzh'] })
for (const patch of [{name:'  '},{name:'x'.repeat(81)},{description:'x'.repeat(501)},{quality:'invalid'},{season:1.5},{targets:[]},{targets:['../x']}]) assert.throws(() => collectionItemChanges({ name:'有效名称', description:'', quality:'red', season:1, targets:null, ...patch }))
const revised = { ...own, name:'改名的奖品', description:'新的介绍', quality:'green', targets:['ycx'] }
setCollectionCatalog([revised,shared])
assert(!collectiblesForUser('lzh').some(item => item.id === own.id), 'removed audience no longer draws this prize')
assert(collectionItemsForUser('lzh',{[own.id]:2}).some(item => item.id === own.id && item.name === revised.name), 'previous ownership retains current metadata')
assert(!collectionItemsForUser('lzh',{}).some(item => item.id === own.id))
assert.equal(collectibleOf(own.id).description, '新的介绍')
assert.deepEqual(seasonSlots({ inventory:{[own.id]:2},slots:{0:own.id} },1,collectionItemsForUser('lzh',{[own.id]:2})),{0:own.id})
const retired = {...own, deleted:true, modelUrl:'/original.glb', imageUrl:'/original.png'}
setCollectionCatalog([retired,shared])
assert(!collectiblesForUser('lzh').some(item => item.id === own.id), 'retired prizes never remain in draw eligibility')
assert.equal(drawCollectible(()=>.99999,1,collectiblesForUser('lzh')).id,'phoenix')
assert(collectionItemsForUser('lzh',{[own.id]:2}).some(item => item.id === own.id), 'retired earned copies remain visible')
assert.equal(collectibleOf(own.id).modelUrl,'/original.glb')
assert(!collectionItemsForUser('lzh',{}).some(item => item.id === own.id))
assert(!canEditCollectionItem(retired,'teacher',true))
setCollectionCatalog([])

const builtins = collectionPoolItems()
assert.equal(builtins.length,COLLECTIBLES.length)
for (const item of builtins) {
  assert(canDeleteCollectionItem(item,'teacher',true),`${item.id} supports deletion`)
  assert(!canDeleteCollectionItem(item,'lzh',false),'shared built-ins require admin')
  assert(!canEditCollectionItem(item,'teacher',true),'built-in deletion does not enable unsupported editing')
}
setCollectionCatalog([...builtins,own,shared])
assert.equal(collectiblesForUser('lzh').length,COLLECTIBLES.length+2,'server built-ins never duplicate local models')
assert.equal(collectionPoolItems().length,COLLECTIBLES.length+2)
const allRetired = builtins.map(item=>({...item,deleted:true}))
setCollectionCatalog(allRetired)
for (const user of ['lzh','ycj','ycx','future-student']) {
  assert.deepEqual(collectiblesForUser(user),[],'every built-in can leave future draws')
  const owned = collectionItemsForUser(user,{phoenix:3,voyager:1,castle:2})
  assert.equal(owned.length,3)
  assert.equal(owned.find(item=>item.id==='phoenix').shape,user==='lzh'?'fluffy-friend':user==='ycj'?'golden-poop':'caterpillar')
  assert.equal(collectibleOf('phoenix',user).shape,user==='lzh'?'fluffy-friend':user==='ycj'?'golden-poop':'caterpillar','history keeps personal presentation after final owned copy is removed')
  const slot = COLLECTION_SLOTS.find(slot=>slot.quality==='gold').id
  assert.deepEqual(seasonSlots({inventory:{castle:2},slots:{[slot]:'castle'}},2,owned),{[slot]:'castle'})
}
assert.throws(()=>drawCollectible(()=>.99999,1),/抽奖机会会保留/,'raw default catalog cannot draw retired built-ins')
assert.deepEqual(snapshot,before,'all built-in deletions preserve earned data')
setCollectionCatalog([])

const model = await readFile('public/collectibles/fluffy-little-friend-v1.glb')
const buffer = model.buffer.slice(model.byteOffset, model.byteOffset + model.byteLength)
const document = readCollectionGlbDocument(buffer)
assert.equal(document.asset.version, '2.0')
assert.equal(document.meshes.flatMap(mesh => mesh.primitives).reduce((sum, primitive) => sum + document.accessors[primitive.indices].count / 3, 0), 15426)
assert.throws(() => readCollectionGlbDocument(new ArrayBuffer(10)), /有效/)
const corrupt = buffer.slice(0); new DataView(corrupt).setUint32(8, 1, true)
assert.throws(() => readCollectionGlbDocument(corrupt), /有效/)
function glb(json) {
  const raw = Buffer.from(JSON.stringify({ asset: { version: '2.0' }, ...json }))
  const length = (raw.length + 3) & ~3, out = Buffer.alloc(20 + length, 32)
  out.write('glTF'); out.writeUInt32LE(2, 4); out.writeUInt32LE(out.length, 8)
  out.writeUInt32LE(length, 12); out.write('JSON', 16); raw.copy(out, 20)
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength)
}
for (const json of [{ buffers: [{ uri: 'https://example.com/mesh.bin' }] }, { images: [{ uri: 'texture.png' }] }]) assert.throws(() => readCollectionGlbDocument(glb(json)), /打包/)
assert.throws(() => readCollectionGlbDocument(glb({ extensionsRequired: ['KHR_draco_mesh_compression'] })), /Draco/)
readCollectionGlbDocument(glb({ images: [{ uri: 'data:image/png;base64,AA==' }] }))
await assert.rejects(() => prepareCollectionGlb(new File([model], 'model.blend')), /glb/)
await assert.rejects(() => prepareCollectionGlb(new File([model], 'model.glb'), AbortSignal.abort()), { name: 'AbortError' })
console.log('PASS: metadata validation/edit permissions, changed audience retains earned inventory, current metadata lookup, rarity/season draws, lzh replacement, GLB validation and abort.')
