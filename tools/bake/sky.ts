import * as THREE from 'three';

// Ray-marches real cumulus and cirrus once, for the three sun positions of the
// museum. Output: upper hemisphere, u = azimuth, v = sqrt(elevation / 90°).
// Colour map R/G/B = sunlight reaching the eye in the morning / golden /
// evening mood, cover map R = opacity, G = sky light, B = distance fade.

const W = 4096, H = 1024, TW = 512, TH = 128;
export const SUN = { morning: [0.66, 0.46, 0.58], golden: [-0.80, 0.27, 0.46], evening: [-0.35, 0.34, -0.80] } as const;

const fragment = /* glsl */ `
precision highp float;
uniform vec4 uTile; uniform vec3 uSun[3]; uniform int uPass;
varying vec2 vUv;
const float PI = 3.14159265;
uint h3(uvec3 p){ p = p*1664525u+1013904223u; p.x+=p.y*p.z; p.y+=p.z*p.x; p.z+=p.x*p.y; p^=p>>16u; p.x+=p.y*p.z; p.y+=p.z*p.x; p.z+=p.x*p.y; return p.x^p.z; }
float hash(ivec3 p){ return float(h3(uvec3(p+ivec3(40000))))/4294967295.; }
float vn(vec3 p){ ivec3 i=ivec3(floor(p)); vec3 f=fract(p); f=f*f*f*(f*(f*6.-15.)+10.);
  return mix(mix(mix(hash(i),hash(i+ivec3(1,0,0)),f.x),mix(hash(i+ivec3(0,1,0)),hash(i+ivec3(1,1,0)),f.x),f.y),mix(mix(hash(i+ivec3(0,0,1)),hash(i+ivec3(1,0,1)),f.x),mix(hash(i+ivec3(0,1,1)),hash(i+ivec3(1,1,1)),f.x),f.y),f.z); }
float worley(vec3 p){ ivec3 i=ivec3(floor(p)); vec3 f=fract(p); float d=1.; for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++)for(int z=-1;z<=1;z++){ ivec3 o=ivec3(x,y,z); ivec3 c=i+o; vec3 r=vec3(o)+vec3(hash(c),hash(c+ivec3(91,7,3)),hash(c+ivec3(5,57,29)))-f; d=min(d,dot(r,r)); } return 1.-sqrt(d); }
float fbm(vec3 p,int o){ float s=0.,a=.5; for(int i=0;i<o;i++){ s+=a*vn(p); p=p*2.03+vec3(17.1,3.7,9.2); a*=.5; } return s; }
const float B0=1500., B1=2500.;
float density(vec3 p, bool fine){
  float h=(p.y-B0)/(B1-B0); if(h<0.||h>1.) return 0.;
  // Lean and swirl with height, otherwise every cloud is an upright column
  vec2 q=p.xz+(vec2(fbm(p*.0019+11.,3),fbm(p*.0019+47.,3))-.44)*900.*(.35+h)+vec2(420.,160.)*h;
  float field=fbm(vec3(q*.00066,3.3).xzy,5);
  float cover=smoothstep(.50,.70,field);
  float top=mix(.18,1.,smoothstep(.1,1.,cover));
  float shape=smoothstep(0.,.07,h)*(1.-smoothstep(top*.45,top,h));
  float d=cover*shape; if(d<=.01) return 0.;
  float w=worley(p*.0028)*.50+worley(p*.0066+7.)*.32+(fine?worley(p*.0150+3.)*.18:.09);
  d=d-(1.-w)*.80*(1.-d*.30);
  if(fine) d-=(1.-fbm(p*.034,3)*1.6)*.12;
  return clamp(d*2.6,0.,1.);
}
float hg(float c,float g){ return (1.-g*g)/(4.*PI*pow(1.+g*g-2.*g*c,1.5)); }
void main(){
  vec2 uv=uTile.xy+vUv*uTile.zw;
  float az=uv.x*2.*PI-PI, el=uv.y*uv.y*PI*.5;
  vec3 d=vec3(cos(el)*sin(az),sin(el),cos(el)*cos(az));
  const float R=60000.; // curved shell so the layer meets the horizon
  float b0=-R*d.y+sqrt(R*R*d.y*d.y+2.*R*B0+B0*B0), b1=-R*d.y+sqrt(R*R*d.y*d.y+2.*R*B1+B1*B1);
  float T=1.; vec3 L=vec3(0.); float amb=0., wsum=0., dist=0.;
  if(b0<26000.){
    b1=min(b1,b0+9000.);
    float n=150., st=(b1-b0)/n, t=b0+st*hash(ivec3(gl_FragCoord.xy+uTile.xy*9999.,1));
    for(float i=0.;i<n&&T>.01;i++,t+=st){
      vec3 p=d*t; p.y=length(p+vec3(0.,R,0.))-R;
      float dn=density(p,true); if(dn<=0.) continue;
      float ext=dn*.030, a=1.-exp(-ext*st), h=(p.y-B0)/(B1-B0);
      for(int k=0;k<3;k++){
        vec3 s=normalize(uSun[k]); float od=0., ls=38.; vec3 q=p;
        for(int j=0;j<7;j++){ q+=s*ls; od+=density(q,j<3)*ls; ls*=1.45; }
        od*=.030; float c=dot(d,s);
        float ph=mix(hg(c,.62),hg(c,-.18),.45)*4.*PI;
        // two octaves approximate multiple scattering
        L[k]+=T*a*(exp(-od)*ph*.62+exp(-od*.24)*.46)*(1.-.45*exp(-dn*9.));
      }
      amb+=T*a*mix(.62,1.,smoothstep(0.,.75,h)); dist+=T*a*t; wsum+=T*a;
      T*=1.-a;
    }
  }
  float alpha=1.-T; if(wsum>0.) dist/=wsum;
  // cirrus far above
  float tc=-R*d.y+sqrt(R*R*d.y*d.y+2.*R*7600.+7600.*7600.);
  vec2 c=d.xz*tc*.00009; c=mat2(.82,.57,-.57,.82)*c; c+=vec2(fbm(vec3(c*1.2,8.),4),fbm(vec3(c*1.2,2.),4))*.9;
  float ci=smoothstep(.46,.92,fbm(vec3(c.x*.8,c.y*4.2,1.),6)*1.05)*.48*smoothstep(.42,.62,fbm(vec3(c*.45,5.),3)*1.15);
  for(int k=0;k<3;k++) L[k]+=T*ci*(.62+.5*hg(dot(d,normalize(uSun[k])),.6)*4.*PI*.35);
  amb+=T*ci; if(alpha<.02&&ci>0.) dist=26000.; alpha=1.-T*(1.-ci);
  if(alpha>.004){ L/=alpha; amb/=alpha; } else { L=vec3(.9); amb=.9; dist=26000.; }
  if(uPass==0) gl_FragColor=vec4(sqrt(clamp(L/2.4,0.,1.)),1.);
  else gl_FragColor=vec4(alpha,amb,exp(-dist/15000.),1.);
}`;

