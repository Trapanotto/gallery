// All GLSL. TIER: 0 phones and weak laptops, 1 middle, 2 high end. MIRROR marks the reflection pass.
import { SUN, SUN_POWER } from './world.ts';

const v3 = (v: readonly number[]) => `vec3(${v.map(x => x.toFixed(5)).join(',')})`;

const HEAD = (defs: string) => `#version 300 es
${defs}
precision highp float;precision highp int;precision highp sampler2DArray;precision highp sampler2DShadow;
const vec3 SUN=${v3(SUN)},SUNC=${v3(SUN_POWER)};const float PI=3.14159265;
`;

const FRAG = `
uniform vec3 uEye;uniform float uExp,uTime;uniform vec2 uRes;
uniform sampler2D uLight,uPano;uniform mat4 uSunM;uniform float uSun;
uniform vec3 uMin,uMax;uniform vec4 uChart[6];uniform vec3 uFace[6];
out vec4 o;
float ign(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}
vec3 light(vec2 uv){vec3 l=texture(uLight,uv).rgb;return l*l*2.;}
vec3 pano(vec3 d){float e=max(asin(clamp(d.y,-1.,1.))*2./PI,0.);float t=(-.45+sqrt(.2025+2.2*e))/1.1;
 float a=atan(abs(d.z)+1e-7,1e-7-d.x)/PI;return textureGrad(uPano,vec2(a,1.-t),vec2(0),vec2(0)).rgb*1.4;}
vec3 panoF(vec3 d,vec2 px,vec2 py){float e=max(asin(clamp(d.y,-1.,1.))*2./PI,0.);float t=(-.45+sqrt(.2025+2.2*e))/1.1;
 float a=atan(abs(d.z)+1e-7,1e-7-d.x)/PI;vec3 c=textureGrad(uPano,vec2(a,1.-t),px,py).rgb;
 /* The south is the north mirrored: dissolve it into haze before anybody notices */
 if(d.z>-.4)c=mix(c,textureLod(uPano,vec2(a,1.-t),mix(5.5,7.,min(d.y*3.,1.))).rgb,mix(smoothstep(0.,.2,d.z),smoothstep(-.4,-.02,d.z),smoothstep(.1,.28,d.y)));return c*1.4;}
/* What a polished surface sees: the ray hits the walls of the room, whose light is already baked. */
vec3 room(vec3 p,vec3 r){
 vec3 q=(mix(uMin,uMax,step(0.,r))-p)/(abs(r)+1e-4)*sign(r+1e-9);q=abs(q);
 float d=min(q.x,min(q.y,q.z));vec3 h=clamp((p+r*d-uMin)/(uMax-uMin),0.,1.);int f;vec2 s;
 if(d==q.y){f=r.y<0.?0:1;s=vec2(h.x,r.y<0.?1.-h.z:h.z);}
 else if(d==q.x){f=r.x<0.?2:3;s=vec2(r.x<0.?1.-h.z:h.z,h.y);}
 else{f=r.z<0.?4:5;s=vec2(r.z<0.?h.x:1.-h.x,h.y);}
 vec4 c=uChart[f];if(c.z<=0.)return pano(r);
 return light(c.xy+s*c.zw)*uFace[f];}
#if TIER==2 && !defined(MIRROR)
const vec2 PD[8]=vec2[](vec2(-.33,-.72),vec2(.52,-.51),vec2(-.86,-.02),vec2(.07,-.15),vec2(.9,.12),vec2(-.41,.5),vec2(.35,.57),vec2(-.05,.96));
#endif
/* Share of light at one point of the sun's depth map. Some drivers cannot compare in the sampler. */
#ifdef NOCOMPARE
uniform sampler2D uShadow;
float lit(vec3 s){ivec2 S=textureSize(uShadow,0);vec2 u=s.xy*vec2(S)-.5,f=fract(u);ivec2 i=ivec2(floor(u));vec4 d;
 for(int k=0;k<4;k++)d[k]=step(s.z,texelFetch(uShadow,clamp(i+ivec2(k&1,k>>1),ivec2(0),S-1),0).r);
 return mix(mix(d.x,d.y,f.x),mix(d.z,d.w,f.x),f.y);}
#else
uniform sampler2DShadow uShadow;
float lit(vec3 s){return texture(uShadow,s);}
#endif
float shadow(vec3 p){vec4 q=uSunM*vec4(p,1.);vec3 s=q.xyz*.5+.5;
 if(any(lessThan(s.xy,vec2(0)))||any(greaterThan(s.xy,vec2(1))))return 1.;
#ifdef MIRROR
 return lit(s);
#elif TIER<2
 /* Four samples placed so that they average three by three texels without steps */
 vec2 S=vec2(textureSize(uShadow,0)),u=s.xy*S-.5,f=fract(u),w=2.-f,v=1.+f,a=(floor(u)-.5+1./w)/S,c=(floor(u)+1.5+f/v)/S;
 return(lit(vec3(a,s.z))*w.x*w.y+lit(vec3(c.x,a.y,s.z))*v.x*w.y+lit(vec3(a.x,c.y,s.z))*w.x*v.y+lit(vec3(c,s.z))*v.x*v.y)/9.;
#else
 float a=ign(gl_FragCoord.xy)*6.283,b=0.;mat2 m=mat2(cos(a),sin(a),-sin(a),cos(a));
 for(int i=0;i<8;i++)b+=lit(s+vec3(m*PD[i]*.00075,0.));return b*.125;
#endif
}
#if TIER==2 && !defined(MIRROR)
uniform float uAir;
/* Sunlight scattered in the hall between the eye and the surface. */
vec3 air(vec3 c,vec3 p){if(uAir<=0.)return c;
 vec3 d=p-uEye,i=1./(d+1e-5),a=(vec3(-11.,0.,-13.)-uEye)*i,b=(vec3(11.,9.4,13.)-uEye)*i;vec3 n=min(a,b),f=max(a,b);
 float t0=max(max(n.x,max(n.y,n.z)),0.),t1=min(min(f.x,min(f.y,f.z)),1.);if(t1<=t0)return c;
 float L=(t1-t0)*length(d),s=0.,j=ign(gl_FragCoord.xy+17.);
 for(int k=0;k<22;k++){vec4 q=uSunM*vec4(uEye+d*mix(t0,t1,(float(k)+j)/22.),1.);s+=lit(q.xyz*.5+.5);}
 float g=dot(normalize(d),SUN);return c+SUNC*(s/22.)*(1.-exp(-L*.0045))*(.1+.5*pow(max(g,0.),6.))*uAir;}
#else
#define air(c,p) (c)
#endif
/* Keeps hues and mid tones, only rolls off the highlights: the paintings stay true to their colours. */
vec3 tone(vec3 c){float x=min(c.r,min(c.g,c.b)),f=x<.08?x-6.25*x*x:.04;c-=f;float p=max(c.r,max(c.g,c.b));const float s=.72;
 if(p>s){float d=1.-s,n=1.-d*d/(p+d-s);c*=n/p;float g=1.-1./(.15*(p-n)+1.);c=mix(c,vec3(n),g);}return c;}
vec3 srgb(vec3 c){c=max(c,0.);return mix(c*12.92,1.055*pow(c,vec3(1./2.4))-.055,step(.0031308,c));}
void finish(vec3 c,vec3 p,float a){c=air(c,p);
#ifdef MIRROR
 o=vec4(min(c,vec3(60.)),a); // exposed once, where it is reflected
#elif TIER==2
 o=vec4(min(c*uExp,vec3(60.)),a);
#else
 o=vec4(srgb(tone(c*uExp))+(ign(gl_FragCoord.xy)-.5)/255.,a);
#endif
}
`;

