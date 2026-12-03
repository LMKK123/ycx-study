import assert from 'node:assert/strict'
import * as THREE from 'three'
import { COLLECTIBLES, QUALITIES, collectibleOf, collectiblesForUser, drawCollectible } from '../src/data/collectibles.js'
import { createCollectionModel, animateCollectionModel } from '../src/lib/collectionModels.js'

export const EXPANSION_IDS = [
  'paper-plane', 'pencil-cup', 'sailboat', 'camera',
  'cactus', 'windmill', 'teapot', 'mushroom-house',
  'rocket', 'submarine', 'jellyfish', 'snow-globe',
  'castle', 'airship', 'hourglass', 'mechanical-owl',
  'dragon', 'phoenix-bird', 'moon-palace', 'star-whale',
]

const original = {
  voyager: ['white', 'case'], 'little-planet': ['white', 'planet'], 'memory-book': ['white', 'book'],
  'forest-vase': ['green', 'vase'], explorer: ['green', 'telescope'],
  'ocean-crystal': ['blue', 'crystal'], 'moon-clock': ['blue', 'clock'],
  'sun-instrument': ['gold', 'armillary'], 'golden-cup': ['gold', 'cup'], phoenix: ['red', 'caterpillar'],
}
assert.equal(COLLECTIBLES.length, 30)
assert.equal(new Set(COLLECTIBLES.map(item => item.id)).size, COLLECTIBLES.length)
for (const [id, expected] of Object.entries(original)) {
  const item = collectibleOf(id)
  assert.deepEqual([item?.quality, item?.shape], expected, `Existing save key ${id} must keep its rarity and shape`)
}
assert.deepEqual(QUALITIES.map(item => item.probability), [50, 28, 15, 6, 1])
const personalized = collectiblesForUser(' YcJ ')
assert.equal(personalized.length, 30)
assert.equal(personalized.find(item => item.id === 'phoenix').shape, 'golden-poop')
assert(personalized.every((item, i) => item.id === 'phoenix' || item === COLLECTIBLES[i]))

let boundary = 0
for (const quality of QUALITIES) {
  const pool = COLLECTIBLES.filter(item => item.quality === quality.id)
  assert.equal(pool.filter(item => EXPANSION_IDS.includes(item.id)).length, 4)
  for (const [index, item] of pool.entries()) {
    let calls = 0
    assert.equal(drawCollectible(() => calls++ === 0 ? (boundary + quality.probability / 2) / 100 : (index + .5) / pool.length).id, item.id,
      `Both existing and new items must remain reachable within the ${quality.id} pool`)
  }
  boundary += quality.probability
}

const signatures = new Set()
const geometryReport = []
for (const id of EXPANSION_IDS) {
  const item = collectibleOf(id)
  assert(item, `Missing ${id}`)
  assert.equal(item.shape, id)
  assert(item.name && item.description && /^#[a-f\d]{6}$/i.test(item.color))
  assert(!item.modelUrl && !item.imageUrl, `${id} must work without a model download`)
  const model = createCollectionModel(item)
  assert(model.isGroup)
  const bounds = new THREE.Box3().setFromObject(model)
  const size = bounds.getSize(new THREE.Vector3())
  assert([size.x, size.y, size.z].every(value => Number.isFinite(value) && value > .05), `${id} must have 3D volume`)
  assert(Math.max(size.x, size.y, size.z) <= 1.15, `${id} must fit inside a display bay`)
  assert(bounds.min.y >= -.005 && bounds.max.y <= 1.15, `${id} must rest above its display base`)
  assert.equal(model.userData.fitDisplayBay, true, `${id} must opt into fitting all three bay dimensions`)
  // Check the actual transformed bounding box against the inner shelf surfaces,
  // including a tiny split bay and the widest bays used in the room.
  for (const [width, height] of [[.35, .35], [1.05, 1.82], [2.3, 1.18], [6.2, 1.38]]) {
    const displayScale = Math.min(width * .76, height * .87, (width - .1) / size.x, (height - .1) / size.y, .52 / size.z)
    const center = bounds.getCenter(new THREE.Vector3())
    const fitBounds = bounds.clone().applyMatrix4(new THREE.Matrix4().makeScale(displayScale, displayScale, displayScale)).translate(new THREE.Vector3(-center.x * displayScale, .025 - bounds.min.y * displayScale, .03 - center.z * displayScale))
    assert(fitBounds.min.x >= -width / 2 + .0175 && fitBounds.max.x <= width / 2 - .0175, `${id} crosses a side frame in ${width} × ${height} bay`)
    assert(fitBounds.min.y >= .0225 && fitBounds.max.y <= height - .0225, `${id} crosses a shelf in ${width} × ${height} bay`)
    assert(fitBounds.min.z >= -.2325 && fitBounds.max.z <= .365, `${id} crosses the backing/front edge in ${width} × ${height} bay: ${fitBounds.min.z.toFixed(4)}…${fitBounds.max.z.toFixed(4)}`)
  }
  let meshes = 0, triangles = 0
  const parts = [], materials = new Set(), geometries = new Set()
  model.updateMatrixWorld(true)
  model.traverse(object => {
    if (!object.isMesh) return
    meshes++
    const positions = object.geometry.getAttribute('position')
    assert(positions && positions.count >= 3)
    assert(Array.from(positions.array).every(Number.isFinite), `${id} contains invalid vertices`)
    triangles += (object.geometry.index?.count || positions.count) / 3
    parts.push([object.geometry.type, positions.count, ...object.getWorldPosition(new THREE.Vector3()).toArray().map(v => v.toFixed(3))])
    geometries.add(object.geometry)
    ;(Array.isArray(object.material) ? object.material : [object.material]).forEach(material => materials.add(material))
  })
  assert(meshes >= 4, `${id} needs recognizable component detail`)
  assert(triangles < 50_000, `${id} must stay lightweight for a room with many models`)
  const signature = JSON.stringify(parts)
  assert(!signatures.has(signature), `${id} must have its own geometry`)
  signatures.add(signature)
  animateCollectionModel(model, 0)
  animateCollectionModel(model, 1.7)
  assert(model.matrix.elements.every(Number.isFinite))
  geometryReport.push({ id, meshes, triangles, bounds: size.toArray().map(value => +value.toFixed(3)) })
  materials.forEach(material => material.dispose())
  geometries.forEach(geometry => geometry.dispose())
}
console.table(geometryReport)
console.log('PASS: 20 distinct finite lightweight 3D models fit display bays; 30 catalog entries, unchanged rarity odds and existing save IDs, all draws reachable and YCJ presentation preserved.')
