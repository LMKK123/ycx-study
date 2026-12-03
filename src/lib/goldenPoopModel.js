import * as THREE from 'three'

export function createGoldenPoopModel() {
  const group = new THREE.Group()
  const gold = new THREE.MeshStandardMaterial({ color: '#efbd35', metalness: .82, roughness: .24 })
  const base = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 24), gold)
  base.scale.set(.36, .13, .3)
  base.position.y = .18
  base.castShadow = base.receiveShadow = true
  group.add(base)

  // One continuous, tapering coil, ending in a curled point.
  class Coil extends THREE.Curve {
    getPoint(t, target = new THREE.Vector3()) {
      const angle = t * Math.PI * 5.6 + Math.PI / 2
      const radius = .27 * Math.pow(1 - t, .85)
      return target.set(Math.cos(angle) * radius + .07 * t ** 8, .23 + .57 * t, Math.sin(angle) * radius)
    }
  }
  const path = new Coil()
  const segments = 180, sides = 16
  const geometry = new THREE.TubeGeometry(path, segments, .115, sides, false)
  const positions = geometry.attributes.position
  const center = new THREE.Vector3(), vertex = new THREE.Vector3()
  for (let i = 0; i <= segments; i++) {
    const t = i / segments
    path.getPoint(t, center)
    const taper = Math.max(.012, 1 - t ** 2.7)
    for (let j = 0; j <= sides; j++) {
      const index = i * (sides + 1) + j
      vertex.fromBufferAttribute(positions, index).sub(center).multiplyScalar(taper).add(center)
      positions.setXYZ(index, vertex.x, vertex.y, vertex.z)
    }
  }
  geometry.computeVertexNormals()
  const coil = new THREE.Mesh(geometry, gold)
  coil.castShadow = coil.receiveShadow = true
  group.add(coil)

  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 64
  const context = canvas.getContext('2d')
  const gradient = context.createRadialGradient(32, 32, 0, 32, 32, 32)
  gradient.addColorStop(0, 'rgba(235,231,217,.8)')
  gradient.addColorStop(.35, 'rgba(210,207,196,.5)')
  gradient.addColorStop(1, 'rgba(210,207,196,0)')
  context.fillStyle = gradient
  context.fillRect(0, 0, 64, 64)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  const puffs = Array.from({ length: 9 }, (_, index) => {
    const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false, toneMapped: false })
    const puff = new THREE.Sprite(material)
    puff.name = 'rising-smoke'
    puff.userData.phase = index / 9
    group.add(puff)
    return puff
  })
  group.userData.animated = true
  group.userData.animate = seconds => {
    puffs.forEach(puff => {
      const phase = (seconds / 3.8 + puff.userData.phase) % 1
      puff.position.set(.05 + Math.sin(phase * 7 + puff.userData.phase * 5) * (.025 + phase * .1), .79 + phase * .43, .02 + Math.cos(phase * 5) * .025)
      puff.scale.setScalar(.09 + phase * .21)
      puff.material.opacity = Math.sin(Math.PI * phase) * .5
      puff.material.rotation = phase * .8 + puff.userData.phase
    })
  }
  group.userData.animate(0)
  return group
}
