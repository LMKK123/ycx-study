// Delivery-only compression: no simplification, quantization, reordering or texture transcoding.
import fs from 'node:fs/promises'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
const { MeshoptEncoder } = createRequire(import.meta.url)('meshoptimizer')

await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready])
const source = await fs.readFile('.tmp/caterpillar-source-full.glb')
const jsonLength = source.readUInt32LE(12)
const json = JSON.parse(source.toString('utf8', 20, 20 + jsonLength))
const binary = source.subarray(28 + jsonLength)
const pieces = [], verified = []
let size = 0, fallbackSize = 0
const align = n => (n + 3) & ~3
function append(bytes) {
  const offset = size
  pieces.push(Buffer.from(bytes), Buffer.alloc(align(bytes.length) - bytes.length))
  size += align(bytes.length)
  return offset
}
const sha = bytes => createHash('sha256').update(bytes).digest('hex')
for (const [index, view] of json.bufferViews.entries()) {
  const bytes = binary.subarray(view.byteOffset || 0, (view.byteOffset || 0) + view.byteLength)
  const accessors = json.accessors.filter(accessor => accessor.bufferView === index)
  if (!accessors.length) {
    view.byteOffset = append(bytes)
    verified.push({ view: index, kind: 'image', bytes: bytes.length, sha256: sha(bytes) })
    continue
  }
  const accessor = accessors[0]
  const components = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }
  const componentBytes = { 5121: 1, 5123: 2, 5125: 4, 5126: 4 }
  const stride = view.byteStride || components[accessor.type] * componentBytes[accessor.componentType]
  const count = bytes.length / stride
  assert(Number.isInteger(count))
  const mode = view.target === 34963 ? 'INDICES' : 'ATTRIBUTES'
  const compressed = MeshoptEncoder.encodeGltfBuffer(bytes, count, stride, mode)
  const restored = new Uint8Array(bytes.length)
  MeshoptDecoder.decodeGltfBuffer(restored, count, stride, compressed, mode, 'NONE')
  assert.deepEqual(Buffer.from(restored), bytes, `Lossless verification failed for bufferView ${index}`)
  view.extensions = { ...view.extensions, EXT_meshopt_compression: {
    buffer: 0, byteOffset: append(compressed), byteLength: compressed.length,
    byteStride: stride, count, mode, filter: 'NONE',
  } }
  view.buffer = 1
  view.byteOffset = fallbackSize
  fallbackSize += align(bytes.length)
  verified.push({ view: index, kind: mode, bytes: bytes.length, compressed: compressed.length, sha256: sha(bytes) })
}
json.buffers = [{ byteLength: size }, { byteLength: fallbackSize, extensions: { EXT_meshopt_compression: { fallback: true } } }]
json.extensionsUsed = [...new Set([...(json.extensionsUsed || []), 'EXT_meshopt_compression'])]
json.extensionsRequired = [...new Set([...(json.extensionsRequired || []), 'EXT_meshopt_compression'])]
const rawJson = Buffer.from(JSON.stringify(json))
const jsonChunk = Buffer.concat([rawJson, Buffer.alloc(align(rawJson.length) - rawJson.length, 32)])
const binChunk = Buffer.concat(pieces)
const header = Buffer.alloc(20), binHeader = Buffer.alloc(8)
header.write('glTF'); header.writeUInt32LE(2, 4); header.writeUInt32LE(28 + jsonChunk.length + binChunk.length, 8)
header.writeUInt32LE(jsonChunk.length, 12); header.write('JSON', 16)
binHeader.writeUInt32LE(binChunk.length); binHeader.write('BIN\0', 4)
const result = Buffer.concat([header, jsonChunk, binHeader, binChunk])
const triangles = json.meshes.flatMap(mesh => mesh.primitives).reduce((total, primitive) => total + json.accessors[primitive.indices].count / 3, 0)
assert.equal(triangles, 667123, 'Every source triangle is retained')
assert(result.length < 25 * 1024 * 1024, 'The lossless asset must fit the existing static hosting limit')
await fs.writeFile('public/collectibles/tactical-caterpillar-original-v2.glb', result)
const report = { source: 'Meshy_AI_Tactical_Caterpillar_1020172456_texture.blend', triangles, sourceBytes: source.length, deliveredBytes: result.length, sourceSha256: sha(source), deliveredSha256: sha(result), verified }
await fs.writeFile('docs/validation/caterpillar-original-lossless.json', JSON.stringify(report, null, 2))
console.log(JSON.stringify({ triangles, sourceBytes: source.length, deliveredBytes: result.length, verifiedViews: verified.length }))
