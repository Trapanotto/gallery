import {createWCDoor} from './wc-door';
import {createStoneReflection} from './stone-reflection';
import * as THREE from 'three';
import { mergeSpatialStatic } from './spatial-static';
import { assetUrl } from './assets';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

export function createMuseumRenderer(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, onAssetLoaded: () => void = () => {}, coarsePointer=false) {
  RectAreaLightUniformsLib.init();
  const door=createWCDoor();
  renderer.shadowMap.enabled = !coarsePointer;
  renderer.shadowMap.type = renderer.getPixelRatio() <= 1.2 ? THREE.BasicShadowMap : THREE.PCFSoftShadowMap;
  renderer.toneMappingExposure = 1;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const roomEnvironment = new RoomEnvironment();
  const environment = pmrem.fromScene(roomEnvironment, 0.04);
  scene.environment = environment.texture;
  scene.environmentIntensity = 0.22;
  roomEnvironment.dispose(); pmrem.dispose();
  const ambient = new THREE.HemisphereLight(0xe3e9ef, 0x4d3a23, 0.28);
  scene.add(ambient);
  const foyerLights = new THREE.Group();
  scene.add(foyerLights);
  const area = (color: number, intensity: number, w: number, h: number, p: number[], target: number[]) => {
    const light = new THREE.RectAreaLight(color, intensity, w, h);
    light.position.set(p[0], p[1], p[2]); light.lookAt(target[0], target[1], target[2]); foyerLights.add(light);
  };
  area(0xffdab0, 2.8, 24, 12, [0,5.8,2], [0,0,0]);
  for (const side of [-1,1]) {


    area(side < 0 ? 0xffdfb0 : 0xa9cfff, side < 0 ? 2.5 : 1.1, 6.5, .25, [side*5,5.65,-8.9], [side*5,2,-9.8]);
  }


  area(0xffe5c3,6,.36,.58,[26.2,2.59,26.54],[26.2,.8,26.43]);
  // Local warm grazing light, without sharing the foyer reflection capture.
  for(const z of [-13,17])area(0xffc17a,4,3.5,35,[72.3,25,z],[72.8,25,z]);
  for(const z of [-22.5,26.5])area(0xffbc70,2,32,25,[48,15,z],[48,15,z>0?26.9:-22.9]);
  area(0xffd39a,4,9,.15,[72.5,1,2],[72.7,6,2]);
  // Confine the sky to a horizontal cap above the room, avoiding the other galleries.
  const skyTexture=new THREE.TextureLoader().load(assetUrl('/textures/wc-cloud-sky-v2.webp'));skyTexture.colorSpace=THREE.SRGBColorSpace;
  skyTexture.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());
  const skyCap=new THREE.Mesh(new THREE.CircleGeometry(700,64),new THREE.MeshBasicMaterial({map:skyTexture,side:THREE.DoubleSide,toneMapped:false,fog:false}));
  skyCap.frustumCulled=false;
  skyCap.material.onBeforeCompile=shader=>{shader.vertexShader=shader.vertexShader.replace('#include <project_vertex>','#include <project_vertex>\n gl_Position.z=gl_Position.w*.9999;');};
  skyCap.rotation.set(Math.PI/2,0,Math.PI/2);skyCap.position.set(48,600,2);scene.add(skyCap);
  // Close the overhead seam at both gallery portals. These opaque ceiling
  // panels keep the foyer-to-gallery transition fully enclosed; the sky cap
  // above remains reserved for the separate open-roof room.
  const galleryEntryCeilings: THREE.Mesh<THREE.PlaneGeometry,THREE.MeshStandardMaterial>[]=[];
  for(const x of [-12,12]){
    const entryCeiling=new THREE.Mesh(new THREE.PlaneGeometry(4,7.2),new THREE.MeshStandardMaterial({color:x<0?0xe4e2dc:0x151820,roughness:.78,metalness:0,side:THREE.DoubleSide}));
    entryCeiling.rotation.x=Math.PI/2;
    entryCeiling.position.set(x,4.985,-13.6);
    entryCeiling.renderOrder=2;
    entryCeiling.frustumCulled=false;
    scene.add(entryCeiling);galleryEntryCeilings.push(entryCeiling);
  }
  const wcSpot=new THREE.SpotLight(0xfff8e9,16000,90,Math.atan(2.25/74.66),.12,2);wcSpot.position.set(48,75.2,2);wcSpot.target.position.set(48,.6,2);wcSpot.castShadow=true;wcSpot.shadow.autoUpdate=false;wcSpot.shadow.needsUpdate=true;wcSpot.shadow.mapSize.set(1024,1024);wcSpot.shadow.normalBias=.025;foyerLights.add(wcSpot,wcSpot.target);
  // Lightweight soft light shaft, bounded to the WC pool; no volumetric render pass.
  const shaftMaterial=new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,side:THREE.DoubleSide,blending:THREE.AdditiveBlending,
    vertexShader:`varying vec3 n;varying vec3 v;varying vec2 uvv;void main(){uvv=uv;n=normalize(normalMatrix*normal);vec4 p=modelViewMatrix*vec4(position,1.);v=-p.xyz;gl_Position=projectionMatrix*p;}`,
    fragmentShader:`varying vec3 n;varying vec3 v;varying vec2 uvv;void main(){float edge=pow(abs(dot(normalize(n),normalize(v))),1.5);float ends=smoothstep(0.,.18,uvv.y)*(1.-smoothstep(.88,1.,uvv.y));gl_FragColor=vec4(1.,.96,.85,.13*edge*ends);}`
  });
  const shaft=new THREE.Mesh(new THREE.CylinderGeometry(1.60,2.25,74.46,64,1,true),shaftMaterial);
  shaft.position.set(48,37.77,2);foyerLights.add(shaft);
  const hero = new THREE.SpotLight(0xffdbac, 65, 15, .5, .65, 2);
  hero.position.set(0,5.6,-5.4); hero.target.position.set(0,1.3,-8.5);hero.castShadow=true;hero.shadow.autoUpdate=false;hero.shadow.needsUpdate=true;hero.shadow.mapSize.set(1024,1024);hero.shadow.normalBias=.025;hero.shadow.bias=-.0003;foyerLights.add(hero,hero.target);
  const fills = [-1,1].map(side=>{
    const l = new THREE.RectAreaLight(side<0?0xffe7c5:0xbed2ed,side<0?1.5:2.2,12,200);
    l.position.set(side*12,4.9,-110);l.lookAt(side*12,0,-110);scene.add(l);return l;
  });
  const roomMaterials = new Map<number, { material: THREE.MeshStandardMaterial; emission: number; color: THREE.Color }[]>();
  function setRoomLighting(activeRoom: number) {
    roomMaterials.forEach((entries, room) => entries.forEach(({material, emission, color}) => {
      const strength = 1;
      material.emissiveIntensity = emission * THREE.MathUtils.lerp(.025, 1, strength);
      material.color.copy(color).multiplyScalar(THREE.MathUtils.lerp(room >= 10 ? .55 : .35, 1, strength));
      material.envMapIntensity = material.userData.drySurface ? .28 : THREE.MathUtils.lerp(.12, .6, strength);
    }));
  }
  let stoneReflection: ReturnType<typeof createStoneReflection> | undefined;
  let previous = -99;
  // Dark end caps hide the bright scene background beyond culled Oneiric rooms.
  const oneiricCaps=new Map<number,THREE.Mesh>();
  const capGeometry=new THREE.PlaneGeometry(15.2,6.5);
  const capMaterial=new THREE.MeshBasicMaterial({color:0x080909,side:THREE.DoubleSide,fog:false,toneMapped:false});
  for(let bay=0;bay<10;bay++){
    const cap=new THREE.Mesh(capGeometry,capMaterial);
    cap.position.set(12,3.2,-10-bay*20-.04);cap.visible=false;
    scene.add(cap);oneiricCaps.set(10+bay,cap);
  }
  // Keep the WC entrance recognizable while the detailed 2.9 MB exhibit is
  // still downloading. The proxy uses the same world-space opening as the
  // GLB and is replaced as soon as the full model attaches.
  let wcFallback: THREE.Group | undefined;
  const fallbackDoorMaterial = new THREE.MeshStandardMaterial({color:0x8e8b82,roughness:.86,metalness:0});
  const fallbackFrameMaterial = new THREE.MeshStandardMaterial({color:0x77746c,roughness:.92,metalness:0});
  const fallbackSignMaterial = new THREE.MeshStandardMaterial({color:0x292822,roughness:.78,metalness:0});
  const fallbackWallTexture = new THREE.TextureLoader().load(assetUrl('/textures/wc-wall-v2.webp'));
  fallbackWallTexture.colorSpace=THREE.SRGBColorSpace;
  fallbackWallTexture.anisotropy=Math.min(4,renderer.capabilities.getMaxAnisotropy());
  fallbackDoorMaterial.map=fallbackWallTexture;fallbackDoorMaterial.needsUpdate=true;
  fallbackFrameMaterial.map=fallbackWallTexture;fallbackFrameMaterial.needsUpdate=true;
  const fallbackBox = (size:THREE.Vector3, position:THREE.Vector3, material:THREE.Material, name:string) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(size.x,size.y,size.z),material);
    mesh.position.copy(position);mesh.name=name;mesh.castShadow=true;mesh.receiveShadow=true;return mesh;
  };
  {
    const root = new THREE.Group();root.name='WC entrance fallback';root.userData.galleryRoom=-1;
    const pivot = new THREE.Group();pivot.name='WC door pivot';pivot.position.set(22.98,0,1.25);
    const leaf = fallbackBox(new THREE.Vector3(.16,2.75,1.49),new THREE.Vector3(0,1.38,.745),fallbackDoorMaterial,'WC door leaf');
    pivot.add(leaf);
    root.add(pivot);
    root.add(fallbackBox(new THREE.Vector3(.18,3.8,1),new THREE.Vector3(23,1.9,.75),fallbackFrameMaterial,'WC door frame'));
    root.add(fallbackBox(new THREE.Vector3(.18,3.8,1),new THREE.Vector3(23,1.9,3.25),fallbackFrameMaterial,'WC door frame'));
    root.add(fallbackBox(new THREE.Vector3(.18,1.04,1.5),new THREE.Vector3(23,3.28,2),fallbackFrameMaterial,'WC door head'));
    root.add(fallbackBox(new THREE.Vector3(.025,.24,.42),new THREE.Vector3(22.88,2.85,2),fallbackSignMaterial,'WC door sign'));
    scene.add(root);wcFallback=root;door.attach(root);
  }

  const removeWCFallback = () => {
    if (!wcFallback) return;
    scene.remove(wcFallback);
    wcFallback.traverse(object=>{
      if (object instanceof THREE.Mesh) object.geometry.dispose();
    });
    wcFallback=undefined;
  };

  function update(room:number) {
    if(room===previous)return;
    previous=room;
    // Keep two gallery bays visible from the foyer so the +2 lookahead is also
    // visible through the entrance on phones and desktop.
    const foyerMargin=2;
    const roomMargin=2;
    scene.children.forEach(object => {
      const index=object.userData.galleryRoom;
      if(typeof index !== 'number') return;
      // Keep a small doorway margin so the next room remains visible.
      object.visible = room < 0 ? index < 0 || index % 10 <= foyerMargin :
        index < 0 ? room % 10 <= foyerMargin :
        Math.floor(index/10) === Math.floor(room/10) ? Math.abs(index-room)<=roomMargin :
        (room%10===0 && index%10===0) || (room%10>=8 && index%10>=8);
    });
    oneiricCaps.forEach((cap,index)=>{
      const model=scene.children.find(o=>o.userData.galleryRoom===index);
      cap.visible=!!model&&!model.visible;
    });
    setRoomLighting(room);
    foyerLights.visible = true;
    ambient.intensity = .42;
    scene.environmentIntensity = .34;
    fills.forEach((light,index)=>{light.intensity=index===0?1.5:2.2;});
    const bay = room < 0 ? 0 : room % 10;
    fills.forEach(l=>{l.visible=true;});

  }
  update(-1);
  // Canvas antialiasing does not apply to the composer's offscreen scene pass.
  const sceneTarget = new THREE.WebGLRenderTarget(1,1,{type:THREE.HalfFloatType});
  sceneTarget.samples = Math.min(2, renderer.capabilities.maxSamples);
  const composer = new EffectComposer(renderer, sceneTarget);
  composer.addPass(new RenderPass(scene,camera));
  let performanceMode = coarsePointer;
  const bloom = new UnrealBloomPass(new THREE.Vector2(1,1),.12,.35,1.5);bloom.enabled=!performanceMode;composer.addPass(bloom);composer.addPass(new OutputPass());
  let disposed=false;
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const loaded: THREE.Object3D[]=[];
  let wcLoadStarted = false;
  let wcRetryTimer: ReturnType<typeof setTimeout> | undefined;
  let loadWC = () => {};
  const ready = Promise.all(['foyer-wc-monument','helvetia-gallery','oneiric-gallery'].map(name=>loader.loadAsync(assetUrl('/models/'+name+'.glb?v=gallery-stable-v1')).then(model => { onAssetLoaded(); return model; }))).then(async ([foyer,light,dark])=>{
    if(disposed)return;
    const configure=(object:THREE.Object3D)=>object.traverse(o=>{
      if(o instanceof THREE.Mesh){o.castShadow=true;o.receiveShadow=true;
        const materials=Array.isArray(o.material)?o.material:[o.material];
        materials.forEach(m=>{if(['Natural smoked oak','Honed ivory marble','Silver taupe limestone','Polished midnight marble'].includes(m.name)){m.userData.drySurface=true;m.metalness=0;m.roughness=m.name==='Natural smoked oak'?.62:m.name==='Polished midnight marble'?.3:.36;m.roughnessMap=null;m.normalScale.set(.12,.12);m.envMapIntensity=.28;}if(m.map){m.map.colorSpace=THREE.SRGBColorSpace;m.map.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());}});
        // Thin luminous strips must not shadow themselves or neighbouring strips.
        if(materials.some(m=>m.emissive && m.emissiveIntensity>0 && m.emissive.getHex()!==0)) {
          o.castShadow=false;o.receiveShadow=false;
        }
      }
    });
    // Dim the actual emissive materials so the portal is soft even from the foyer.
    const tuned = new Set<THREE.Material>();
    [foyer.scene,dark.scene].forEach(root=>root.traverse(o=>{
      if (!(o instanceof THREE.Mesh)) return;
      (Array.isArray(o.material)?o.material:[o.material]).forEach((m:THREE.MeshStandardMaterial)=>{
        if(tuned.has(m))return;tuned.add(m);
        if(m.name==='Ice LED 5500K') { m.emissiveIntensity=.65; m.color.setRGB(.13,.19,.28); }
        else if(m.name==='Warm LED 2700K') m.emissiveIntensity=root===dark.scene?1:1.8;
      });
    }));
    // Remove benches and artificial foyer joint strips before merging.
    [foyer.scene,light.scene,dark.scene].forEach(root => {
      const benches: THREE.Object3D[] = [];
      root.traverse(object => { if (/bench|Stone[ _]slab[ _]joint|Plaque[ _]halo/i.test(object.name)) benches.push(object); });
      benches.forEach(object => object.removeFromParent());
    });
    foyer.scene.traverse(object=>{
      if(object instanceof THREE.Mesh && /Foyer_floor|Curved_.*inlay|Foyer floor|Curved .*inlay/i.test(object.name)){
        object.material=object.material.clone();object.material.userData.foyerFloor=true;
      }
    });
    let ivoryFloor: THREE.MeshStandardMaterial | undefined;
    foyer.scene.traverse(object=>{
      if(object instanceof THREE.Mesh && object.material.userData.foyerFloor && object.material.name==='Honed ivory marble')ivoryFloor=object.material;
    });
    if(!ivoryFloor)throw new Error('Entrance ivory floor material missing');
    light.scene.traverse(object=>{
      if(object instanceof THREE.Mesh && /^helvetia[ _]floor$/i.test(object.name)){
        object.material=ivoryFloor!.clone();object.material.userData.foyerFloor=true;
      }
    });
    dark.scene.traverse(object=>{
      if(object instanceof THREE.Mesh && /^oneiric[ _]floor$/i.test(object.name)){
        object.material=object.material.clone();object.material.userData.foyerFloor=true;
      }
    });
    [foyer.scene,light.scene,dark.scene].forEach(mergeSpatialStatic);
    const isolateMaterials = (model: THREE.Object3D, room: number) => {
      const clones = new Map<THREE.MeshStandardMaterial, THREE.MeshStandardMaterial>();
      model.traverse(o => {
        if (!(o instanceof THREE.Mesh)) return;
        const clone = (source: THREE.MeshStandardMaterial) => {
          if (!clones.has(source)) clones.set(source, source.clone());
          return clones.get(source)!;
        };
        o.material = Array.isArray(o.material) ? o.material.map(clone) : clone(o.material);
      });
      roomMaterials.set(room, [...clones.values()].map(material => ({material, emission: material.emissiveIntensity, color: material.color.clone()})));
    };
    const attachWC = (wc: {scene: THREE.Object3D}) => {
      wc.scene.rotation.y=-Math.PI/2;wc.scene.position.set(27,0,2);wc.scene.userData.galleryRoom=-1;
      wc.scene.traverse(o=>{if(o instanceof THREE.Mesh && o.name==='Room_floor'){o.material=o.material.clone();o.material.userData.foyerFloor=false;}});
      configure(wc.scene);
      wc.scene.traverse(o=>{if(o instanceof THREE.Mesh && /Room|recess|skirting|opening/.test(o.name)){const mats=Array.isArray(o.material)?o.material:[o.material];const adjusted=mats.map(m=>{const c=m.clone();if(c instanceof THREE.MeshStandardMaterial){c.color.multiplyScalar(.30);c.envMapIntensity=0;c.fog=false;}return c;});o.material=Array.isArray(o.material)?adjusted:adjusted[0];}});
      // Keep every WC surface independent of the foyer's bright distance fog,
      // including the narrow, inactive light inserts along the floor.
      wc.scene.traverse(o=>{if(o instanceof THREE.Mesh){
        const materials=Array.isArray(o.material)?o.material:[o.material];
        materials.forEach(m=>{m.fog=false;m.needsUpdate=true;});
      }});
      wc.scene.traverse(o=>{if(o instanceof THREE.Mesh && o.name==='Room_floor'){
        const m=o.material as THREE.MeshStandardMaterial;
        m.userData.foyerFloor=false;m.roughness=.32;m.metalness=0;m.envMapIntensity=0;
        m.onBeforeCompile=shader=>{shader.fragmentShader=shader.fragmentShader.replace('#include <lights_fragment_end>','#include <lights_fragment_end>\n reflectedLight.directSpecular *= 0.20; reflectedLight.indirectSpecular *= 0.035;');};
        m.customProgramCacheKey=()=> 'wc-sanctuary-floor-v2';m.needsUpdate=true;
      }});
      wc.scene.traverse(o=>{if(o instanceof THREE.Mesh){
        const ms=Array.isArray(o.material)?o.material:[o.material];
        ms.forEach(m=>{if(m instanceof THREE.MeshStandardMaterial && m.name.includes('split charcoal') && m.map){m.bumpMap=m.map;m.bumpScale=.055;m.roughness=.9;m.needsUpdate=true;}});
      }});
      // Register the interactive parts before inserting the model.  If a
      // partially downloaded GLB is missing the pivot, the retry below can
      // recover without leaving an inert duplicate in the scene.
      door.attach(wc.scene);
      removeWCFallback();
      scene.add(wc.scene);loaded.push(wc.scene);
      stoneReflection?.invalidate();
      wc.scene.visible = previous < 0 || previous % 10 <= 1;
    };
    isolateMaterials(foyer.scene, -1);
    foyer.scene.userData.galleryRoom=-1;configure(foyer.scene);scene.add(foyer.scene);loaded.push(foyer.scene);
    for(let room=0;room<20;room++){
      const model=(room<10?light:dark).scene.clone(true);model.userData.galleryRoom=room;isolateMaterials(model, room);model.position.set(room<10?-12:12,0,-20-(room%10)*20);configure(model);scene.add(model);loaded.push(model);
    }
    // The templates were added after the initial foyer visibility pass.
    previous = -99;
    update(-1);
    let wcLoadAttempts = 0;
    loadWC = () => {
      if (disposed || wcLoadStarted) return;
      wcLoadStarted = true;
      wcLoadAttempts++;
      // Phones use the texture-reduced companion export; desktop keeps the
      // original 3 MB model for maximum close-up material detail.
      const wcUrl = coarsePointer
        ? '/models/wc-monument-mobile.glb?v=wc-mobile-v1'
        : '/models/wc-monument.glb?v=wc-detail-v24';
      void loader.loadAsync(assetUrl(wcUrl)).then(wc => {
        if (disposed) return;
        attachWC(wc);
        wcLoadStarted = false;
      }).catch(() => {
        wcLoadStarted = false;
        // A transient mobile connection or decoder failure should not make
        // the WC entrance disappear for the rest of the visit.
        if (!disposed && wcLoadAttempts < 3) {
          wcRetryTimer = setTimeout(() => {
            wcRetryTimer = undefined;
            loadWC();
          }, 1200 * wcLoadAttempts);
        }
      });
    };
    // Start the detailed room while the welcome panel is still open. The
    // fallback remains interactive until this request has finished.
    loadWC();
    // Apply the basic lighting before resolving `ready`; reflection capture and
    // shader warmup are visual enhancements and must not block the first view.
    setRoomLighting(previous);
    const finishEnhancements = async () => {
      if (disposed) return;
      // The mobile renderer already has its reduced-effects path enabled.
      // Avoid the cube-camera capture and whole-scene shader warmup here;
      // both run while the visitor can already be entering the WC and cause a
      // visible hitch.  The planar floor reflection remains available.
      if (coarsePointer) {
        stoneReflection=createStoneReflection(scene,scene,coarsePointer);
        stoneReflection.mirror.visible=true;
        return;
      }
      // A local reflection probe captures the actual stone hall and luminous portals.
      const cubeTarget = new THREE.WebGLCubeRenderTarget(128,{type:THREE.HalfFloatType,generateMipmaps:true,minFilter:THREE.LinearMipmapLinearFilter});
      const probe = new THREE.CubeCamera(.1,80,cubeTarget);probe.position.set(0,2,0);probe.update(renderer,scene);
      if (disposed) { cubeTarget.dispose(); return; }
      loaded.forEach(model=>model.traverse(o=>{if(o instanceof THREE.Mesh){const ms=Array.isArray(o.material)?o.material:[o.material];ms.forEach(m=>{if(m.metalness>.05){m.envMap=cubeTarget.texture;m.envMapIntensity=.6;m.needsUpdate=true;}});}}));
      reflectionTarget=cubeTarget;
      stoneReflection=createStoneReflection(scene,scene,coarsePointer);
      stoneReflection.mirror.visible=true;
      // Compile the final lighting configuration after the first usable frame.
      await door.prepareWater(renderer,scene,camera);
      if (!disposed) setRoomLighting(previous);
    };
    requestAnimationFrame(() => { setTimeout(() => { void finishEnhancements().catch(() => {}); }, 0); });
  });
  let reflectionTarget:THREE.WebGLCubeRenderTarget|undefined;
  const setPerformanceMode=(value:boolean)=>{
    performanceMode=value;
    bloom.enabled=!value;
    // Keep the floor reflection available in the reduced-effects mode; the
    // planar target is already bounded and updated without frame skipping.
    if(stoneReflection)stoneReflection.mirror.visible=true;
  };
  return {ready,door,update,loadWC,setPerformanceMode,render:()=>composer.render(),resize:(w:number,h:number)=>composer.setSize(w,h),dispose:()=>{disposed=true;if(wcRetryTimer)clearTimeout(wcRetryTimer);removeWCFallback();fallbackDoorMaterial.dispose();fallbackFrameMaterial.dispose();fallbackSignMaterial.dispose();fallbackWallTexture.dispose();stoneReflection?.dispose();door.dispose();oneiricCaps.forEach(cap=>scene.remove(cap));capGeometry.dispose();capMaterial.dispose();shaft.geometry.dispose();shaftMaterial.dispose();galleryEntryCeilings.forEach(entry=>{scene.remove(entry);entry.geometry.dispose();entry.material.dispose();});skyTexture.dispose();skyCap.geometry.dispose();skyCap.material.dispose();scene.remove(skyCap);composer.dispose();bloom.dispose();environment.dispose();reflectionTarget?.dispose();hero.shadow.dispose();wcSpot.shadow.dispose();}};
}