const STATIC_VS = `
layout(location=0)in vec3 aPos;layout(location=1)in vec3 aN;layout(location=2)in float aMat;layout(location=3)in vec4 aCol;layout(location=4)in vec2 aL;layout(location=5)in vec2 aUv;
uniform mat4 uVP;uniform vec2 uAtlas;out vec3 vP;out vec3 vN;flat out int vM;out vec3 vC;out vec2 vL;out vec2 vUv;
void main(){vP=aPos;vN=aN;vM=int(aMat+.5);vC=aCol.rgb*aCol.rgb;vL=aL*uAtlas;vUv=aUv;vec3 q=aPos;
#ifdef MIRROR
 if(q.y<.01&&q.y>-.01&&abs(aN.y)<.5)q.y=-.15; // walls continue under the floor, or the sky would show at their foot
#endif
 gl_Position=uVP*vec4(q,1.);}`;

const STATIC_FS = FRAG + `
in vec3 vP;in vec3 vN;flat in int vM;in vec3 vC;in vec2 vL;in vec2 vUv;
uniform sampler2DArray uSurf;
#if TIER>0 && !defined(MIRROR)
uniform sampler2DArray uDetail;uniform float uHasDetail;uniform sampler2D uRefl;uniform float uHasRefl;
#endif
const float SC[7]=float[](.3,.42,.3125,.42,.5,1.,.55);
const float GL[7]=float[](.12,.55,.55,1.,.3,.6,.12);
const float LOD[7]=float[](4.,2.6,2.2,1.3,3.,2.,3.);
void main(){
 vec3 N=normalize(vN),V=normalize(uEye-vP),l=light(vL);
 if(vM==7){finish(l*1.5,vP,1.);return;}
 if(vM==8){vec3 c=vC*l*(.72+.5*N.y)+pow(max(dot(reflect(-V,N),normalize(vec3(0,1,0)+V*.2)),0.),8.)*l*(vC*.5+.03);finish(c,vP,1.);return;}
 vec3 uv=vec3(vUv*SC[vM],float(vM));
 vec3 tex=texture(uSurf,uv).rgb*2.,alb=vC*tex;float gl=GL[vM];vec3 G=N;
#if TIER>0 && !defined(MIRROR)
 if(uHasDetail>0.){vec3 d=texture(uDetail,uv).rgb;vec2 b=(d.xy*2.-1.)*uHasDetail;
  vec3 px=dFdx(vP),py=dFdy(vP);vec2 ux=dFdx(vUv),uy=dFdy(vUv);float det=ux.x*uy.y-ux.y*uy.x;
  vec3 T=normalize((px*uy.y-py*ux.y)*sign(det)+1e-9),B=normalize((py*ux.x-px*uy.x)*sign(det)+1e-9);
  N=normalize(N+(T*b.x+B*b.y)*(vM==0?.35:.8));gl*=clamp(1.5-d.z,.35,1.25);
  l*=1.+.55*(N.y-G.y)*step(abs(G.y),.5)+.25*(N.x+N.z-G.x-G.z);}
#endif
 vec3 c=alb*l;
 if(uSun>0.){float k=dot(N,SUN);if(k>0.&&dot(G,SUN)>0.)c+=alb*SUNC*k*shadow(vP+G*.035);}
 float nv=max(dot(G,V),0.),F=(.035+.965*pow(1.-nv,5.))*gl;if(vM==5)F=mix(.18,1.,pow(1.-nv,5.))*gl;
 if(F>.004){vec3 r=reflect(-V,normalize(mix(G,N,.35)));r=G.y>.5?vec3(r.x,abs(r.y),r.z):r;vec3 s;
#if TIER>0 && !defined(MIRROR)
  if(uHasRefl>0.&&G.y>.9&&vP.y>-.01&&vP.y<.03){vec2 q=gl_FragCoord.xy/uRes+(N.xz-G.xz)*.05;float L=LOD[vM];
#if TIER==2
   float a=ign(gl_FragCoord.xy)*6.283;vec2 e=vec2(cos(a),sin(a))*exp2(L)*.9/uRes*2.;
   s=(textureLod(uRefl,q+e,L).rgb+textureLod(uRefl,q-e,L).rgb+textureLod(uRefl,q+vec2(-e.y,e.x),L).rgb+textureLod(uRefl,q-vec2(-e.y,e.x),L).rgb)*.25;
#else
   s=textureLod(uRefl,q,L).rgb;
#endif
  }else
#endif
  s=room(vP+G*.01,r);
  c=mix(c,vM==5?s*mix(vC*3.,vec3(1.),F):s,F);}
 finish(c,vP,1.);}`;