export async function bakeSky(): Promise<Array<[string, string]>> {
  const renderer = new THREE.WebGLRenderer({ preserveDrawingBuffer: true });
  renderer.setSize(TW, TH, false);
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTile: { value: new THREE.Vector4() }, uPass: { value: 0 }, uSun: { value: Object.values(SUN).map((s) => new THREE.Vector3(...s)) } },
    vertexShader: 'varying vec2 vUv; void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}', fragmentShader: fragment,
  });
  const scene = new THREE.Scene(); scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat));
  const cam = new THREE.Camera(); const out: Array<[string, string]> = [];
  for (const [i, name] of ['clouds_light', 'clouds_cover'].entries()) {
    mat.uniforms.uPass.value = i;
    const c = document.createElement('canvas'); c.width = W; c.height = H; const ctx = c.getContext('2d')!;
    for (let y = 0; y < H; y += TH) for (let x = 0; x < W; x += TW) {
      mat.uniforms.uTile.value.set(x / W, y / H, TW / W, TH / H);
      renderer.render(scene, cam);
      ctx.drawImage(renderer.domElement, x, H - TH - y); // row 0 = zenith
      await new Promise((r) => setTimeout(r)); // keep the GPU watchdog calm
    }
    out.push([name, c.toDataURL('image/png').split(',')[1]]);
  }
  return out;
}
