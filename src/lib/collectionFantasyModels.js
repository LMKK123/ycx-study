import * as THREE from 'three'

const SHAPES = new Set(['jellyfish', 'snow-globe', 'castle', 'airship', 'hourglass', 'mechanical-owl', 'dragon', 'phoenix-bird', 'moon-palace', 'star-whale'])

// These small sculptures are built locally. The collection factory adds the
// plinth and fits them to a common envelope for both the room and the viewer.
export function createFantasyCollectionModel(item) {
  if (!SHAPES.has(item.shape)) return null
  const group = new THREE.Group()
  const material = (color, options = {}) => new THREE.MeshStandardMaterial({ color, roughness: .4, metalness: .25, ...options })
  const body = material(item.color)
  const gold = material('#e5bc69', { metalness: .8, roughness: .24 })
  const dark = material('#273443', { roughness: .55 })
  const ivory = material('#f5e9cd', { roughness: .65, metalness: .08 })
  const glass = material('#c4ecfa', { transparent: true, opacity: .22, depthWrite: false, side: THREE.DoubleSide, roughness: .12, metalness: .1 })
  const glow = material('#a1e9ed', { emissive: '#56bcd7', emissiveIntensity: .35, roughness: .2 })
  const add = (geometry, mat, x = 0, y = 0, z = 0, parent = group) => {
    const object = new THREE.Mesh(geometry, mat)
    object.position.set(x, y, z)
    object.castShadow = !mat.transparent
    object.receiveShadow = true
    parent.add(object)
    return object
  }
  const box = (w, h, d, mat, x, y, z, parent) => add(new THREE.BoxGeometry(w, h, d), mat, x, y, z, parent)
  const ball = (r, mat, x, y, z, parent) => add(new THREE.SphereGeometry(r, 20, 12), mat, x, y, z, parent)
  const cylinder = (top, bottom, h, mat, x, y, z, parent, sides = 24) => add(new THREE.CylinderGeometry(top, bottom, h, sides), mat, x, y, z, parent)
  const torus = (r, t, mat, x, y, z, parent, arc = Math.PI * 2) => add(new THREE.TorusGeometry(r, t, 6, 36, arc), mat, x, y, z, parent)
  const ellipsoid = (x, y, z, sx, sy, sz, mat, parent) => {
    const object = ball(1, mat, x, y, z, parent)
    object.scale.set(sx, sy, sz)
    return object
  }
  const tube = (points, radius, mat, parent = group, segments = 20) => add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map(point => new THREE.Vector3(...point))), segments, radius, 6, false), mat, 0, 0, 0, parent)
  const polygon = (points, depth, mat, x = 0, y = 0, z = 0, parent = group) => {
    const shape = new THREE.Shape()
    points.forEach(([px, py], index) => index ? shape.lineTo(px, py) : shape.moveTo(px, py))
    shape.closePath()
    return add(new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, steps: 1 }), mat, x, y, z, parent)
  }
  const star = (x, y, z, radius, mat = gold, parent = group) => polygon(Array.from({ length: 10 }, (_, i) => {
    const angle = Math.PI / 2 + i * Math.PI / 5
    const r = i % 2 ? radius * .42 : radius
    return [Math.cos(angle) * r, Math.sin(angle) * r]
  }), .014, mat, x, y, z, parent)

  if (item.shape === 'jellyfish') {
    const bell = material(item.color, { transparent: true, opacity: .7, depthWrite: false, side: THREE.DoubleSide, roughness: .18, emissive: item.color, emissiveIntensity: .12 })
    add(new THREE.SphereGeometry(.32, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), bell, 0, .6, 0)
    const rim = torus(.314, .018, glow, 0, .6, 0)
    rim.rotation.x = Math.PI / 2
    for (let i = 0; i < 10; i++) {
      const angle = i * Math.PI / 5
      const x = Math.cos(angle) * .24, z = Math.sin(angle) * .24
      tube([[x, .6, z], [x * .9, .43, z * .9], [x * 1.15, .24, z * 1.15], [x * .75, .03 + (i % 3) * .04, z * .75]], .012, i % 2 ? body : glow, group, 18)
      ball(.022, glow, Math.cos(angle) * .3, .61, Math.sin(angle) * .3)
    }
    for (const x of [-.075, .075]) {
      tube([[x, .68, 0], [-x, .5, .02], [x * 1.4, .35, -.02], [-x * .5, .15, 0]], .035, bell)
    }
    ellipsoid(0, .73, .14, .11, .09, .045, glow)
    for (const x of [-.09, .09]) {
      ellipsoid(x, .69, .272, .022, .031, .014, dark)
      ball(.007, ivory, x - .005, .702, .285)
    }
  } else if (item.shape === 'snow-globe') {
    cylinder(.29, .3, .1, body, 0, .05, 0)
    cylinder(.29, .29, .018, gold, 0, .11, 0)
    cylinder(.26, .27, .035, ivory, 0, .136, 0)
    const snow = material('#edf5f6', { roughness: .9, metalness: 0 })
    const pine = material('#488775', { roughness: .8, metalness: 0 })
    for (const [x, z, scale] of [[-.13, -.035, 1], [.14, -.07, .76]]) {
      cylinder(.015, .022, .17, gold, x, .21, z)
      for (let n = 0; n < 3; n++) {
        cylinder(0, (.1 - n * .023) * scale, .16 * scale, pine, x, .25 + n * .078 * scale, z, group, 12)
        cylinder(0, (.072 - n * .018) * scale, .065 * scale, snow, x, .303 + n * .078 * scale, z, group, 12)
      }
    }
    box(.17, .135, .14, body, .02, .21, .1)
    polygon([[-.11, 0], [0, .09], [.11, 0]], .19, snow, .02, .278, .005)
    box(.042, .064, .008, gold, .015, .19, .175)
    box(.035, .035, .008, ivory, .07, .226, .175)
    for (let i = 0; i < 12; i++) {
      const angle = i * 2.4
      ball(.009 + (i % 2) * .003, snow, Math.cos(angle) * (.12 + i % 3 * .04), .26 + i % 5 * .053, Math.sin(angle) * .18)
    }
    const globe = ball(.335, glass, 0, .355, 0)
    globe.scale.y = .96
    star(0, .057, .304, .035)
  } else if (item.shape === 'castle') {
    const stone = material('#ebddc3', { roughness: .8, metalness: .08 })
    box(.66, .075, .43, gold, 0, .037, 0)
    box(.43, .31, .3, stone, 0, .23, 0)
    box(.22, .2, .23, stone, 0, .48, -.03)
    for (const [x, z] of [[-.27, .14], [.27, .14], [-.27, -.14], [.27, -.14]]) {
      cylinder(.085, .095, .46, stone, x, .3, z)
      cylinder(0, .12, .22, body, x, .64, z, group, 12)
      cylinder(.091, .091, .022, gold, x, .526, z)
      box(.027, .08, .014, dark, x, .4, z + .09)
    }
    cylinder(0, .17, .21, body, 0, .685, -.03, group, 4).rotation.y = Math.PI / 4
    cylinder(.009, .009, .17, gold, 0, .83, -.03)
    polygon([[0, 0], [.105, -.024], [0, -.065]], .012, body, .008, .895, -.03)
    for (const x of [-.18, -.09, 0, .09, .18]) box(.05, .055, .06, stone, x, .415, .14)
    const door = polygon([[-.055, 0], [-.055, .09], [-.04, .13], [0, .15], [.04, .13], [.055, .09], [.055, 0]], .012, dark, 0, .075, .154)
    door.name = 'arched-door'
    for (const x of [-.12, .12]) box(.035, .065, .008, gold, x, .3, .154)
    box(.18, .025, .15, stone, 0, .067, .23)
  } else if (item.shape === 'airship') {
    ellipsoid(0, .59, 0, .46, .225, .215, body)
    for (const x of [-.24, 0, .24]) {
      const scale = Math.sqrt(1 - (x / .46) ** 2)
      const stripe = torus(.222 * scale, .011, gold, x, .59, 0)
      stripe.rotation.y = Math.PI / 2
      stripe.scale.x = .96
    }
    for (const x of [-.2, .2]) for (const z of [-.1, .1]) tube([[x, .46, z], [x * .7, .3, z * .6]], .009, gold, group, 2)
    box(.35, .115, .15, ivory, 0, .245, 0)
    box(.35, .025, .16, gold, 0, .307, 0)
    for (const x of [-.11, 0, .11]) box(.056, .048, .01, dark, x, .258, .081)
    polygon([[0, 0], [-.13, .15], [.04, .13], [.15, 0]], .018, gold, -.36, .61, -.009)
    const fin = polygon([[0, 0], [-.13, .15], [.04, .13], [.15, 0]], .018, gold, -.36, .59, 0)
    fin.rotation.x = Math.PI / 2
    cylinder(.025, .025, .06, gold, .24, .25, 0).rotation.z = Math.PI / 2
    const prop = torus(.07, .008, dark, .28, .25, 0)
    prop.rotation.y = Math.PI / 2
    for (let i = 0; i < 3; i++) {
      const blade = ellipsoid(.28, .25 + Math.cos(i * Math.PI * 2 / 3) * .038, Math.sin(i * Math.PI * 2 / 3) * .038, .008, .043, .013, gold)
      blade.rotation.x = i * Math.PI * 2 / 3
    }
    star(.08, .59, .213, .055)
  } else if (item.shape === 'hourglass') {
    const sand = material('#f0ce7a', { roughness: .9, metalness: .02 })
    for (const y of [.035, .665]) {
      cylinder(.235, .235, .055, body, 0, y, 0)
      cylinder(.247, .247, .016, gold, 0, y - .02, 0)
    }
    for (let i = 0; i < 4; i++) {
      const angle = Math.PI / 4 + i * Math.PI / 2
      cylinder(.017, .017, .57, gold, Math.cos(angle) * .215, .35, Math.sin(angle) * .215)
      for (const y of [.09, .61]) ball(.026, body, Math.cos(angle) * .215, y, Math.sin(angle) * .215)
    }
    const profile = [[.16, .08], [.177, .13], [.155, .21], [.075, .29], [.022, .34], [.075, .39], [.155, .47], [.177, .55], [.16, .61]]
    add(new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), 28), glass)
    cylinder(.13, 0, .15, sand, 0, .455, 0)
    cylinder(0, .15, .125, sand, 0, .143, 0)
    cylinder(.004, .004, .23, sand, 0, .31, 0)
    star(0, .671, .235, .033)
  } else if (item.shape === 'mechanical-owl') {
    ellipsoid(0, .32, 0, .23, .29, .17, body)
    ellipsoid(0, .61, .015, .25, .19, .16, body)
    for (const side of [-1, 1]) {
      polygon([[0, 0], [.09 * side, .17], [.15 * side, -.03]], .09, body, side * .12, .68, -.04)
      const wing = ellipsoid(side * .205, .34, .014, .065, .21, .12, dark)
      wing.rotation.z = side * .18
      for (let i = 0; i < 3; i++) {
        const feather = torus(.115 - i * .019, .008, gold, side * .11, .34 - i * .044, .153)
        feather.scale.y = .6
      }
      torus(.098, .018, gold, side * .113, .62, .158)
      cylinder(.085, .085, .016, ivory, side * .113, .62, .163).rotation.x = Math.PI / 2
      ball(.043, glow, side * .113, .62, .184)
      ellipsoid(side * .113, .62, .218, .013, .028, .006, dark)
      ball(.009, ivory, side * .113 - .012, .639, .215)
      for (let toe = -1; toe <= 1; toe++) cylinder(.013, .013, .085, gold, side * .1 + toe * .027, .045, .08).rotation.x = Math.PI / 2
    }
    cylinder(0, .04, .09, gold, 0, .516, .19, group, 4).rotation.x = Math.PI
    torus(.075, .012, gold, 0, .26, .166)
    cylinder(.059, .059, .012, dark, 0, .26, .17, group, 12).rotation.x = Math.PI / 2
    for (let i = 0; i < 8; i++) box(.018, .026, .018, gold, Math.cos(i * Math.PI / 4) * .072, .26 + Math.sin(i * Math.PI / 4) * .072, .175).rotation.z = i * Math.PI / 4
    ball(.021, gold, 0, .26, .193)
  } else if (item.shape === 'dragon') {
    const belly = material('#f4cf95', { metalness: .1, roughness: .5 })
    const membrane = material('#842d49', { side: THREE.DoubleSide, roughness: .55 })
    ellipsoid(0, .3, 0, .19, .25, .15, body)
    ellipsoid(0, .29, .13, .13, .18, .036, belly)
    ellipsoid(0, .58, .04, .22, .19, .18, body)
    ellipsoid(0, .515, .205, .15, .09, .12, body)
    for (const side of [-1, 1]) {
      ellipsoid(side * .14, .078, .08, .105, .07, .13, body)
      const arm = ellipsoid(side * .178, .31, .09, .055, .12, .055, body)
      arm.rotation.z = side * -.5
      cylinder(0, .045, .15, gold, side * .14, .775, .015, group, 8).rotation.z = side * -.3
      ball(.039, ivory, side * .115, .611, .183)
      ellipsoid(side * .115, .612, .217, .015, .024, .008, dark)
      ball(.013, dark, side * .06, .54, .314)
      const wingPoints = [[0, 0], [.08, .29], [.35, .38], [.31, .11], [.2, .18], [.12, .02]]
      polygon(wingPoints.map(([x, y]) => [x * side, y]), .02, membrane, side * .13, .35, -.095)
      tube([[side * .13, .35, -.08], [side * .21, .64, -.08], [side * .48, .73, -.08]], .017, body, group, 8)
      tube([[side * .21, .64, -.075], [side * .33, .53, -.075], [side * .44, .46, -.075]], .009, gold, group, 8)
      for (let i = 0; i < 3; i++) ball(.016, ivory, side * .14 + (i - 1) * .037, .065, .197)
    }
    tube([[0, .14, -.1], [.21, .095, -.2], [.34, .11, -.09], [.3, .18, .05]], .045, body)
    cylinder(0, .055, .1, gold, .3, .22, .05, group, 5)
    for (const y of [.21, .29, .37]) {
      const stripe = torus(.105, .006, gold, 0, y, .145)
      stripe.scale.y = .25
    }
  } else if (item.shape === 'phoenix-bird') {
    const flame = material('#f4be58', { metalness: .65, roughness: .28 })
    const tip = material('#f9e0a0', { emissive: '#f7bd57', emissiveIntensity: .14 })
    ellipsoid(0, .48, 0, .105, .23, .09, body)
    ball(.095, body, 0, .735, .035)
    cylinder(0, .036, .11, gold, 0, .724, .14, group, 5).rotation.x = Math.PI / 2
    for (const side of [-1, 1]) {
      ball(.016, dark, side * .052, .759, .105)
      polygon([[0, 0], [.06 * side, .14], [.09 * side, .015]], .018, flame, side * .015, .795, .015)
      const wing = polygon([[0, 0], [.1 * side, .2], [.43 * side, .39], [.33 * side, .08], [.17 * side, -.09]], .035, body, side * .06, .51, -.025)
      wing.rotation.y = side * -.12
      for (let i = 0; i < 5; i++) {
        const feather = ellipsoid(side * (.17 + i * .053), .55 + i * .055, .009, .028, .15, .023, i % 2 ? flame : gold)
        feather.rotation.z = side * -.55
        ball(.02, tip, side * (.235 + i * .053), .68 + i * .055, .005)
      }
      cylinder(.009, .012, .12, gold, side * .037, .29, 0)
    }
    for (let i = -2; i <= 2; i++) {
      tube([[i * .018, .36, -.02], [i * .07, .22, .005], [i * .1, .08 + Math.abs(i) * .035, .04], [i * .085, .02 + Math.abs(i) * .04, .075]], .022 + (2 - Math.abs(i)) * .005, i % 2 ? flame : body)
      ellipsoid(i * .085, .045 + Math.abs(i) * .04, .075, .03, .045, .015, gold)
    }
  } else if (item.shape === 'moon-palace') {
    const jade = material('#8cbfb3', { roughness: .27, metalness: .4 })
    const cloud = material('#e9e2f3', { roughness: .8, metalness: 0 })
    for (const [x, y, z, r] of [[-.2, .08, 0, .14], [0, .06, .02, .18], [.2, .08, -.01, .14], [-.31, .105, .04, .085], [.31, .105, .03, .08]]) ellipsoid(x, y, z, r, .065, r * .7, cloud)
    const moon = torus(.32, .032, gold, .08, .56, -.16, group, Math.PI * 1.45)
    moon.rotation.z = .22
    const roof = (x, y, width, depth) => {
      polygon([[-width * .6, 0], [-width * .34, .055], [0, .16], [width * .34, .055], [width * .6, 0], [width * .38, .012], [0, .09], [-width * .38, .012]], depth, jade, x, y, -depth / 2)
      box(width * 1.15, .018, depth * 1.12, gold, x, y, 0)
    }
    for (const [x, height, width] of [[0, .44, .3], [-.245, .27, .18], [.245, .27, .18]]) {
      box(width, .04, .22, gold, x, .15, 0)
      box(width * .7, height - .14, .15, ivory, x, .17 + (height - .14) / 2, 0)
      for (const side of [-1, 1]) cylinder(.011, .011, height - .13, gold, x + side * width * .42, .17 + (height - .13) / 2, .09)
      roof(x, height + .04, width, .24)
      box(width * .24, .115, .01, dark, x, .22, .08)
    }
    box(.18, .135, .14, ivory, 0, .58, 0)
    roof(0, .65, .25, .19)
    cylinder(.008, .013, .11, gold, 0, .84, 0)
    ball(.023, glow, 0, .907, 0)
    for (const [x, y] of [[-.28, .57], [.36, .71], [-.08, .94]]) star(x, y, -.14, .033)
  } else if (item.shape === 'star-whale') {
    ellipsoid(.08, .38, 0, .34, .19, .17, body)
    ellipsoid(.22, .33, .024, .18, .105, .145, ivory)
    const tail = ellipsoid(-.29, .4, -.006, .17, .075, .09, body)
    tail.rotation.z = -.3
    for (const side of [-1, 1]) {
      const fluke = ellipsoid(-.43, .43, side * .11, .1, .034, .16, body)
      fluke.rotation.y = side * -.45
      const fin = ellipsoid(.02, .29, side * .19, .08, .032, .18, body)
      fin.rotation.x = side * -.5
      fin.rotation.y = side * .45
      ball(.018, dark, .267, .4, side * .139)
      ball(.006, ivory, .269, .409, side * .154)
    }
    polygon([[0, 0], [-.065, .12], [.06, .055], [.1, 0]], .045, body, -.02, .542, -.023)
    tube([[.32, .325, .11], [.24, .304, .146], [.13, .299, .155]], .005, gold, group, 10)
    for (const [x, y, z, r] of [[-.075, .426, .157, .028], [.07, .49, .129, .022], [.19, .465, .134, .018]]) star(x, y, z, r)
    const orbit = torus(.42, .009, gold, 0, .32, 0)
    orbit.rotation.set(1.08, .18, -.2)
    ball(.032, glow, .38, .16, .02)
    for (const [x, y, r] of [[.21, .7, .03], [.13, .79, .022], [.23, .86, .016]]) ball(r, glass, x, y, 0)
    cylinder(.013, .025, .1, glow, .1, .185, 0)
  }
  return group
}
