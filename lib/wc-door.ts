import {createWCFlush} from './wc-flush.ts';
import * as THREE from 'three';

export function doorBlocksPoint(x:number,z:number,angle:number) {
 const dx=x-22.98,dz=z-1.25;
 const along=THREE.MathUtils.clamp(dx*Math.sin(angle)+dz*Math.cos(angle),0,1.49);
 return Math.hypot(dx-along*Math.sin(angle),dz-along*Math.cos(angle))<.30;
}
export function createWCDoor(){
 let pivot:THREE.Object3D|undefined,lid:THREE.Object3D|undefined,water:THREE.Object3D|undefined;
 let sinkOn=false,time=0;const sinkWater:THREE.Object3D[]=[];
 let angle=0,target=0,lidAngle=0,lidTarget=0,action='door';
 let flushEffect:ReturnType<typeof createWCFlush>|undefined;
 const meshes:THREE.Object3D[]=[];const actions=new Map<THREE.Object3D,string>();
 return {
 attach(model:THREE.Object3D){
 // A lightweight fallback door may be attached before the detailed WC GLB.
 // Reset the hit targets so the detailed model replaces it cleanly.
 flushEffect?.dispose();
 pivot=undefined;lid=undefined;water=undefined;flushEffect=undefined;
 sinkWater.length=0;meshes.length=0;actions.clear();
 angle=0;target=0;lidAngle=0;lidTarget=0;action='door';sinkOn=false;time=0;
 model.traverse(o=>{const n=o.name.replaceAll('_',' ');if(n.startsWith('Sink water')||n.startsWith('Sink ripple')){o.visible=false;sinkWater.push(o);}if(n==='WC door pivot')pivot=o;if(n==='WC lid pivot')lid=o;if(n==='WC water')water=o;});
 if(water)flushEffect=createWCFlush(water);
 if(!pivot)throw new Error('WC door pivot missing');
 const add=(o:THREE.Object3D,a:string)=>o.traverse(c=>{if(c instanceof THREE.Mesh){meshes.push(c);actions.set(c,a);}});
 add(pivot,'door');if(lid)add(lid,'lid');
 model.traverse(o=>{const n=o.name.replaceAll('_',' ');if(n.startsWith('Sink tap')||n==='Sink carved monolithic basin')add(o,'sink');if(n==='Flush button'||n==='Cistern fitted lid')add(o,'flush');});
 },
 hit(ray:THREE.Raycaster,blockers:THREE.Object3D[]=[]){
 const h=ray.intersectObjects(meshes,false)[0];if(!h||h.distance>3.5)return false;
 const obstruction=ray.intersectObjects(blockers,false)[0];if(obstruction&&obstruction.distance<h.distance-.02)return false;
 action=actions.get(h.object)||'door';return true;
 },
 toggle(){
 if(action==='door'){if(pivot)target=target===0?Math.PI*.53:0;}
 else if(action==='sink'){sinkOn=!sinkOn;sinkWater.forEach(o=>o.visible=sinkOn);}
 else if(action==='lid')lidTarget=lidTarget===0?-Math.PI*(98/180):0;
 else if(action==='flush'){if(flushEffect&&!flushEffect.start())return;
 const audio=new AudioContext();const buffer=audio.createBuffer(1,audio.sampleRate*2.8,audio.sampleRate);const data=buffer.getChannelData(0);for(let i=0;i<data.length;i++)data[i]=(Math.random()*2-1)*.22;
 const source=audio.createBufferSource();source.buffer=buffer;const filter=audio.createBiquadFilter();filter.type='lowpass';filter.frequency.setValueAtTime(1700,audio.currentTime);filter.frequency.exponentialRampToValueAtTime(180,audio.currentTime+2.7);const gain=audio.createGain();gain.gain.setValueAtTime(.35,audio.currentTime);gain.gain.exponentialRampToValueAtTime(.001,audio.currentTime+2.8);source.connect(filter).connect(gain).connect(audio.destination);source.start();source.onended=()=>{void audio.close();};
}

 },
 async prepareWater(renderer:THREE.WebGLRenderer,scene:THREE.Scene,camera:THREE.Camera){
   const states=sinkWater.map(o=>o.visible);
   sinkWater.forEach(o=>o.visible=true);
   // Compilation alone does not upload geometry or exercise the first draw.
   // Draw the actual water up close into a tiny offscreen target during loading.
   const target=new THREE.WebGLRenderTarget(64,64);
   const oldTarget=renderer.getRenderTarget();
   const viewport=renderer.getViewport(new THREE.Vector4());
   const scissor=renderer.getScissor(new THREE.Vector4());
   const scissorTest=renderer.getScissorTest();
   const warmCamera=new THREE.PerspectiveCamera(55,1,.01,4);
   scene.updateMatrixWorld(true);
   const bounds=new THREE.Box3();sinkWater.forEach(o=>bounds.expandByObject(o));
   const center=bounds.isEmpty()?new THREE.Vector3(26.2,1.2,26.43):bounds.getCenter(new THREE.Vector3());
   warmCamera.position.copy(center).add(new THREE.Vector3(0,.2,-1));warmCamera.lookAt(center);warmCamera.updateMatrixWorld(true);
   try{await renderer.compileAsync(scene,warmCamera);renderer.setRenderTarget(target);renderer.setScissorTest(false);renderer.clear();renderer.render(scene,warmCamera);}
   finally{renderer.setRenderTarget(oldTarget);renderer.setViewport(viewport);renderer.setScissor(scissor);renderer.setScissorTest(scissorTest);target.dispose();sinkWater.forEach((o,i)=>o.visible=states[i]);}
 },
 dispose(){flushEffect?.dispose();},
 get title(){return action==='sink'?'Spülbecken':'WC';},
 get label(){return action==='sink'?(sinkOn?'Wasser abstellen':'Wasser einschalten'):action==='lid'?(lidTarget===0?'Deckel öffnen':'Deckel schliessen'):action==='flush'?'WC spülen':target===0?'Tür öffnen':'Tür schliessen';},
 get isOpen(){return target!==0;},
 blocked(x:number,z:number){return doorBlocksPoint(x,z,angle);},
 update(dt:number,position:THREE.Vector3){
 time+=dt;if(sinkOn)sinkWater.forEach((o,i)=>{const s=1+.12*Math.sin(time*18+i*2);o.scale.set(s,1,s);});
 if(pivot){const next=THREE.MathUtils.damp(angle,target,7,dt);if(!doorBlocksPoint(position.x,position.z,next)){angle=next;pivot.rotation.y=angle;pivot.updateMatrixWorld(true);}}
 if(lid){lidAngle=THREE.MathUtils.damp(lidAngle,lidTarget,6,dt);lid.rotation.x=lidAngle;}
 flushEffect?.update(dt);


 }
 };
}
