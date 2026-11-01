import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {inspectionPoint,pickArtwork} from './art-interaction.ts';

test('locked clicks inspect the crosshair regardless of stale mouse coordinates',()=>{
  assert.deepEqual(inspectionPoint(true,10,20,{left:30,top:94,width:1000,height:600}).toArray(),[0,0]);
});
test('free cursor picks use viewport bounds, excluding header offset',()=>{
  assert.deepEqual(inspectionPoint(false,530,394,{left:30,top:94,width:1000,height:600}).toArray(),[0,0]);
});
test('inspection selects the closest visible artwork and respects walls and distance',()=>{
  const ray=new THREE.Raycaster(new THREE.Vector3(),new THREE.Vector3(0,0,-1));
  const art=new THREE.Mesh(new THREE.PlaneGeometry(2,2),new THREE.MeshBasicMaterial());
  art.position.z=-5;art.userData.art={id:'6-0'};art.updateMatrixWorld();
  assert.equal(pickArtwork(ray,[art],[])?.id,'6-0');
  const wall=new THREE.Mesh(new THREE.BoxGeometry(3,3,0.2),new THREE.MeshBasicMaterial());
  wall.position.z=-3;wall.updateMatrixWorld();
  assert.equal(pickArtwork(ray,[art],[wall]),null);
  wall.position.z=-7;wall.updateMatrixWorld();
  assert.equal(pickArtwork(ray,[art],[wall])?.id,'6-0');
  art.position.z=-13;art.updateMatrixWorld();
  assert.equal(pickArtwork(ray,[art],[]),null);
});

test('artwork arrows follow exhibition order and wrap at both ends',async()=>{
  const {adjacentArtwork}=await import('./art-interaction.ts');
  const ordered=[{id:'6-0'},{id:'6-9'},{id:'0-0'},{id:'9-9'}];
  assert.equal(adjacentArtwork(ordered,'6-9',1).id,'0-0');
  assert.equal(adjacentArtwork(ordered,'6-0',-1).id,'9-9');
  assert.equal(adjacentArtwork(ordered,'9-9',1).id,'6-0');
  assert.equal(adjacentArtwork([], '6-0',1),null);
  assert.equal(adjacentArtwork(ordered,'missing',1),null);
});
