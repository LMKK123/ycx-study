import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'

export const MAX_COLLECTION_MODEL_BYTES = 50 * 1024 * 1024

export function readCollectionGlbDocument(buffer) {
  if (!(buffer instanceof ArrayBuffer) || buffer.byteLength < 20 || buffer.byteLength > MAX_COLLECTION_MODEL_BYTES) throw new Error('请选择 50 MB 以内的有效 .glb 文件')
  const header = new DataView(buffer)
  if (header.getUint32(0, true) !== 0x46546c67 || header.getUint32(4, true) !== 2 || header.getUint32(8, true) !== buffer.byteLength) throw new Error('文件不是有效的 GLB 2.0 模型')
  const length = header.getUint32(12, true)
  if (header.getUint32(16, true) !== 0x4e4f534a || length % 4 || length > buffer.byteLength - 20) throw new Error('GLB 模型数据不完整')
  let document
  try { document = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 20, length))) } catch { throw new Error('GLB 模型信息无法读取') }
  if (document.asset?.version !== '2.0') throw new Error('请导出 GLB 2.0 格式')
  // Reject external dependencies before GLTFLoader can issue any requests.
  for (const dependency of [...(document.buffers || []), ...(document.images || [])]) {
    if (dependency.uri && !/^data:/i.test(dependency.uri)) throw new Error('请将贴图和网格打包进同一个 .glb 文件后再导入')
  }
  if (document.extensionsRequired?.some(name => ['KHR_draco_mesh_compression', 'KHR_texture_basisu'].includes(name))) throw new Error('请重新导出未使用 Draco 或 KTX2 压缩的 GLB 模型')
  return document
}

function disposeModel(root) {
  const geometries = new Set(), materials = new Set(), textures = new Set()
  root.traverse(object => {
    if (object.geometry) geometries.add(object.geometry)
    for (const material of (Array.isArray(object.material) ? object.material : [object.material]).filter(Boolean)) {
      materials.add(material)
      for (const value of Object.values(material)) if (value?.isTexture) textures.add(value)
    }
  })
  for (const texture of textures) { texture.dispose(); texture.source?.data?.close?.() }
  for (const material of materials) material.dispose()
  for (const geometry of geometries) geometry.dispose()
}

export async function prepareCollectionGlb(file, signal) {
  if (!/\.glb$/i.test(file.name) || !file.size || file.size > MAX_COLLECTION_MODEL_BYTES) throw new Error('请选择 50 MB 以内的 .glb 文件')
  signal?.throwIfAborted()
  const buffer = await file.arrayBuffer()
  readCollectionGlbDocument(buffer)
  signal?.throwIfAborted()
  let root, renderer, environment, room, pmrem
  try {
    let gltf
    try { gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(buffer, '') }
    catch { throw new Error('模型或贴图无法读取，请重新导出完整的 .glb 文件') }
    root = gltf.scene
    signal?.throwIfAborted()
    root.updateMatrixWorld(true)
    let triangles = 0
    root.traverse(object => {
      if (object.isMesh) triangles += (object.geometry.index?.count || object.geometry.attributes.position?.count || 0) / 3
    })
    const bounds = new THREE.Box3().setFromObject(root), sphere = bounds.getBoundingSphere(new THREE.Sphere())
    if (!triangles || !Number.isFinite(sphere.radius) || sphere.radius <= 0) throw new Error('模型中没有有效的可展示网格')
    try { renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true }) }
    catch { throw new Error('当前设备无法生成 3D 预览，请在支持 WebGL 的浏览器中导入') }
    renderer.setSize(512, 512)
    renderer.setPixelRatio(1)
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.15
    renderer.setClearColor(0x000000, 0)
    const scene = new THREE.Scene(), wrapper = new THREE.Group()
    wrapper.add(root); root.position.sub(sphere.center); wrapper.scale.setScalar(1 / sphere.radius); scene.add(wrapper)
    room = new RoomEnvironment(); pmrem = new THREE.PMREMGenerator(renderer)
    environment = pmrem.fromScene(room, .04)
    scene.environment = environment.texture; scene.environmentIntensity = .65
    scene.add(new THREE.HemisphereLight('#ffffff', '#454545', 1.5))
    const key = new THREE.DirectionalLight('#fff3df', 3); key.position.set(-3, 4, 5); scene.add(key)
    const rim = new THREE.DirectionalLight('#d7e7ff', 2); rim.position.set(3, 2, -3); scene.add(rim)
    const camera = new THREE.PerspectiveCamera(36, 1, .01, 30)
    camera.position.set(.8, .45, 1.8).normalize().multiplyScalar(1.15 / Math.sin(THREE.MathUtils.degToRad(18)))
    camera.lookAt(0, 0, 0)
    renderer.render(scene, camera)
    const thumbnail = await new Promise((resolve, reject) => renderer.domElement.toBlob(blob => blob ? resolve(blob) : reject(new Error('无法生成模型封面，请重新读取')), 'image/png'))
    signal?.throwIfAborted()
    return { model: file, thumbnail, triangles: Math.round(triangles) }
  } finally {
    if (root) disposeModel(root)
    environment?.dispose(); room?.dispose(); pmrem?.dispose()
    renderer?.dispose(); renderer?.forceContextLoss()
  }
}