const ART_VS = `
layout(location=0)in vec2 aQ;uniform mat4 uVP;uniform vec3 uC,uU;uniform float uH;uniform vec4 uL;out vec2 vQ;out vec2 vL;out vec3 vP;
void main(){vQ=aQ;vP=uC+uU*(aQ.x-.5)+vec3(0,uH*(aQ.y-.5),0);vL=uL.xy+uL.zw*aQ;gl_Position=uVP*vec4(vP,1.);}`;
const ART_FS = FRAG + `
in vec2 vQ;in vec2 vL;in vec3 vP;uniform sampler2D uSheet,uTex;uniform vec4 uRect;uniform float uFade;uniform vec3 uN,uC;
void main(){vec2 q=vec2(vQ.x,1.-vQ.y);vec3 t=vec3(.18,.17,.16);
 if(uRect.z>0.)t=texture(uSheet,uRect.xy+uRect.zw*clamp(q,.006,.994)).rgb;
 if(uFade>0.)t=mix(t,texture(uTex,q).rgb,uFade);
 vec3 l=light(vL);l=mix(l,vec3(dot(l,vec3(.3,.6,.1))),.45);vec3 c=t*l*1.08;
#if TIER>0 && !defined(MIRROR)
 /* Varnish: the picture light glances off the relief of the paint */
 vec3 V=normalize(uEye-vP),H=normalize(normalize(uC+uN*2.3+vec3(0,3.2,0)-vP)+V);float h=dot(t,vec3(.4));
 vec3 n=normalize(uN-normalize(cross(vec3(0,1,0),uN))*dFdx(h)*1.6-vec3(0,1,0)*dFdy(h)*1.6);
 c+=l*(pow(max(dot(n,H),0.),70.)*.35+.02*pow(1.-max(dot(uN,V),0.),4.));
#endif
 finish(c,vP,1.);}`;

