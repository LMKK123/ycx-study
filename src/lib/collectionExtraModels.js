import * as THREE from 'three'
import { createFantasyCollectionModel } from './collectionFantasyModels.js'

const EVERYDAY_SHAPES = new Set(['paper-plane', 'pencil-cup', 'sailboat', 'camera', 'cactus', 'windmill', 'teapot', 'mushroom-house', 'rocket', 'submarine'])

// Build small, self-contained sculptures. No model downloads or textures are needed.
export function createExtraCollectionModel(item) {
  const sculpture = EVERYDAY_SHAPES.has(item.shape) ? createEverydayModel(item) : createFantasyCollectionModel(item)
  if (!sculpture) return null
  const bounds = new THREE.Box3().setFromObject(sculpture)
  const size = bounds.getSize(new THREE.Vector3())
  const center = bounds.getCenter(new THREE.Vector3())
  const scale = .84 / Math.max(size.x, size.y, size.z)
  sculpture.scale.multiplyScalar(scale)
  sculpture.position.set(-center.x * scale, .075 - bounds.min.y * scale, -center.z * scale)
  const group = new THREE.Group()
  group.name = item.shape
  group.userData.fitDisplayBay = true
  const base = new THREE.Mesh(new THREE.CylinderGeometry(.31, .34, .06, 32), new THREE.MeshStandardMaterial({ color: '#29323b', metalness: .6, roughness: .35 }))
  base.position.y = .03
  const rim = new THREE.Mesh(new THREE.TorusGeometry(.31, .008, 6, 32), new THREE.MeshStandardMaterial({ color: '#c5ab71', metalness: .75, roughness: .3 }))
  rim.rotation.x = Math.PI / 2
  rim.position.y = .06
  group.add(base, rim, sculpture)
  group.rotation.y = .18
  group.traverse(object => {
    if (object.isMesh) {
      const materials = Array.isArray(object.material) ? object.material : [object.material]
      object.castShadow = materials.some(mat => !mat.transparent || mat.opacity === 1)
      object.receiveShadow = true
    }
  })
  return group
}

