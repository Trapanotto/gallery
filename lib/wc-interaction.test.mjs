import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createWCDoor} from './wc-door.ts';
import {wcFloorHeight} from './museum-layout.ts';
test('pedestal rises under visitor and drops to room floor outside',()=>{assert.equal(wcFloorHeight(48,3),.54);assert.equal(wcFloorHeight(25,2),0);});
test('lid tilts backwards and paper is not interactive',()=>{
 const scene=new THREE.Scene(),model=new THREE.Group();scene.add(model);
 const door=new THREE.Group();door.name='WC door pivot';model.add(door);
 const lid=new THREE.Group();lid.name='WC lid pivot';const lm=new THREE.Mesh(new THREE.BoxGeometry(1,.1,1),new THREE.MeshBasicMaterial());lid.add(lm);model.add(lid);
 const paper=new THREE.Mesh(new THREE.PlaneGeometry(.2,.3),new THREE.MeshBasicMaterial({side:THREE.DoubleSide}));paper.name='Hanging paper sheet';paper.position.set(4,2,0);model.add(paper);
 const api=createWCDoor();api.attach(model);scene.updateMatrixWorld(true);
 assert.ok(api.hit(new THREE.Raycaster(new THREE.Vector3(0,2,0),new THREE.Vector3(0,-1,0))));api.toggle();for(let i=0;i<120;i++)api.update(1/60,new THREE.Vector3(0,0,0));assert.ok(lid.rotation.x< -Math.PI/2);
 assert.equal(api.hit(new THREE.Raycaster(new THREE.Vector3(4,2,2),new THREE.Vector3(0,0,-1))),false);assert.equal(scene.children.length,1);
});
test('basin water switches on and off when targeted',()=>{
 const scene=new THREE.Group(),door=new THREE.Group();door.name='WC door pivot';scene.add(door);
 const tap=new THREE.Mesh(new THREE.BoxGeometry(.2,.3,.2),new THREE.MeshBasicMaterial());tap.name='Sink tap control';scene.add(tap);
 const water=new THREE.Mesh();water.name='Sink water stream';scene.add(water);scene.updateMatrixWorld(true);
 const api=createWCDoor();api.attach(scene);assert.equal(water.visible,false);
 const ray=new THREE.Raycaster(new THREE.Vector3(0,0,2),new THREE.Vector3(0,0,-1));
 assert.ok(api.hit(ray));assert.equal(api.title,'Spülbecken');assert.equal(api.label,'Wasser einschalten');api.toggle();assert.equal(water.visible,true);assert.equal(api.label,'Wasser abstellen');api.toggle();assert.equal(water.visible,false);
});
