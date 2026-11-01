import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
export function addPictureBeams(scene:THREE.Scene) {
  const canvas=document.createElement('canvas');canvas.width=128;canvas.height=128;
  const ctx=canvas.getContext('2d')!;const gradient=ctx.createRadialGradient(64,64,8,64,64,64);
  gradient.addColorStop(0,'rgba(255,240,217,.14)');gradient.addColorStop(.6,'rgba(255,240,217,.035)');gradient.addColorStop(1,'rgba(255,240,217,0)');ctx.fillStyle=gradient;ctx.fillRect(0,0,128,128);
  const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;
  const glow=new THREE.MeshBasicMaterial({map:texture,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,toneMapped:false});
  const groups:THREE.Group[]=[];
  for(let room=0;room<20;room++){
    const group=new THREE.Group();group.userData.galleryRoom=room;
    const patches:THREE.BufferGeometry[]=[];
    const wing=room<10?-12:12,center=-20-(room%10)*20;
    for(const side of [-1,1])for(let j=0;j<5;j++){
      const z=center+7-j*3.6;
      // The pool lies on the wall, behind the painting and its frame.
      const patch=new THREE.PlaneGeometry(3.4,4.0);
      patch.rotateY(-side*Math.PI/2);patch.translate(wing+side*7.83,2.9,z);patches.push(patch);
    }
    group.add(new THREE.Mesh(mergeGeometries(patches)!,glow));
    patches.forEach(g=>g.dispose());scene.add(group);groups.push(group);
  }
  return ()=>{groups.forEach(group=>{group.traverse(o=>{if(o instanceof THREE.Mesh)o.geometry.dispose();});scene.remove(group);});glow.dispose();texture.dispose();};
}
