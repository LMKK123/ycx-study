import * as THREE from 'three'
import { createGoldenPoopModel } from './goldenPoopModel.js'
import { createExtraCollectionModel } from './collectionExtraModels.js'

export function animateCollectionModel(model, seconds) {
  model.traverse(object => object.userData.animate?.(seconds))
}

export function createCollectionModel(item) {
  if (item.shape === 'golden-poop') return createGoldenPoopModel()
  const extra = createExtraCollectionModel(item)
  if (extra) return extra
  const group = new THREE.Group()
  const body = new THREE.MeshStandardMaterial({ color: item.color, metalness: .55, roughness: .33 })
  const brass = new THREE.MeshStandardMaterial({ color: '#b5a279', metalness: .8, roughness: .24 })
  const dark = new THREE.MeshStandardMaterial({ color: '#252a27', metalness: .4, roughness: .5 })
  const light = new THREE.MeshStandardMaterial({ color: '#e9dfbc', roughness: .8 })
  function mesh(geometry, material, x = 0, y = 0, z = 0) { const m = new THREE.Mesh(geometry, material); m.position.set(x, y, z); m.castShadow = true; group.add(m); return m }
  const box = (w,h,d,m,x,y,z) => mesh(new THREE.BoxGeometry(w,h,d),m,x,y,z)
  const cylinder = (a,b,h,m,x,y,z) => mesh(new THREE.CylinderGeometry(a,b,h,32),m,x,y,z)
  const sphere = (r,m,x,y,z) => mesh(new THREE.SphereGeometry(r,24,16),m,x,y,z)
  const ring = (r,t,m,x,y,z) => mesh(new THREE.TorusGeometry(r,t,8,48),m,x,y,z)
  cylinder(.32,.34,.06,dark,0,.03,0)
  if (item.shape === 'case') {
    box(.72,.45,.32,body,0,.32,0)
    for (const x of [-.23,.23]) { box(.055,.46,.335,brass,x,.32,0); for (const y of [.14,.5]) sphere(.023,brass,x,y,.18) }
    box(.18,.025,.04,brass,0,.66,0); box(.025,.12,.04,brass,-.085,.61,0); box(.025,.12,.04,brass,.085,.61,0); box(.07,.055,.03,brass,0,.35,.18)
  } else if (item.shape === 'book') {
    box(.46,.64,.25,light,0,.4,0); box(.48,.69,.035,body,0,.4,.14); box(.48,.69,.035,body,0,.4,-.14); box(.06,.69,.28,body,-.23,.4,0)
    for (let i=0;i<4;i++) box(.27,.015,.012,brass,.025,.57-i*.065,.166)
  } else if (item.shape === 'vase') {
    mesh(new THREE.LatheGeometry([new THREE.Vector2(.13,0),new THREE.Vector2(.23,.14),new THREE.Vector2(.17,.34),new THREE.Vector2(.09,.47),new THREE.Vector2(.12,.52)],32),body,0,.08,0)
    cylinder(.014,.02,.4,brass,0,.72,0)
    for (let i=0;i<4;i++) { const leaf=sphere(.1,body,Math.sin(i*3)*.1,.65+i*.08,0); leaf.scale.set(1.4,.35,.7); leaf.rotation.z=i%2?.6:-.6 }
  } else if (item.shape === 'planet' || item.shape === 'armillary') {
    cylinder(.03,.04,.25,brass,0,.2,0); sphere(item.shape === 'planet'?.22:.09,body,0,.57,0)
    const a=ring(.33,.022,brass,0,.57,0); a.rotation.set(1.1,.25,.1)
    if(item.shape === 'armillary') { ring(.32,.015,brass,0,.57,0); const b=ring(.34,.016,brass,0,.57,0); b.rotation.y=1.1; const c=ring(.31,.013,brass,0,.57,0); c.rotation.z=.6; c.rotation.y=.4 }
  } else if(item.shape === 'crystal') {
    for(let i=0;i<5;i++) { const m=mesh(new THREE.CylinderGeometry(0,.13,.5+(i%3)*.12,5),body,(i-2)*.095,.37+(i%3)*.05,(i%2)*.09); m.rotation.z=(i-2)*-.15 }
  } else if(item.shape === 'clock') {
    box(.44,.57,.2,body,0,.38,0); const top=cylinder(.22,.22,.2,body,0,.66,0); top.rotation.x=Math.PI/2
    const face=cylinder(.18,.18,.025,light,0,.6,.12); face.rotation.x=Math.PI/2
    for(let i=0;i<12;i++) sphere(.01,dark,Math.sin(i*Math.PI/6)*.145,.6+Math.cos(i*Math.PI/6)*.145,.139)
    box(.015,.115,.012,dark,0,.65,.142); const hand=box(.1,.014,.012,dark,.045,.59,.142); hand.rotation.z=-.3
    cylinder(.015,.015,.17,brass,0,.28,.14); sphere(.055,brass,0,.2,.14)
  } else if(item.shape === 'telescope') {
    for(let i=0;i<3;i++) { const leg=cylinder(.012,.02,.5,brass,Math.cos(i*2.094)*.09,.3,Math.sin(i*2.094)*.09); leg.rotation.z=Math.cos(i*2.094)*.4; leg.rotation.x=Math.sin(i*2.094)*.4 }
    const tube=cylinder(.11,.1,.62,body,0,.65,0); tube.rotation.z=1.1
    const lens=cylinder(.12,.12,.035,dark,-.275,.79,0); lens.rotation.z=1.1
  } else if(item.shape === 'cup') {
    cylinder(.035,.06,.25,brass,0,.24,0)
    mesh(new THREE.LatheGeometry([new THREE.Vector2(.05,0),new THREE.Vector2(.15,.09),new THREE.Vector2(.23,.32),new THREE.Vector2(.24,.36)],32),body,0,.36,0)
    for (const x of [-.23,.23]) { const handle=ring(.12,.025,brass,x,.6,0); handle.scale.x=.7 }
  } else {
    cylinder(.035,.055,.18,brass,0,.17,0)
    const shape=new THREE.Shape(); shape.moveTo(0,0); shape.bezierCurveTo(-.1,.12,-.38,.24,-.25,.43); shape.bezierCurveTo(-.16,.58,-.02,.48,0,.39); shape.bezierCurveTo(.02,.48,.16,.58,.25,.43); shape.bezierCurveTo(.38,.24,.1,.12,0,0)
    mesh(new THREE.ExtrudeGeometry(shape,{depth:.1,bevelEnabled:true,bevelSegments:1,steps:1,bevelSize:.04,bevelThickness:.04}),body,0,.22,0)
    ring(.34,.013,brass,0,.5,-.03)
  }
  group.rotation.y=.18
  return group
}
