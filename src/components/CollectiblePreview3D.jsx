import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { createCollectionModel, animateCollectionModel } from '../lib/collectionModels'
import CollectibleArt from './CollectibleArt'
import './CollectiblePreview3D.css'

function disposeObject(root) {
  const geometries = new Set(), materials = new Set(), textures = new Set()
  root.traverse(object => {
    if (object.geometry) geometries.add(object.geometry)
    const list = Array.isArray(object.material) ? object.material : [object.material]
    list.filter(Boolean).forEach(material => {
      materials.add(material)
      Object.values(material).forEach(value => { if (value?.isTexture) textures.add(value) })
    })
  })
  textures.forEach(texture => texture.dispose())
  materials.forEach(material => material.dispose())
  geometries.forEach(geometry => geometry.dispose())
}

export default function CollectiblePreview3D({ item }) {
  const host = useRef(null)
  const reset = useRef(null)
  const [failed, setFailed] = useState(false)
  const [assetStatus, setAssetStatus] = useState(item.modelUrl ? 'loading' : 'ready')
  const [progress, setProgress] = useState(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    setFailed(false)
    setAssetStatus(item.modelUrl ? 'loading' : 'ready')
    setProgress(null)
    const element = host.current
    let renderer
    try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }) }
    catch { setFailed(true); return }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.15
    const canvas = renderer.domElement
    canvas.tabIndex = 0
    canvas.setAttribute('role', 'img')
    canvas.setAttribute('aria-label', `${item.name}的 3D 预览，可拖动旋转、滚轮或双指缩放，方向键旋转，Home 键复位`)
    element.appendChild(canvas)

    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(36, 1, .01, 30)
    const controls = new OrbitControls(camera, canvas)
    controls.enablePan = false
    controls.minPolarAngle = .15
    controls.maxPolarAngle = Math.PI - .15
    const room = new RoomEnvironment()
    const pmrem = new THREE.PMREMGenerator(renderer)
    const environment = pmrem.fromScene(room, .04)
    scene.environment = environment.texture
    scene.environmentIntensity = .65
    room.dispose()
    pmrem.dispose()
    scene.add(new THREE.HemisphereLight('#ffffff', '#454545', 1.5))
    const key = new THREE.DirectionalLight('#fff3df', 3)
    key.position.set(-3, 4, 5)
    scene.add(key)
    const rim = new THREE.DirectionalLight('#d7e7ff', 2)
    rim.position.set(3, 2, -3)
    scene.add(rim)

    let disposed = false, frame = 0, model
    const animate = item.shape === 'golden-poop' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const render = () => {
      if (disposed || frame) return
      frame = requestAnimationFrame(time => {
        frame = 0
        if (!disposed) {
          if (animate && model) animateCollectionModel(model, time / 1000)
          renderer.render(scene, camera)
          if (animate) render()
        }
      })
    }
    const fit = () => {
      // A unit bounding sphere stays inside both the horizontal and vertical FOV.
      const halfFov = THREE.MathUtils.degToRad(camera.fov / 2)
      const limitingFov = Math.min(halfFov, Math.atan(Math.tan(halfFov) * camera.aspect))
      const distance = 1.15 / Math.sin(limitingFov)
      camera.position.set(.8, .45, 1.8).normalize().multiplyScalar(distance)
      controls.target.set(0, 0, 0)
      controls.minDistance = distance * .6
      controls.maxDistance = distance * 2
      controls.update()
      render()
    }
    reset.current = fit
    const showModel = next => {
      const bounds = new THREE.Box3().setFromObject(next)
      const sphere = bounds.getBoundingSphere(new THREE.Sphere())
      if (!Number.isFinite(sphere.radius) || sphere.radius <= 0) { disposeObject(next); return }
      const wrapper = new THREE.Group()
      wrapper.add(next)
      next.position.sub(sphere.center)
      wrapper.scale.setScalar(1 / sphere.radius)
      if (model) { scene.remove(model); disposeObject(model) }
      model = wrapper
      scene.add(model)
      fit()
    }
    if (!item.modelUrl) showModel(createCollectionModel(item))
    if (item.modelUrl) new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).load(item.modelUrl, gltf => {
      if (disposed) { disposeObject(gltf.scene); return }
      showModel(gltf.scene)
      setAssetStatus('ready')
    }, event => {
      if (!disposed && event.lengthComputable) setProgress(Math.round(event.loaded / event.total * 100))
    }, () => { if (!disposed) setAssetStatus('error') })

    const resize = () => {
      const width = Math.max(1, element.clientWidth), height = Math.max(1, element.clientHeight)
      renderer.setSize(width, height)
      camera.aspect = width / height
      camera.updateProjectionMatrix()
      fit()
    }
    const observer = new ResizeObserver(resize)
    observer.observe(element)
    controls.addEventListener('change', render)
    const onKey = event => {
      if (event.key === 'Home') { event.preventDefault(); fit(); return }
      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return
      event.preventDefault()
      const spherical = new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target))
      if (event.key === 'ArrowLeft') spherical.theta -= .15
      if (event.key === 'ArrowRight') spherical.theta += .15
      if (event.key === 'ArrowUp') spherical.phi -= .15
      if (event.key === 'ArrowDown') spherical.phi += .15
      spherical.phi = THREE.MathUtils.clamp(spherical.phi, controls.minPolarAngle, controls.maxPolarAngle)
      camera.position.setFromSpherical(spherical).add(controls.target)
      controls.update()
    }
    const onLost = event => { event.preventDefault(); cancelAnimationFrame(frame); frame = 0; setFailed(true) }
    const onRestored = () => { setFailed(false); resize() }
    canvas.addEventListener('keydown', onKey)
    canvas.addEventListener('webglcontextlost', onLost)
    canvas.addEventListener('webglcontextrestored', onRestored)
    resize()

    return () => {
      disposed = true
      reset.current = null
      cancelAnimationFrame(frame)
      observer.disconnect()
      controls.removeEventListener('change', render)
      controls.dispose()
      canvas.removeEventListener('keydown', onKey)
      canvas.removeEventListener('webglcontextlost', onLost)
      canvas.removeEventListener('webglcontextrestored', onRestored)
      disposeObject(scene)
      environment.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
      canvas.remove()
    }
  }, [item, attempt])

  return <div className="collectible-preview">
    <div className="collectible-preview-stage">
      <div className="collectible-preview-canvas" ref={host} hidden={failed || assetStatus !== 'ready'} />
      {failed && <div className="collectible-preview-fallback"><CollectibleArt item={item} /><span role="status">当前设备无法显示 3D，已显示插画</span></div>}
      {!failed && assetStatus !== 'ready' && <div className="collectible-preview-fallback"><CollectibleArt item={item} /><span role="status">{assetStatus === 'loading' ? `原模型加载中…${progress == null ? '' : ` ${progress}%`}` : '原模型加载失败，请重试'}</span>{assetStatus === 'error' && <button type="button" onClick={() => setAttempt(value => value + 1)}>重新加载原模型</button>}</div>}
      {!failed && assetStatus === 'ready' && <span className="collectible-preview-badge" aria-hidden="true">3D</span>}
    </div>
    {!failed && assetStatus === 'ready' && <div className="collectible-preview-tools"><span>拖动旋转 · 滚轮 / 双指缩放</span><button type="button" onClick={() => reset.current?.()} aria-label="复位 3D 预览视角">复位</button></div>}
  </div>
}
