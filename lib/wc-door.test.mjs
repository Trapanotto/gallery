import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createWCDoor,doorBlocksPoint} from './wc-door.ts';
test('closed leaf blocks passage, open leaf clears doorway',()=>{assert.ok(doorBlocksPoint(22.98,2,0));assert.equal(doorBlocksPoint(22.98,2,Math.PI*.53),false);});
test('door opens, can be targeted and refuses to close onto visitor',()=>{
 const model=new THREE.Group(),pivot=new THREE.Group();pivot.name='WC_door_pivot';const mesh=new THREE.Mesh(new THREE.BoxGeometry(1.46,2.68,.07),new THREE.MeshBasicMaterial());pivot.add(mesh);model.add(pivot);
 const door=createWCDoor();door.attach(model);door.toggle();for(let i=0;i<120;i++)door.update(1/60,new THREE.Vector3(20,1.9,2));assert.ok(door.isOpen);assert.ok(pivot.rotation.y>1.5);
 door.toggle();for(let i=0;i<120;i++)door.update(1/60,new THREE.Vector3(22.98,1.9,2));assert.ok(pivot.rotation.y>.25);
 for(let i=0;i<120;i++)door.update(1/60,new THREE.Vector3(20,1.9,2));assert.ok(pivot.rotation.y<.001);
});