function createEverydayModel(item) {
  const group = new THREE.Group()
  const material = (color, options = {}) => new THREE.MeshStandardMaterial({ color, roughness: .4, metalness: .15, ...options })
  const body = material(item.color)
  const gold = material('#d8b56b', { metalness: .78, roughness: .27 })
  const ivory = material('#fff0d2', { metalness: .02, side: THREE.DoubleSide })
  const dark = material('#29353e', { metalness: .5 })
  const glass = material('#77d5e7', { metalness: .55, roughness: .16 })
  const add = (geometry, mat, x = 0, y = 0, z = 0, parent = group) => {
    const mesh = new THREE.Mesh(geometry, mat)
    mesh.position.set(x, y, z)
    parent.add(mesh)
    return mesh
  }
  const box = (w, h, d, mat, x, y, z, parent) => add(new THREE.BoxGeometry(w, h, d), mat, x, y, z, parent)
  const cylinder = (top, bottom, height, mat, x, y, z, parent, segments = 24) => add(new THREE.CylinderGeometry(top, bottom, height, segments), mat, x, y, z, parent)
  const sphere = (r, mat, x, y, z, parent) => add(new THREE.SphereGeometry(r, 20, 12), mat, x, y, z, parent)
  const torus = (r, tube, mat, x, y, z, parent) => add(new THREE.TorusGeometry(r, tube, 8, 32), mat, x, y, z, parent)
  const curve = (points, radius, mat, parent = group) => add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p))), 24, radius, 6, false), mat, 0, 0, 0, parent)
  const panel = (points, mat, depth = .018, parent = group) => {
    const shape = new THREE.Shape(points.map(p => new THREE.Vector2(...p)))
    return add(new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false }), mat, 0, 0, -depth / 2, parent)
  }
  const face = (points, mat, parent = group) => {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(points.flat(), 3))
    geometry.computeVertexNormals()
    return add(geometry, mat, 0, 0, 0, parent)
  }
  const eye = (x, y, z) => { sphere(.028, ivory, x, y, z); sphere(.014, dark, x, y, z + .022) }

  switch (item.shape) {
    case 'paper-plane': {
      // Folded wings, keel and a raised centre crease give the paper real depth.
      // Bank the display towards the viewer so the wings read from the default low camera.
      const aircraft = new THREE.Group()
      aircraft.position.y = .38
      aircraft.rotation.set(.55, 0, -.15)
      group.add(aircraft)
      const mount = new THREE.Vector3(0, -.12, -.24).applyEuler(aircraft.rotation).add(aircraft.position)
      cylinder(.015, .025, mount.y, gold, mount.x, mount.y / 2, mount.z)
      const paper = material('#f4f5e8', { side: THREE.DoubleSide, roughness: .8 })
      const underside = material(item.color, { side: THREE.DoubleSide, roughness: .7 })
      face([[0, .17, .48], [-.46, -.02, -.3], [-.055, .02, -.12]], paper, aircraft)
      face([[0, .17, .48], [.055, .02, -.12], [.46, -.02, -.3]], paper, aircraft)
      face([[0, .17, .48], [-.055, .02, -.12], [0, -.12, -.24]], underside, aircraft)
      face([[0, .17, .48], [0, -.12, -.24], [.055, .02, -.12]], underside, aircraft)
      curve([[-.46, -.02, -.3], [-.055, .02, -.12], [0, .17, .48]], .005, body, aircraft)
      curve([[.46, -.02, -.3], [.055, .02, -.12], [0, .17, .48]], .005, body, aircraft)
      break
    }
    case 'pencil-cup': {
      add(new THREE.LatheGeometry([[.14, 0], [.19, .025], [.19, .38], [.165, .38], [.165, .035], [0, .035]].map(p => new THREE.Vector2(...p)), 32), body)
      for (const y of [.04, .34, .38]) { const band = torus(.179, .012, gold, 0, y, 0); band.rotation.x = Math.PI / 2 }
      const colors = ['#dc7564', '#edbf53', '#7eac79', '#66a9cc', '#a291c6', '#ed9d70']
      colors.forEach((color, i) => {
        const pencil = new THREE.Group(); group.add(pencil)
        const a = i * Math.PI / 3
        pencil.position.set(Math.cos(a) * .09, .1, Math.sin(a) * .09)
        pencil.rotation.z = -Math.cos(a) * .14
        pencil.rotation.x = Math.sin(a) * .14
        const h = .52 + (i % 3) * .065
        cylinder(.025, .025, h, material(color), 0, h / 2, 0, pencil, 6)
        cylinder(0, .025, .09, ivory, 0, h + .045, 0, pencil, 6)
        cylinder(0, .009, .032, dark, 0, h + .079, 0, pencil, 6)
      })
      for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5; cylinder(.004, .004, .23, gold, Math.sin(a) * .19, .19, Math.cos(a) * .19) }
      break
    }
    case 'sailboat': {
      const hull = panel([[-.43, .22], [.43, .22], [.29, .035], [-.28, .035]], body, .25)
      hull.position.z = -.125
      box(.78, .025, .28, gold, 0, .225, 0)
      cylinder(.012, .018, .69, gold, -.025, .55, 0)
      panel([[.005, .87], [.005, .31], [.36, .31]], ivory)
      panel([[-.06, .77], [-.34, .34], [-.06, .34]], body)
      curve([[.005, .87, .015], [.36, .31, .015], [.005, .31, .015]], .005, gold)
      panel([[-.02, .91], [.13, .865], [-.02, .83]], body)
      for (const x of [-.23, -.1, .1, .23]) { const port = cylinder(.022, .022, .009, dark, x, .17, .132); port.rotation.x = Math.PI / 2 }
      for (const z of [-.18, .18]) curve([[-.37, 0, z], [-.18, .02, z + .02], [0, 0, z], [.19, .02, z + .02], [.37, 0, z]], .012, glass)
      break
    }
    case 'camera': {
      box(.66, .4, .29, body, 0, .23, 0)
      box(.68, .075, .31, gold, 0, .455, 0)
      box(.68, .045, .31, dark, 0, .045, 0)
      box(.1, .32, .018, dark, -.26, .23, .153)
      box(.1, .32, .018, dark, .26, .23, .153)
      for (const [r, h, z, mat] of [[.17, .07, .18, dark], [.143, .13, .255, gold], [.124, .035, .332, dark], [.099, .008, .354, glass]]) {
        const lens = cylinder(r, r, h, mat, 0, .24, z); lens.rotation.x = Math.PI / 2
      }
      const highlight = sphere(.028, ivory, -.03, .28, .362); highlight.scale.z = .08
      box(.2, .11, .2, dark, 0, .54, 0)
      box(.14, .055, .012, glass, 0, .54, .106)
      cylinder(.045, .045, .025, dark, .23, .51, 0)
      box(.075, .038, .012, ivory, -.21, .39, .16)
      for (const x of [-.31, .31]) torus(.035, .008, gold, x, .43, 0)
      break
    }
    case 'cactus': {
      const clay = material('#bd7554', { roughness: .85 })
      cylinder(.19, .13, .23, clay, 0, .115, 0)
      cylinder(.205, .205, .045, clay, 0, .24, 0)
      cylinder(.17, .17, .018, dark, 0, .264, 0)
      cylinder(.082, .082, .4, body, 0, .48, 0)
      sphere(.082, body, 0, .68, 0)
      curve([[0, .41, 0], [-.17, .42, 0], [-.2, .5, 0], [-.2, .6, 0]], .045, body)
      sphere(.045, body, -.2, .6, 0)
      curve([[0, .46, 0], [.16, .49, 0], [.17, .58, 0]], .04, body)
      sphere(.04, body, .17, .58, 0)
      const rib = material('#c5dc95')
      for (let i = 0; i < 7; i++) {
        const a = i * Math.PI * 2 / 7
        cylinder(.003, .003, .35, rib, Math.sin(a) * .082, .48, Math.cos(a) * .082)
        for (const y of [.36, .47, .58]) sphere(.006, ivory, Math.sin(a) * .087, y, Math.cos(a) * .087)
      }
      for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; const petal = sphere(.036, material('#ed9f98'), Math.sin(a) * .045, .76, Math.cos(a) * .045); petal.scale.y = .4 }
      sphere(.022, gold, 0, .77, 0)
      for (const x of [-.12, .1]) sphere(.025, ivory, x, .281, .06)
      break
    }
    case 'windmill': {
      cylinder(.13, .22, .6, ivory, 0, .3, 0)
      cylinder(0, .205, .22, body, 0, .7, 0)
      box(.09, .17, .015, dark, 0, .1, .207)
      box(.07, .09, .015, glass, 0, .39, .166)
      for (const x of [-.1, .1]) box(.045, .07, .015, body, x, .27, .18)
      const rotor = new THREE.Group(); rotor.position.set(0, .56, .25); rotor.rotation.z = .35; group.add(rotor)
      for (let i = 0; i < 4; i++) {
        const blade = new THREE.Group(); blade.rotation.z = i * Math.PI / 2; rotor.add(blade)
        box(.022, .46, .025, gold, 0, .18, 0, blade)
        box(.105, .255, .018, body, .04, .245, 0, blade)
        for (let n = 0; n < 4; n++) box(.115, .009, .025, ivory, .04, .14 + n * .065, .012, blade)
      }
      const hub = cylinder(.045, .045, .065, gold, 0, .56, .29); hub.rotation.x = Math.PI / 2
      break
    }
    case 'teapot': {
      const belly = sphere(.235, body, 0, .26, 0); belly.scale.y = .8
      cylinder(.16, .16, .035, gold, 0, .075, 0)
      const lid = sphere(.16, body, 0, .43, 0); lid.scale.y = .28
      const lip = torus(.151, .009, gold, 0, .438, 0); lip.rotation.x = Math.PI / 2
      sphere(.035, gold, 0, .5, 0)
      const handle = torus(.155, .027, gold, -.225, .285, 0); handle.scale.x = .75
      curve([[.17, .23, 0], [.29, .27, 0], [.33, .38, 0], [.39, .43, 0]], .044, body)
      const mouth = cylinder(.05, .05, .025, gold, .39, .43, 0); mouth.rotation.z = -.8
      const hollow = cylinder(.033, .033, .027, dark, .4, .442, 0); hollow.rotation.z = -.8
      for (let i = 0; i < 5; i++) { const a = i * Math.PI * 2 / 5; const petal = sphere(.028, ivory, Math.sin(a) * .035, .27 + Math.cos(a) * .035, .232); petal.scale.z = .22 }
      sphere(.016, gold, 0, .27, .244)
      break
    }
    case 'mushroom-house': {
      const stalk = material('#efdfbb', { roughness: .8 })
      cylinder(.16, .2, .41, stalk, 0, .205, 0)
      const roof = add(new THREE.SphereGeometry(.34, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), body, 0, .43, 0)
      roof.scale.y = .7
      cylinder(.34, .34, .018, ivory, 0, .427, 0)
      for (const [x, y, z, r] of [[-.17, .595, .16, .055], [.12, .64, .13, .05], [.23, .55, -.08, .04], [-.07, .645, -.15, .045]]) {
        const spot = sphere(r, ivory, x, y, z); spot.scale.y = .35
      }
      box(.115, .22, .025, gold, 0, .11, .195)
      const door = box(.085, .19, .03, dark, 0, .1, .213)
      sphere(.012, gold, .022, door.position.y, .234)
      for (const x of [-.125, .125]) { torus(.045, .008, gold, x, .31, .144); const window = cylinder(.041, .041, .014, glass, x, .31, .146); window.rotation.x = Math.PI / 2; box(.007, .075, .02, gold, x, .31, .158) }
      for (let i = 0; i < 3; i++) box(.13 + i * .025, .025, .06, stalk, 0, .016 - i * .012, .25 + i * .055)
      break
    }
    case 'rocket': {
      cylinder(.135, .135, .43, ivory, 0, .4, 0)
      cylinder(0, .135, .25, body, 0, .74, 0)
      cylinder(.135, .135, .045, body, 0, .2, 0)
      cylinder(.075, .11, .1, dark, 0, .135, 0)
      const window = cylinder(.067, .067, .02, glass, 0, .48, .14); window.rotation.x = Math.PI / 2
      torus(.074, .012, gold, 0, .48, .157)
      for (let i = 0; i < 3; i++) {
        const fin = new THREE.Group(); fin.rotation.y = i * Math.PI * 2 / 3 + Math.PI / 3; group.add(fin)
        panel([[.11, .35], [.28, .12], [.28, .035], [.11, .12]], body, .035, fin)
      }
      cylinder(.055, 0, .14, material('#efa66a', { emissive: '#da6d27', emissiveIntensity: .3 }), 0, .035, 0)
      for (const y of [.27, .58]) { const band = torus(.136, .008, gold, 0, y, 0); band.rotation.x = Math.PI / 2 }
      break
    }
    case 'submarine': {
      const hull = sphere(.26, body, 0, .29, 0); hull.scale.set(1.75, .85, .85)
      cylinder(.11, .12, .16, gold, 0, .55, 0)
      curve([[0, .59, 0], [0, .74, 0], [.1, .76, 0]], .025, gold)
      const scope = cylinder(.033, .033, .045, dark, .1, .76, 0); scope.rotation.z = Math.PI / 2
      for (const x of [-.23, 0, .23]) {
        const z = x ? .19 : .226
        torus(.057, .012, gold, x, .29, z)
        const port = cylinder(.047, .047, .012, glass, x, .29, z); port.rotation.x = Math.PI / 2
      }
      box(.1, .24, .04, gold, -.36, .31, 0)
      box(.16, .025, .3, gold, -.34, .28, 0)
      const propeller = new THREE.Group(); propeller.position.set(-.48, .29, 0); propeller.rotation.z = Math.PI / 2; group.add(propeller)
      cylinder(.035, .035, .07, dark, 0, 0, 0, propeller)
      for (let i = 0; i < 3; i++) { const a = i * Math.PI * 2 / 3; const blade = box(.04, .025, .15, gold, Math.sin(a) * .06, 0, Math.cos(a) * .06, propeller); blade.rotation.y = a }
      for (const x of [-.22, .22]) box(.09, .045, .3, dark, x, .065, 0)
      eye(.37, .35, .135)
      break
    }
  }
  return group
}