const MODEL_VS = `
layout(location=0)in vec3 aPos;layout(location=1)in vec3 aN;layout(location=2)in vec4 aCol;layout(location=3)in vec4 aLi;layout(location=4)in vec2 aUv;
uniform mat4 uVP;uniform vec3 uLo,uHi,uAt;uniform vec3 uRot;uniform float uTime2;out vec3 vP;out vec3 vN;out vec4 vC;out vec4 vLi;out vec2 vUv;
void main(){vec3 p=mix(uLo,uHi,aPos)*uRot.z;
#ifdef LEAF
 float w=smoothstep(1.5,6.,p.y)*.018;p+=w*vec3(sin(uTime2*1.1+p.y*2.+p.x*3.),.5*sin(uTime2*1.7+p.z*4.),cos(uTime2*.9+p.z*3.));
#endif
 vP=vec3(uRot.x*p.x+uRot.y*p.z,p.y,uRot.x*p.z-uRot.y*p.x)+uAt;vN=vec3(uRot.x*aN.x+uRot.y*aN.z,aN.y,uRot.x*aN.z-uRot.y*aN.x);
 vC=vec4(pow(aCol.rgb,vec3(2.2)),aCol.a);vLi=vec4(aLi.rgb*aLi.rgb*2.,aLi.a);vUv=aUv;gl_Position=uVP*vec4(vP,1.);}`;
const MODEL_FS = FRAG + `
in vec3 vP;in vec3 vN;in vec4 vC;in vec4 vLi;in vec2 vUv;uniform sampler2D uTex;uniform float uHasTex;
void main(){vec3 N=normalize(vN),V=normalize(uEye-vP),a=vC.rgb;
#ifdef LEAF
 vec4 t=texture(uTex,vUv);if(t.a<.45)discard;a*=t.rgb;
#else
 if(uHasTex>0.)a*=texture(uTex,vUv).rgb;
#endif
 float m=vLi.a,r=vC.a;vec3 c=a*vLi.rgb*(1.-m*.75);
 if(uSun>0.){float k=dot(N,SUN),s=shadow(vP+SUN*.12);
#ifdef LEAF
  c+=a*SUNC*s*(max(k,0.)*.55+.32*pow(max(dot(-V,SUN),0.),3.)+.12);
#else
  c+=a*SUNC*s*max(k,0.);
#endif
 }
#ifndef LEAF
 vec3 F0=mix(vec3(.04),a,m);float f=pow(1.-max(dot(N,V),0.),5.);
 vec3 s=room(vP,reflect(-V,N));s=mix(s,vLi.rgb*.75,r*r);
 c+=s*(F0+(1.-F0)*f*(1.-r))*(1.-r*.5);
#endif
 finish(c,vP,1.);}`;

