import * as THREE from 'three';
export function createFallingTissue(source:THREE.Mesh,scene:THREE.Object3D,layer=0){
 const geometry=new THREE.PlaneGeometry(.17,.24,6,10);
 const material=(Array.isArray(source.material)?source.material[0]:source.material).clone();material.side=THREE.DoubleSide;
 const mesh=new THREE.Mesh(geometry,material);source.updateWorldMatrix(true,false);
 new THREE.Box3().setFromObject(source).getCenter(mesh.position);mesh.position.y-=.10;
 source.getWorldQuaternion(mesh.quaternion);mesh.updateMatrix();
 geometry.applyMatrix4(mesh.matrix);mesh.position.set(0,0,0);mesh.quaternion.identity();scene.add(mesh);
 const attr=geometry.attributes.position as THREE.BufferAttribute;
 const points=Array.from({length:attr.count},(_,i)=>new THREE.Vector3().fromBufferAttribute(attr,i));
 const previous=points.map(p=>p.clone()),links:[number,number,number][]=[];
 const link=(a:number,b:number)=>links.push([a,b,points[a].distanceTo(points[b])]);
 for(let y=0;y<=10;y++)for(let x=0;x<=6;x++){const i=y*7+x;if(x<6)link(i,i+1);if(y<10)link(i,i+7);if(x<6&&y<10){link(i,i+8);link(i+1,i+7);}}
 let age=0;
 const floor=(p:THREE.Vector3)=>(Math.hypot(p.x-32,p.z-2)<1.62?.545:.006)+layer*.0008;
 return {mesh,update(dt:number){
  age+=dt;if(age>7)return;
  const steps=Math.max(1,Math.ceil(dt/(1/90))),h=dt/steps;
  for(let s=0;s<steps;s++){
   points.forEach((p,i)=>{const old=p.clone();const velocity=p.clone().sub(previous[i]).multiplyScalar(Math.exp(-3*h));p.add(velocity);p.y-=9.81*h*h;p.x+=(Math.sin(age*3+i*.18)*.22+.18)*h*h;previous[i].copy(old);});
   for(let iteration=0;iteration<5;iteration++){
    for(const [a,b,length] of links){const delta=points[b].clone().sub(points[a]);const distance=delta.length();if(distance>1e-7){delta.multiplyScalar((distance-length)/distance*.5);points[a].add(delta);points[b].sub(delta);}}
    points.forEach((p,i)=>{const ground=floor(p);if(p.y<ground){p.y=ground;previous[i].y=ground;previous[i].x=THREE.MathUtils.lerp(previous[i].x,p.x,.65);previous[i].z=THREE.MathUtils.lerp(previous[i].z,p.z,.65);}});
   }
  }
  points.forEach((p,i)=>attr.setXYZ(i,p.x,p.y,p.z));attr.needsUpdate=true;geometry.computeVertexNormals();geometry.computeBoundingSphere();
 },dispose(){mesh.removeFromParent();geometry.dispose();material.dispose();}};
}
