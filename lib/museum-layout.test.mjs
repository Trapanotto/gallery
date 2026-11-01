import {test} from 'node:test';
import assert from 'node:assert/strict';
import {roomCenter,museumRoom,walkableFloor} from './museum-layout.ts';

test('all twenty gallery shortcuts land in the correct wing and room',()=>{
 for(let i=0;i<20;i++){const p=roomCenter(i);assert.equal(museumRoom(p.x,p.z),i);assert.ok(walkableFloor(p.x,p.z));assert.equal(Math.sign(p.x),i<10?-1:1);}
 const foyer=roomCenter(-1);assert.equal(museumRoom(foyer.x,foyer.z),-1);
});
test('both wings connect to the same walkable entrance, without a route through the gap',()=>{
 for(const wing of [-12,12]){
  for(let x=0;Math.abs(x)<=12;x+=Math.sign(wing))assert.ok(walkableFloor(x,5));
  for(let z=5;z>=-209;z--)assert.ok(walkableFloor(wing,z));
 }
 assert.equal(walkableFloor(0,-20),false);
 assert.equal(walkableFloor(23,0),false);
 assert.equal(walkableFloor(12,-218),false);
});
test('rear corridor connects both wings continuously without opening the central void',()=>{
 for(const x of [-12,12]) for(let z=-208;z>=-214;z-=.1) assert.ok(walkableFloor(x,z));
 for(let x=-12;x<=12;x+=.1) assert.ok(walkableFloor(x,-214));
 assert.equal(walkableFloor(0,-209),false);
 assert.equal(walkableFloor(20,-214),false);
 assert.equal(walkableFloor(0,-218),false);
});


test('WC room entrance and circular pedestal collision',()=>{for(let x=20;x<=24;x+=.1)assert.ok(walkableFloor(x,2));assert.ok(walkableFloor(27,2));assert.equal(walkableFloor(48,2),false);assert.ok(walkableFloor(27,4.2));assert.equal(walkableFloor(22,5),false);assert.ok(walkableFloor(36,2));assert.equal(walkableFloor(73,2),false);assert.equal(walkableFloor(28,27),false);});
