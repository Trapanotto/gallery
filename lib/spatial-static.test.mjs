import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {mergeSpatialStatic} from './spatial-static.ts';

test('separate spatial batches can be culled while nearby parts remain batched',()=>{
 const root=new THREE.Group();
 const material=new THREE.MeshStandardMaterial();
 for(const z of [-20,-21,20]){const mesh=new THREE.Mesh(new THREE.BoxGeometry(),material);mesh.position.z=z;root.add(mesh);}
 mergeSpatialStatic(root);root.updateMatrixWorld(true);
 assert.equal(root.children.length,2);
 const camera=new THREE.PerspectiveCamera(60,1,.1,100);camera.updateMatrixWorld(true);
 const frustum=new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
 assert.equal(root.children.filter(mesh=>frustum.intersectsObject(mesh)).length,1);
 assert.equal(root.children.reduce((sum,mesh)=>sum+mesh.geometry.index.count,0),108);
});

test('quantized attributes survive transform baking without scattering',()=>{
 const root=new THREE.Group();
 const holder=new THREE.Group();holder.scale.set(10,10,10);holder.position.set(-12,0,-20);root.add(holder);
 const geometry=new THREE.BufferGeometry();
 geometry.setAttribute('position',new THREE.BufferAttribute(new Int16Array([-26215,-328,-32767,26215,328,32767,0,0,0]),3,true));
 geometry.setAttribute('uv',new THREE.BufferAttribute(new Uint16Array([0,0,65535,65535,32768,32768]),2,true));
 geometry.setIndex([0,1,2]);holder.add(new THREE.Mesh(geometry,new THREE.MeshStandardMaterial()));
 const before=new THREE.Box3().setFromObject(root);
 mergeSpatialStatic(root);
 const after=new THREE.Box3().setFromObject(root);
 assert.ok(before.min.distanceTo(after.min)<1e-3);
 assert.ok(before.max.distanceTo(after.max)<1e-3);
 assert.ok(after.getSize(new THREE.Vector3()).length()>10,'geometry collapsed');
});

test('batching preserves nested geometry in a transformed root',()=>{
 const root=new THREE.Group();root.position.set(12,0,-20);root.rotation.y=.4;
 const nested=new THREE.Group();nested.position.set(2,3,4);root.add(nested);
 nested.add(new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshStandardMaterial()));
 const before=new THREE.Box3().setFromObject(root);
 mergeSpatialStatic(root);
 const after=new THREE.Box3().setFromObject(root);
 assert.ok(before.min.distanceTo(after.min)<1e-5);
 assert.ok(before.max.distanceTo(after.max)<1e-5);
});
