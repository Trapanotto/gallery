import * as THREE from 'three';

export function flushPhase(t:number){
 const smooth=(a:number,b:number,x:number)=>THREE.MathUtils.smoothstep(x,a,b);
 return {flow:smooth(0,.35,t)*(1-smooth(2.3,3.3,t)),
 level:.012*smooth(0,.6,t)-.020*smooth(.8,2.7,t)+.008*smooth(3,5.5,t),
 swirl:smooth(.2,1,t)*(1-smooth(3.4,5.5,t))};
}
// Concentric rings let the water form a smooth central depression.
function waterSurface(){
 const positions:number[]=[],indices:number[]=[];
 for(let ring=0;ring<=20;ring++)for(let segment=0;segment<=96;segment++){
  const r=.13*ring/20,a=segment/96*Math.PI*2;positions.push(Math.cos(a)*r,Math.sin(a)*r,0);
 }
 for(let ring=0;ring<20;ring++)for(let segment=0;segment<96;segment++){
  const a=ring*97+segment,b=a+97;indices.push(a,b,a+1,b,b+1,a+1);
 }
 const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));geometry.setIndex(indices);geometry.computeVertexNormals();return geometry;
}
export function createWCFlush(water:THREE.Object3D){
 const group=new THREE.Group();group.name='Animated flush water';group.position.copy(water.position);water.parent!.add(group);water.visible=false;
 const mat=new THREE.ShaderMaterial({side:THREE.DoubleSide,transparent:true,depthWrite:false,
 uniforms:{time:{value:0},strength:{value:0}},
 vertexShader:`varying vec2 p;uniform float time;uniform float strength;void main(){p=position.xy;vec3 q=position;float r=length(p);q.z+=strength*(.0015*sin(r*170.-time*15.)-.008*exp(-r*r*1200.));gl_Position=projectionMatrix*modelViewMatrix*vec4(q,1.);}`,
 fragmentShader:`varying vec2 p;uniform float time;uniform float strength;void main(){float r=length(p);float a=atan(p.y,p.x);float swirl=pow(max(0.,sin(a*3.+r*110.-time*8.)),15.)*strength;float wave=.5+.5*sin(r*200.-time*5.);vec3 c=mix(vec3(.15,.25,.27),vec3(.64,.79,.79),.15+swirl*.55+wave*.10);gl_FragColor=vec4(c,.88);}`});
 const surface=new THREE.Mesh(waterSurface(),mat);surface.rotation.x=-Math.PI/2;surface.position.y=.035;group.add(surface);
 const streamMat=new THREE.ShaderMaterial({transparent:true,depthWrite:false,side:THREE.DoubleSide,
 uniforms:{time:{value:0},flow:{value:0}},
 vertexShader:`varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
 fragmentShader:`varying vec2 vUv;uniform float time;uniform float flow;void main(){float pulse=.5+.5*sin(vUv.x*75.-time*22.);float edge=pow(max(0.,sin(vUv.y*3.14159)),.5);float ends=smoothstep(0.,.06,vUv.x)*(1.-smoothstep(.88,1.,vUv.x));gl_FragColor=vec4(mix(vec3(.36,.52,.54),vec3(.85,.94,.94),pulse*.6),flow*edge*ends*(.18+.32*pulse));}`});
 const streams:THREE.Mesh[]=[];
 for(let i=0;i<14;i++){
  const a=i/14*Math.PI*2,points:THREE.Vector3[]=[];
  for(let j=0;j<=12;j++){const u=j/12,angle=a+u*.65;const rx=THREE.MathUtils.lerp(.263,.095,u),rz=THREE.MathUtils.lerp(.345,.11,u);points.push(new THREE.Vector3(Math.cos(angle)*rx,.035+.146*(1-u),Math.sin(angle)*rz+.065*(1-u)));}
  const mesh=new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points),32,.006,6,false),streamMat);group.add(mesh);streams.push(mesh);
 }
 streams.forEach(o=>o.visible=false);
 let elapsed=6;
 return {start(){if(elapsed<5.5)return false;elapsed=0;return true;},update(dt:number){elapsed=Math.min(6,elapsed+dt);const p=flushPhase(elapsed);mat.uniforms.time.value+=dt;mat.uniforms.strength.value=p.swirl;surface.position.y=.035+p.level;surface.scale.set(1+p.level*2,1+p.level*2,1);streamMat.uniforms.flow.value=p.flow;streamMat.uniforms.time.value+=dt;streams.forEach(o=>o.visible=p.flow>.001);},dispose(){group.traverse(o=>{if(o instanceof THREE.Mesh)o.geometry.dispose();});mat.dispose();streamMat.dispose();group.removeFromParent();}};
}