const DECAL_VS = `
layout(location=0)in vec3 aPos;layout(location=1)in vec2 aUv;layout(location=2)in vec4 aCol;uniform mat4 uVP;out vec2 vUv;out vec4 vC;out vec3 vP;
void main(){vUv=aUv;vC=aCol;vP=aPos;gl_Position=uVP*vec4(aPos,1.);}`;
const DECAL_FS = FRAG + `
in vec2 vUv;in vec4 vC;in vec3 vP;uniform sampler2D uInk;
void main(){float a=texture(uInk,vUv).r*vC.a;if(a<.004)discard;finish(vC.rgb*vC.rgb,vP,a);}`;

const FULL_VS = `out vec2 vQ;void main(){vQ=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(vQ*2.-1.,1.,1.);}`;

/* Sky, mountains and lake in one pass over whatever is still empty */
const SKY_FS = FRAG + `
in vec2 vQ;uniform vec3 uX,uY,uZ;uniform sampler2D uWave;
/* Change of elevation and azimuth for a small change of direction, free of the jumps of atan */
vec2 turn(vec3 d,vec3 e){float r=max(1.-d.y*d.y,1e-5);return vec2(e.y/sqrt(r),(d.z*e.x-d.x*e.z)*sign(d.z)/r);}
vec2 mp(vec2 g){float e=2.*g.x/PI;return vec2(g.y/PI,e/.7);}
void main(){vec3 d=normalize(uZ+uX*(vQ.x*2.-1.)+uY*(vQ.y*2.-1.));
 vec3 ex=dFdx(d),ey=dFdy(d);vec2 px=mp(turn(d,ex)),py=mp(turn(d,ey));vec3 c;
 if(d.y>=0.){c=panoF(d,px,py);float s=dot(d,SUN);c+=SUNC*(smoothstep(.99985,.99995,s)*20.+.05*pow(max(s,0.),60.));}
 else{float t=(uEye.y+7.)/max(-d.y,1e-4);vec2 p=uEye.xz+d.xz*t;float f=exp(-t*.006);
  vec2 w=texture(uWave,p*.045+uTime*vec2(.006,.004)).xy+texture(uWave,p*.13+uTime*vec2(-.011,.008)).xy-1.;
  float br=clamp(texture(uWave,p*.0035+uTime*.0007).x*1.6-.3,0.,1.);
  vec3 n=normalize(vec3(w.x*.2*mix(.35,1.,f)*(.35+br),1.,w.y*.2*mix(.35,1.,f)*(.35+br)));
  vec3 r=reflect(d,n);r.y=abs(r.y)+.004;float F=.02+.98*pow(1.-max(dot(-d,n),0.),5.);F=mix(F,.82,1.-exp(-t*.004));
  c=mix(vec3(.012,.05,.06),panoF(normalize(r),px*3.,py*3.),F);
  float g=pow(max(dot(normalize(r),SUN),0.),400.);c+=SUNC*g*2.;
  c=mix(c,panoF(vec3(d.x,.004,d.z),px,py),1.-exp(-t*.00035));}
 finish(c,uEye+d*60.,1.);}`;

const WATER_VS = `layout(location=0)in vec2 aQ;uniform mat4 uVP;uniform vec4 uR;uniform float uYy;out vec3 vP;void main(){vP=vec3(mix(uR.x,uR.z,aQ.x),uYy,mix(uR.y,uR.w,aQ.y));gl_Position=uVP*vec4(vP,1.);}`;
const WATER_FS = FRAG + `
in vec3 vP;uniform sampler2D uWave,uRefl;uniform float uHasRefl;
void main(){vec3 V=normalize(uEye-vP);
 vec2 w=texture(uWave,vP.xz*.22+uTime*vec2(.012,.007)).xy+texture(uWave,vP.zx*.5+uTime*vec2(-.017,.011)).xy-1.;
 vec3 n=normalize(vec3(w.x*.045,1.,w.y*.045));float F=.03+.97*pow(1.-max(dot(n,V),0.),4.);vec3 s;
#if TIER>0
 if(uHasRefl>0.)s=textureLod(uRefl,gl_FragCoord.xy/uRes+n.xz*vec2(.55,.8),.3).rgb;else
#endif
 s=room(vP,reflect(-V,n));
 finish(s*F+vec3(.004,.012,.013)*(1.-F),vP,F+.25*(1.-F));}`;

