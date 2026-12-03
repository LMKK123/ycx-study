import { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js'
import { collectionItemsForUser, qualityOf } from '../data/collectibles'
import { COLLECTION_SLOTS, slotQuality } from '../lib/collectionSlots.js'
import { getCurrentUser } from '../lib/auth'
import { useCollectionCatalog } from '../hooks/useCollectionCatalog'
import { createCollectionModel, animateCollectionModel } from '../lib/collectionModels'

export default function CollectionRoom3D({ slots, inventory, lights, onSlot, username = getCurrentUser(), darkened = false, season = 1 }) {
  const catalog = useCollectionCatalog()
  const items = useMemo(() => collectionItemsForUser(username, inventory), [catalog, username, inventory])
  const collectibleOf = id => items.find(item => item.id === id)
  const host = useRef(null)
  const pickRef = useRef(onSlot)
  const [failed, setFailed] = useState(false)
  useEffect(() => { pickRef.current = onSlot }, [onSlot])
  useEffect(() => {
    let renderer
    try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false }) } catch { setFailed(true); return }
    const element = host.current
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.8))
    renderer.setClearColor('#181818'); renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05
    element.appendChild(renderer.domElement)
    const scene = new THREE.Scene()
    const pmrem = new THREE.PMREMGenerator(renderer)
    const environmentRoom = new RoomEnvironment()
    const environment = pmrem.fromScene(environmentRoom, .035)
    scene.environment = environment.texture
    scene.environmentIntensity = darkened ? .01 : .22
    environmentRoom.dispose()
    pmrem.dispose()
    scene.fog = new THREE.Fog('#181818', 18, 33)
    const camera = new THREE.PerspectiveCamera(43, 1, .1, 70)
    const ambient = new THREE.HemisphereLight('#e5e5e5', '#282828', darkened ? .03 : .32); scene.add(ambient)
    // An off-centre key leaves a readable dark side on each object.
    const mainLight = new THREE.DirectionalLight('#f2f2f2', darkened ? 0 : 2.8)
    mainLight.position.set(-3.8,5.65,3.4); mainLight.target.position.set(0,1.8,-3.2)
    scene.add(mainLight,mainLight.target)
    const fill = new THREE.DirectionalLight('#d6d6d6', darkened ? 0 : .45)
    fill.position.set(8,3,3); scene.add(fill)
    // The luminous ceiling also illuminates surfaces and makes broad metal highlights.
    RectAreaLightUniformsLib.init()
    const ceilingLight = new THREE.RectAreaLight('#ededed', darkened ? 0 : 3, 12.8, 3.4)
    ceilingLight.position.set(0,5.64,.1); ceilingLight.lookAt(0,0,.1); scene.add(ceilingLight)
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFShadowMap
    // The room is static: only rebuild shadow maps when a model arrives.
    renderer.shadowMap.autoUpdate = false
    renderer.shadowMap.needsUpdate = true
    mainLight.castShadow = true
    mainLight.shadow.mapSize.set(2048,2048)
    Object.assign(mainLight.shadow.camera,{left:-15,right:15,top:9,bottom:-9,near:.1,far:35})
    mainLight.shadow.bias=-.00015
    mainLight.shadow.normalBias=.025
    // Neutral room materials only; collectible materials and upgrade lights retain their colors.
    const metal = new THREE.MeshStandardMaterial({color:'#242424',metalness:.75,roughness:.36})
    const trim = new THREE.MeshStandardMaterial({color:'#969696',metalness:.85,roughness:.27})
    const warm = new THREE.MeshStandardMaterial({color:'#fff4c6',emissive:'#fff1c2',emissiveIntensity:2.1})
    const white = new THREE.MeshStandardMaterial({color:'#f4faf4',emissive:'#f1fff5',emissiveIntensity:1.4})
    const pickups = [], animatedModels = []
    // Each shadowed spotlight consumes a fragment texture unit for every lit
    // material. Reserve units for GLB maps, environment, area light and key shadow;
    // otherwise textured models can fail to draw while still casting shadows.
    const maxBayShadows = Math.max(0, Math.min(4, renderer.capabilities.maxTextures - 12))
    let bayShadowCount = 0
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    function box(parent,w,h,d,x,y,z,mat) { const mesh=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat); mesh.position.set(x,y,z); mesh.receiveShadow=true; mesh.castShadow=true; parent.add(mesh); return mesh }
    box(scene,24,.25,26,0,-.15,2,new THREE.MeshStandardMaterial({color:'#484848',metalness:.35,roughness:.48}))
    // Shared, soft contact occlusion anchors small plinths to their shelves.
    const contactCanvas=document.createElement('canvas'); contactCanvas.width=contactCanvas.height=64
    const contactCtx=contactCanvas.getContext('2d')
    const contactGradient=contactCtx.createRadialGradient(32,32,7,32,32,31)
    contactGradient.addColorStop(0,'rgba(0,0,0,.65)'); contactGradient.addColorStop(.5,'rgba(0,0,0,.28)'); contactGradient.addColorStop(1,'rgba(0,0,0,0)')
    contactCtx.fillStyle=contactGradient; contactCtx.fillRect(0,0,64,64)
    const contactMaterial=new THREE.MeshBasicMaterial({map:new THREE.CanvasTexture(contactCanvas),transparent:true,depthWrite:false,toneMapped:false})
    // Dark floor inlays and plinths give the room depth even with empty bays.
    for(let i=-6;i<=6;i++) box(scene,.018,.005,16,i*1.5,0,3,trim)
    for(let i=0;i<9;i++) box(scene,19,.005,.018,0,.005,-3+i*1.5,trim)
    box(scene,16,.6,.95,0,.3,-3.25,metal)
    box(scene,16,.16,1.05,0,.65,-3.2,trim)
    box(scene,16,.6,1,0,5.53,-3.2,metal)
    box(scene,17,.3,12,0,6.05,1,metal)
    // A recessed luminous ceiling with dark triangular mullions, like the reference.
    // Everything lies in the X/Z ceiling plane; the braces sit below the diffuser.
    const ceiling = new THREE.Group(); ceiling.position.set(0,5.83,.1); scene.add(ceiling)
    const ceilingGlow = new THREE.MeshStandardMaterial({color:'#dedede',emissive:'#e8e8e8',emissiveIntensity:darkened?0:1.2,roughness:.8})
    box(ceiling,13.2,.12,3.8,0,.025,0,metal)
    box(ceiling,12.8,.025,3.4,0,-.055,0,ceilingGlow)
    for(const z of [-1.75,1.75]) box(ceiling,13.1,.14,.12,0,-.1,z,metal)
    for(const x of [-6.45,6.45]) box(ceiling,.12,.14,3.6,x,-.1,0,metal)
    function ceilingBrace(x1,z1,x2,z2) {
      const beam=box(ceiling,.055,.075,Math.hypot(x2-x1,z2-z1),(x1+x2)/2,-.12,(z1+z2)/2,trim)
      beam.rotation.y=Math.atan2(x2-x1,z2-z1)
    }
    for(let i=0;i<8;i++) {
      const x=-6.4+i*1.6
      ceilingBrace(x,-1.7,x+.8,1.7)
      ceilingBrace(x+.8,1.7,x+1.6,-1.7)
    }
    function bay(parent, id, x, y, width, height) {
      const group = new THREE.Group(); group.position.set(x,y,0); parent.add(group)
      const item = collectibleOf(slots[id]); const level = lights[item?.id] || 0
      const lit = !darkened && !!item && level > 0
      // Matte grey-white backing receives real shadows instead of emitting flat white.
      const back = new THREE.MeshStandardMaterial({ color:'#b8b8b8', roughness:.92 })
      const panel = box(group,width-.035,height-.035,.075,0,height/2,-.27,back)
      panel.userData.slot=id; pickups.push(panel)
      for(const xx of [-width/2,width/2]) {const frame=box(group,.035,height,.68,xx,height/2,.025,metal);frame.castShadow=true}
      box(group,width,.045,.68,0,0,.025,trim).castShadow=true; box(group,width,.045,.68,0,height,.025,metal).castShadow=true
      box(group,width-.08,.018,.032,0,.035,.35,trim)
      if (season >= 2) box(group,.2,.022,.035,0,.036,.353,new THREE.MeshStandardMaterial({color:qualityOf(slotQuality(id,season)).color,roughness:.6}))
      box(group,.16,.035,.09,0,height-.045,.24,lit?(level===2?warm:white):metal)
      if(lit) {
        // Every bay keeps real illumination; only a few fixtures need a local
        // shadow map, in addition to the shared directional and contact shadows.
        const spot=new THREE.SpotLight(level===2?'#ffd58a':'#edf5ff', (level===2?7:5)*height*height, height*2.5, Math.atan2(width*.65,height*.8), .65, 2)
        spot.position.set(0,height-.085,.27); spot.target.position.set(0,.08,-.08)
        spot.castShadow=bayShadowCount < maxBayShadows
        if(spot.castShadow) bayShadowCount++
        spot.shadow.mapSize.set(512,512)
        spot.shadow.camera.near=.025; spot.shadow.camera.far=height*2.5
        spot.shadow.bias=-.0002; spot.shadow.normalBias=.006
        group.add(spot,spot.target)
      }
      if(item) {
        const model=item.modelUrl ? new THREE.Group() : createCollectionModel(item)
        let scale=Math.min(width*.76,height*(item.shape==='golden-poop'?.68:.87))
        if(model.userData.fitDisplayBay) {
          // New sculptures have real depth; keep their back faces inside the shallow cabinet.
          const bounds=new THREE.Box3().setFromObject(model); const size=bounds.getSize(new THREE.Vector3()); const center=bounds.getCenter(new THREE.Vector3())
          scale=Math.min(scale,(width-.1)/size.x,(height-.1)/size.y,.52/size.z)
          model.position.set(-center.x*scale,.025-bounds.min.y*scale,.03-center.z*scale)
        } else model.position.set(0,.025,.03)
        model.scale.setScalar(scale); group.add(model)
        if(item.modelUrl && item.imageUrl) {
          // Show a render of the actual source model while its full geometry downloads.
          const texture=new THREE.TextureLoader().load(item.imageUrl,()=>{if(disposed)texture.dispose();else renderer.shadowMap.needsUpdate=true})
          texture.colorSpace=THREE.SRGBColorSpace
          const image=new THREE.Mesh(new THREE.PlaneGeometry(.8,.8),new THREE.MeshBasicMaterial({map:texture,transparent:true,toneMapped:false}))
          image.position.set(0,.4,.16); model.add(image)
        }
        if (model.userData.animated) animatedModels.push(model)
        const contact=new THREE.Mesh(new THREE.PlaneGeometry(Math.min(width-.08,scale*.95),.58),contactMaterial)
        contact.rotation.x=-Math.PI/2; contact.position.set(0,.024,.03); group.add(contact)
        const registerModel=object=>{ if(object.isMesh) { const materials=Array.isArray(object.material)?object.material:[object.material]; object.castShadow=materials.some(mat=>!mat.transparent || mat.opacity===1); object.receiveShadow=true; object.userData.slot=id; pickups.push(object) } }
        model.traverse(registerModel)
        if(item.modelUrl) new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).load(item.modelUrl, gltf=>{
          if(disposed) { disposeObject(gltf.scene); return }
          gltf.scene.rotation.y+=item.roomRotationY || 0
          const bounds=new THREE.Box3().setFromObject(gltf.scene); const size=bounds.getSize(new THREE.Vector3()); const center=bounds.getCenter(new THREE.Vector3()); gltf.scene.position.sub(center); const wrapper=new THREE.Group(); wrapper.add(gltf.scene); wrapper.scale.setScalar(scale/Math.max(size.x,size.y,size.z)); wrapper.position.set(0,height*.43,.05); group.remove(model); disposeObject(model); group.add(wrapper)
          model.traverse(object=>{const index=pickups.indexOf(object);if(index!==-1)pickups.splice(index,1)})
          wrapper.traverse(registerModel)
          renderer.shadowMap.needsUpdate=true
        },undefined,()=>{})
      }
    }
    const backGroup = new THREE.Group(); backGroup.position.set(0,.72,-3.2); scene.add(backGroup)
    COLLECTION_SLOTS.filter(slot => slot.cabinet === 'back').forEach(({id,x,y,width,height}) => bay(backGroup,id,x,y,width,height))
    for(let side=0;side<2;side++) {
      const angle = side === 0 ? -135 + 180 : 135 - 180  // 外展钝角且正面朝前
      const group=new THREE.Group(); 
      group.position.set(side===0?-9.5:9.5,.72,-.1); // 左右外移至±9.5
      group.rotation.y = angle * Math.PI / 180
      scene.add(group)
      box(group,6.2,.72,.8,0,-.36,0,metal); box(group,6.2,.1,.86,0,0,0,trim)
      COLLECTION_SLOTS.filter(slot => slot.cabinet === (side === 0 ? 'left' : 'right')).forEach(({id,x,y,width,height}) => bay(group,id,x,y,width,height))
      box(group,6.2,.45,.8,0,4.62,0,metal)
    }
    // Central console, as in the reference room.
    box(scene,.48,.55,.4,0,.29,1.1,metal)
    const screen=box(scene,.4,.24,.025,0,.63,1.12,new THREE.MeshStandardMaterial({color:'#bcbcbc',emissive:'#737373',emissiveIntensity:.5})); screen.rotation.x=-.2
    box(scene,.62,.04,.48,0,.07,1.1,trim)
    let disposed=false; let frame; let press=null
    // Always face the center. Only the viewing distance adapts to screen size.
    const resize=()=>{
      const w=element.clientWidth,h=Math.max(1,element.clientHeight)
      renderer.setSize(w,h)
      camera.aspect=w/h
      camera.position.set(0,3.35,camera.aspect<1?22:camera.aspect<1.5?17:12.4)
      camera.lookAt(0,2.65,-2)
      camera.updateProjectionMatrix()
    }
    const observer=new ResizeObserver(resize); observer.observe(element)
    const raycaster=new THREE.Raycaster(); const pointer=new THREE.Vector2()
    const hit=event=>{const rect=renderer.domElement.getBoundingClientRect();pointer.set((event.clientX-rect.left)/rect.width*2-1,-(event.clientY-rect.top)/rect.height*2+1);raycaster.setFromCamera(pointer,camera);return raycaster.intersectObjects(pickups,false)[0]?.object.userData.slot}
    const down=e=>{
      if(!e.isPrimary || e.button!==0)return
      press={id:e.pointerId,x:e.clientX,y:e.clientY,moved:false}
      renderer.domElement.setPointerCapture(e.pointerId)
    }
    const cancel=e=>{if(press?.id===e.pointerId)press=null}
    const up=e=>{
      if(press?.id!==e.pointerId)return
      const isClick=!press.moved && Math.hypot(e.clientX-press.x,e.clientY-press.y)<8
      press=null
      if(renderer.domElement.hasPointerCapture(e.pointerId))renderer.domElement.releasePointerCapture(e.pointerId)
      if(isClick){const id=hit(e);if(id!=null)pickRef.current(id)}
    }
    const move=e=>{
      if(press?.id===e.pointerId && Math.hypot(e.clientX-press.x,e.clientY-press.y)>=8)press.moved=true
      renderer.domElement.style.cursor=hit(e)!=null?'pointer':'default'
    }
    const handlers={pointerdown:down,pointerup:up,pointermove:move,pointercancel:cancel,lostpointercapture:cancel}
    Object.entries(handlers).forEach(([event,handler])=>renderer.domElement.addEventListener(event,handler))
    const render=time=>{if(disposed)return;if(!reducedMotion)animatedModels.forEach(model=>animateCollectionModel(model,(time||0)/1000));renderer.render(scene,camera);frame=requestAnimationFrame(render)}
    resize();render()
    const contextLost=e=>{e.preventDefault();setFailed(true)};renderer.domElement.addEventListener('webglcontextlost',contextLost)
    function disposeObject(object) {object.traverse(o=>{o.shadow?.dispose();o.geometry?.dispose();const materials=Array.isArray(o.material)?o.material:[o.material];materials.filter(Boolean).forEach(m=>{m.map?.dispose();m.dispose()})})}
    return ()=>{disposed=true;cancelAnimationFrame(frame);observer.disconnect();Object.entries(handlers).forEach(([event,handler])=>renderer.domElement.removeEventListener(event,handler));renderer.domElement.removeEventListener('webglcontextlost',contextLost);disposeObject(scene);environment.dispose();renderer.dispose();renderer.domElement.remove()}
  },[slots,inventory,lights,items,darkened,season])
  return <div className="room-viewport" ref={host} aria-label="三面收藏展柜，固定正面视角，点击格子布置藏品">{failed && <div className="webgl-fallback"><p>当前设备无法显示 3D，仍可选择展位布置藏品。</p><div>{COLLECTION_SLOTS.map(({id})=><button key={id} onClick={()=>onSlot(id)}>{String(id+1).padStart(2,'0')} · {season >= 2 ? `${qualityOf(slotQuality(id,season)).name.split(' · ')[0]}色专属 · ` : ''}{collectibleOf(slots[id])?.name || '空展位'}</button>)}</div></div>}</div>
}
