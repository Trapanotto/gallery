import * as THREE from 'three';

export function swissSculpture(category: number) {
  const group = new THREE.Group();
  const material = (color: string, metalness = .25) => new THREE.MeshStandardMaterial({color, metalness, roughness:.38});
  const gold=material('#bd9050',.7), ice=material('#a9dce4'), stone=material('#88918e'), red=material('#903f38'), white=material('#e5dfce'), blue=material('#376b85'), green=material('#54785b');
  const mesh=(g:THREE.BufferGeometry,m=gold,x=0,y=0,z=0)=>{const o=new THREE.Mesh(g,m);o.position.set(x,y,z);o.castShadow=true;o.receiveShadow=true;group.add(o);return o;};
  const box=(x:number,y:number,z:number,w:number,h:number,d:number,m=gold)=>mesh(new THREE.BoxGeometry(w,h,d),m,x,y,z);
  const ball=(x:number,y:number,z:number,r:number,m=gold)=>mesh(new THREE.SphereGeometry(r,24,16),m,x,y,z);
  const rod=(a:number[],b:number[],r=.035,m=gold)=>{const p=new THREE.Vector3(...a),q=new THREE.Vector3(...b),v=q.clone().sub(p);const o=mesh(new THREE.CylinderGeometry(r,r,v.length(),12),m);o.position.copy(p.add(q).multiplyScalar(.5));o.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),v.normalize());return o;};
  const ring=(x:number,y:number,z:number,r:number,m=gold)=>mesh(new THREE.TorusGeometry(r,.035,12,48),m,x,y,z);
  const mountain=(x:number,y:number,z:number,r=.4,h=.9)=>{mesh(new THREE.ConeGeometry(r,h,5),stone,x,y,z);mesh(new THREE.ConeGeometry(r*.48,h*.45,5),white,x,y+h*.28,z);};
  const clock=(x:number,y:number,z:number,r=.45)=>{const face=mesh(new THREE.CylinderGeometry(r,r,.08,40),white,x,y,z);face.rotation.x=Math.PI/2;ring(x,y,z+.05,r);rod([x,y,z+.07],[x,y+r*.65,z+.07],.025);rod([x,y,z+.07],[x+r*.5,y-r*.2,z+.07],.025);};
  const bird=(x:number,y:number,z:number)=>{ball(x,y,z,.12,white);const a=mesh(new THREE.ConeGeometry(.18,.45,3),white,x-.2,y+.05,z);a.rotation.z=-1.1;const b=mesh(new THREE.ConeGeometry(.18,.45,3),white,x+.2,y+.05,z);b.rotation.z=1.1;};
  const flower=(x:number,y:number,z:number)=>{rod([x,-.6,z],[x,y,z],.035,green);ball(x,y,z,.12,gold);for(let i=0;i<7;i++){const a=i*Math.PI*2/7;const p=ball(x+Math.cos(a)*.2,y+Math.sin(a)*.2,z,.13,gold);p.scale.z=.3;}};
  switch(category){
    case 0: mountain(-.3,-.3,0);for(let i=0;i<4;i++){const o=mesh(new THREE.OctahedronGeometry(.22),ice,.2+Math.sin(i*2)*.24,-.15+i*.12,Math.cos(i*2)*.2);o.scale.y=2.5;}break;
    case 1: for(let i=0;i<7;i++){const o=box(0,-.5+i*.07,0,.9,.045,.65,white);o.rotation.y=i*.08;}box(0,.08,0,.55,.12,.4,red);rod([0,.15,0],[0,.55,0],.09);ball(0,.6,0,.19,red);break;
    case 2: {
      const basalt=material('#28343c',.25),bronze=material('#b99759',.65);
      // A continuous viaduct silhouette with three open arches.
      const silhouette=new THREE.Shape();
      silhouette.moveTo(-.68,0);silhouette.lineTo(-.68,.62);silhouette.lineTo(.68,.62);silhouette.lineTo(.68,0);
      for(let i=2;i>=0;i--){
        const center=-.44+i*.44,r=.165;
        silhouette.lineTo(center+r,0);silhouette.lineTo(center+r,.29);
        silhouette.absarc(center,.29,r,0,Math.PI,false);
        silhouette.lineTo(center-r,0);
      }
      silhouette.closePath();
      const bridge=new THREE.ExtrudeGeometry(silhouette,{depth:.24,bevelEnabled:true,bevelThickness:.012,bevelSize:.012,bevelSegments:3,steps:1,curveSegments:24});
      mesh(bridge,basalt,0,-.48,-.12);
      for(const z of [-.08,.08])rod([-.68,.18,z],[.68,.18,z],.012,bronze);
      mesh(new THREE.CylinderGeometry(.73,.76,.055,64),basalt,0,-.51,0);
      break;
    }
    case 3: mesh(new THREE.CylinderGeometry(.18,.4,.6,32),gold,0,0,0);ball(0,-.38,0,.1);for(let i=0;i<3;i++){const o=ring(0,0,0,.65+i*.08);o.rotation.set(i*.7,.4+i*.6,0);}ball(.65,.3,0,.12,blue);break;
    case 4: for(let i=0;i<3;i++)box((i-1)*.3,-.35,0,.22,.4+i*.17,.3,stone);for(let i=0;i<3;i++){const o=ring(0,.05+i*.2,0,.65,blue);o.rotation.x=Math.PI/2;}break;
    case 5: mesh(new THREE.SphereGeometry(.5,32,16,0,Math.PI*2,Math.PI/2,Math.PI/2),red,0,0,0);ring(0,0,0,.5).rotation.x=Math.PI/2;for(const x of [-.25,.25]){rod([x,-.05,0],[x*1.8,.7,0],.025);box(x*1.8,.65,0,.16,.16,.16,white);}break;
    case 6: flower(0,.4,0);for(let i=0;i<2;i++){const o=ring(i?-.35:.35,-.15,.05,.22);for(let j=0;j<10;j++){const a=j*Math.PI/5;box(o.position.x+Math.cos(a)*.24,-.15+Math.sin(a)*.24,.05,.07,.07,.07);}}break;
    case 7: box(0,-.1,0,.8,.7,.6,stone);const roof=mesh(new THREE.ConeGeometry(.7,.45,4),stone,0,.48,0);roof.rotation.y=Math.PI/4;box(0,-.2,.31,.2,.4,.03,gold);break;
    case 8: {
      mountain(-.34,-.2,0,.34,1);
      // Separate vertical columns outside the mountain's footprint.
      for(let i=0;i<8;i++){
        const column=i%2,row=Math.floor(i/2);
        ball(.22+column*.28,-.48+row*.28+column*.10,0,.115,red);
      }
      break;
    }
    case 9: box(0,0,-.32,1.2,.85,.06,white);mountain(0,-.1,.12,.35,.65);ball(.4,.25,0,.12,gold);ring(-.4,.18,0,.22,blue);break;
    case 10: box(0,-.45,0,.75,.25,.5,stone);for(let i=0;i<5;i++)ball((i-2)*.17,.35,0,.22,white);for(let i=0;i<5;i++)rod([(i-2)*.18,.14,0],[(i-2)*.18,-.34,0],.025,blue);break;
    case 11: flower(-.28,.35,0);flower(.28,.55,0);box(0,-.5,0,.65,.3,.4,stone);ring(0,-.3,.23,.2);break;
    case 12: for(const x of [-.6,.6])rod([x,-.5,0],[x,.3,0],.04,stone);rod([-.6,.3,0],[0,.75,0]);rod([0,.75,0],[.6,.3,0]);for(let i=0;i<3;i++){const o=ring(0,-.25+i*.18,0,.45,blue);o.rotation.x=Math.PI/2;}break;
    case 13: for(let i=0;i<7;i++)box(-.5+i*.15,-.5+i*.15,0,.3,.1,.5,white);ball(.4,.67,0,.22,blue);break;
    case 14: for(let i=0;i<5;i++){const a=i*Math.PI*2/5,x=Math.cos(a)*.5,z=Math.sin(a)*.5;rod([x,-.6,z],[x,0,z],.03);bird(x,.12,z);}break;
    case 15: clock(0,.1,0);group.children.forEach(o=>o.scale.x*=.75);rod([0,-.4,0],[.25,-.65,0],.07,gold);ball(.27,-.67,0,.09,gold);break;
    case 16: box(0,-.3,0,.7,.12,.55,white);for(const x of [-.25,.25])rod([x,-.35,0],[x,-.65,0]);ball(0,.18,0,.27,blue);const orbit=ring(0,.18,0,.55);orbit.rotation.x=.9;ball(.55,.18,0,.08);break;
    case 17: for(let i=0;i<5;i++){const o=ring(0,(i-2)*.16,0,.45-Math.abs(i-2)*.08,white);o.rotation.y=Math.PI/2;}rod([0,-.65,-.52],[0,.65,-.52],.018,stone);break;
    case 18: mesh(new THREE.ConeGeometry(.7,.25,32),gold,0,-.55,0);clock(-.25,-.25,0,.22);box(.25,-.25,0,.32,.32,.25,stone).rotation.z=.4;rod([.1,-.3,.2],[.4,.5,.2],.03);ring(.4,.52,.2,.12);break;
    case 19: mesh(new THREE.ConeGeometry(.7,.45,12),red,0,.6,0);for(let i=0;i<5;i++){const a=i*Math.PI*2/5,x=Math.cos(a)*.45,z=Math.sin(a)*.45;rod([x,-.5,z],[x,.4,z],.025);bird(x,-.15,z);}break;
  }
  // Rest every composition on its existing pedestal, within a consistent envelope.
  const bounds=new THREE.Box3().setFromObject(group);const size=bounds.getSize(new THREE.Vector3());const scale=Math.min(1,1.45/Math.max(size.x,size.z),1.8/size.y);group.scale.setScalar(scale);
  group.position.y=-bounds.min.y*scale;
  const root=new THREE.Group();root.add(group);return root;
}