const GLASS_VS = `layout(location=0)in vec3 aPos;layout(location=1)in vec3 aN;uniform mat4 uVP;out vec3 vP;out vec3 vN;void main(){vP=aPos;vN=aN;gl_Position=uVP*vec4(aPos,1.);}`;
const GLASS_FS = FRAG + `
in vec3 vP;in vec3 vN;
void main(){vec3 V=normalize(uEye-vP),N=vN*sign(dot(vN,V));float F=.04+.96*pow(1.-max(dot(N,V),0.),5.);
 vec3 r=reflect(-V,N);vec3 s=(vP.z>-14.&&N.z>0.)?room(vP+N*.02,r):pano(r)*smoothstep(-.12,.02,r.y);finish(s*F,vP,F*.8+.02);}`;

const DEPTH_FS = `void main(){}`;
const LEAFDEPTH_FS = `in vec2 vUv;uniform sampler2D uTex;void main(){if(texture(uTex,vUv).a<.4)discard;}`;

const DOWN_FS = `in vec2 vQ;uniform sampler2D uTex;uniform vec2 uPx;out vec4 o;
vec3 s(vec2 d){return min(texture(uTex,vQ+d*uPx).rgb,vec3(24.));}
void main(){o=vec4(s(vec2(0))*.125+(s(vec2(-1,-1))+s(vec2(1,-1))+s(vec2(-1,1))+s(vec2(1,1)))*.125+(s(vec2(-2,0))+s(vec2(2,0))+s(vec2(0,-2))+s(vec2(0,2)))*.0625+(s(vec2(-2,-2))+s(vec2(2,-2))+s(vec2(-2,2))+s(vec2(2,2)))*.03125,1.);}`;
const UP_FS = `in vec2 vQ;uniform sampler2D uTex;uniform vec2 uPx;uniform float uMix;out vec4 o;
void main(){vec3 c=vec3(0);for(int i=-1;i<2;i++)for(int j=-1;j<2;j++)c+=texture(uTex,vQ+vec2(i,j)*uPx).rgb*float((2-abs(i))*(2-abs(j)));o=vec4(c/16.,uMix);}`;
const POST_FS = FRAG + `
in vec2 vQ;uniform sampler2D uTex,uBloom;
void main(){vec3 c=texture(uTex,vQ).rgb;c=mix(c,texture(uBloom,vQ).rgb,.075);
 vec2 q=vQ-.5;c*=1.-dot(q,q)*.42;c=tone(c);c=mix(vec3(dot(c,vec3(.25,.65,.1))),c,1.06);
 float n=fract(sin(dot(gl_FragCoord.xy+fract(uTime)*61.,vec2(12.9898,78.233)))*43758.5453)-.5;
 o=vec4(srgb(c)+n*.011,1.);}`;

const SOURCES = {
  static: [STATIC_VS, STATIC_FS], art: [ART_VS, ART_FS], model: [MODEL_VS, MODEL_FS], decal: [DECAL_VS, DECAL_FS], sky: [FULL_VS, SKY_FS],
  water: [WATER_VS, WATER_FS], glass: [GLASS_VS, GLASS_FS], depth: [STATIC_VS.replace('vec4(q,1.)', 'vec4(q-aN*(aMat==2.?.25:.0),1.)'), DEPTH_FS], leafdepth: [MODEL_VS, LEAFDEPTH_FS],
  probe: [FULL_VS, 'uniform sampler2DShadow uShadow;out vec4 o;void main(){o=vec4(texture(uShadow,vec3(.5)));}'],
  copy: [FULL_VS, 'in vec2 vQ;uniform sampler2D uTex;out vec4 o;void main(){o=texture(uTex,vQ);}'],
  down: [FULL_VS, DOWN_FS], up: [FULL_VS, UP_FS], post: [FULL_VS, POST_FS],
} as const;
export type ProgramName = keyof typeof SOURCES;
export function source(name: ProgramName, defs: string): [string, string] {
  const [vs, fs] = SOURCES[name];
  return [HEAD(defs) + vs, HEAD(defs) + fs];
}
