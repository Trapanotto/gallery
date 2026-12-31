// Offline path tracer on the GPU. Bakes every indirect bounce, the skylights and the picture lights into three
// lightmaps (stored as sqrt(E/2)) and into the vertex light of the sculptures.
//   node tools/light.ts [samples] [faces|models]      needs a local browser: CHANNEL=msedge|chrome
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import { chromium } from 'playwright-core';
import sharp from 'sharp';
import { ATLAS_WIDTH, SUN, SUN_POWER, atlasHeight, cells, faces, paintings, pieces, places, type Face } from '../src/world.ts';
import { ROOMS } from '../src/rooms.ts';
import { normalize, type V3 } from '../src/math.ts';

const samples = Number(process.argv[2] ?? 196), only = process.argv[3], start = Date.now();

// ---------- scene ----------
interface Quad { o: V3; u: V3; v: V3; n: V3; uu: number; vv: number; d: number; col: V3; emit: V3 | null; cell: number }
const quads: Quad[] = [];
function add(f: Pick<Face, 'o' | 'u' | 'v' | 'n' | 'col' | 'emit' | 'cell'>, s0: number, t0: number, s1: number, t1: number) {
  const o = [0, 1, 2].map(k => f.o[k]! + s0 * f.u[k]! + t0 * f.v[k]!) as V3;
  const u = f.u.map(x => x * (s1 - s0)) as V3, v = f.v.map(x => x * (t1 - t0)) as V3;
  const sq = (a: V3) => a[0] ** 2 + a[1] ** 2 + a[2] ** 2;
  quads.push({ o, u, v, n: f.n, uu: 1 / sq(u), vv: 1 / sq(v), d: f.n[0] * o[0] + f.n[1] * o[1] + f.n[2] * o[2], col: f.col, emit: f.emit, cell: f.cell });
}
for (const f of faces) for (const p of pieces(f)) add(f, ...p);

// Bounding volume hierarchy, flattened: bounds in B, [left or first, count] in T
const N = quads.length, order = Int32Array.from({ length: N }, (_, i) => i);
const lo = new Float32Array(N * 3), hi = new Float32Array(N * 3);
quads.forEach((q, i) => { for (let k = 0; k < 3; k++) {
  const c = [q.o[k]!, q.o[k]! + q.u[k]!, q.o[k]! + q.v[k]!, q.o[k]! + q.u[k]! + q.v[k]!];
  lo[i * 3 + k] = Math.min(...c) - 1e-4; hi[i * 3 + k] = Math.max(...c) + 1e-4;
} });
const B = new Float32Array(N * 12), T = new Int32Array(N * 4);
let nodes = 1;
(function build(node: number, a: number, b: number) {
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (let i = a; i < b; i++) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k]!, lo[order[i]! * 3 + k]!); mx[k] = Math.max(mx[k]!, hi[order[i]! * 3 + k]!); }
  for (let k = 0; k < 3; k++) { B[node * 6 + k] = mn[k]!; B[node * 6 + 3 + k] = mx[k]!; }
  if (b - a <= 3) { T[node * 2] = a; T[node * 2 + 1] = b - a; return; }
  const ext = [0, 1, 2].map(k => mx[k]! - mn[k]!), k = ext.indexOf(Math.max(...ext));
  order.subarray(a, b).sort((i, j) => lo[i * 3 + k]! + hi[i * 3 + k]! - lo[j * 3 + k]! - hi[j * 3 + k]!);
  const left = nodes; nodes += 2;
  T[node * 2] = left; T[node * 2 + 1] = 0;
  build(left, a, (a + b) >> 1); build(left + 1, (a + b) >> 1, b);
})(0, 0, N);
const F = new Float32Array(N * 15);
quads.forEach((q, i) => F.set([...q.n, q.d, ...q.o, ...q.u.map(x => x * q.uu), ...q.v.map(x => x * q.vv)], i * 15));


// ---------- what the shader reads ----------
const nodeData = new Float32Array(nodes * 8);
for (let i = 0; i < nodes; i++) nodeData.set([B[i * 6]!, B[i * 6 + 1]!, B[i * 6 + 2]!, T[i * 2]!, B[i * 6 + 3]!, B[i * 6 + 4]!, B[i * 6 + 5]!, T[i * 2 + 1]!], i * 8);
const quadData = new Float32Array(N * 24);
// Coloured walls tint each other less than physics would have it, so white in the paintings stays white
const bounce = (c: V3): V3 => { const l = c[0] * 0.3 + c[1] * 0.6 + c[2] * 0.1; return c.map(x => l + (x - l) * 0.55) as V3; };
order.forEach((q, i) => {
  const f = quads[q]!, k = i * 24, own = F.subarray(q * 15, q * 15 + 15);
  quadData.set([own[0]!, own[1]!, own[2]!, own[3]!, own[4]!, own[5]!, own[6]!, f.cell, own[7]!, own[8]!, own[9]!, f.emit ? 1 : 0, own[10]!, own[11]!, own[12]!, 0, ...bounce(f.col), 0, ...(f.emit ?? [0, 0, 0]), 0], k);
});
// One narrow spot per painting; ten per room, so the lamp index is room * 10 + n
const lampData = new Float32Array(paintings.length * 8);
paintings.forEach((p, i) => {
  const pos: V3 = [p.p[0] + p.n[0] * 2.3, 5.05, p.p[2] + p.n[2] * 2.3], to: V3 = [p.p[0] - pos[0], p.p[1] - pos[1], p.p[2] - pos[2]];
  lampData.set([...pos, p.size / Math.hypot(...to), ...normalize(to), 0], i * 8);
});

const v = (a: readonly number[]) => `vec3(${a.map(x => x.toFixed(6)).join(',')})`;
const SHADER = `#version 300 es
precision highp float;precision highp int;precision highp sampler2D;
uniform sampler2D uNodes,uQuads,uLamps,uP,uN;uniform int uPass,uTotal,uDirect;out vec4 o;
const vec3 SUN=${v(SUN)},SUNC=${v(SUN_POWER)},LAMP=vec3(1.,.86,.66);
uvec4 S;float rnd(){S=S*1664525u+1013904223u;S.x+=S.y*S.w;S.y+=S.z*S.x;S.z+=S.x*S.y;S.w+=S.y*S.z;S^=S>>16u;S.x+=S.y*S.w;return float(S.x>>8u)/16777216.;}
vec4 fetch(sampler2D t,int i){return texelFetch(t,ivec2(i&1023,i>>10),0);}
int trace(vec3 p,vec3 d,float tmax,bool any,out float T){
 vec3 inv=1./d;int st[28];int sp=0,node=0,best=-1;T=tmax;
 for(int g=0;g<900;g++){vec4 a=fetch(uNodes,node*2),b=fetch(uNodes,node*2+1);int first=int(a.w),count=int(b.w);
  if(count>0){for(int i=first;i<first+count;i++){vec4 q=fetch(uQuads,i*6);float dn=dot(q.xyz,d),t=(q.w-dot(q.xyz,p))/dn;
    if(!(t>1e-4&&t<T))continue;vec3 h=p+d*t-fetch(uQuads,i*6+1).xyz;float s=dot(h,fetch(uQuads,i*6+2).xyz);if(s<0.||s>1.)continue;
    s=dot(h,fetch(uQuads,i*6+3).xyz);if(s<0.||s>1.)continue;if(any)return i;T=t;best=i;}}
  else{vec4 m0=fetch(uNodes,first*2),M0=fetch(uNodes,first*2+1),m1=fetch(uNodes,first*2+2),M1=fetch(uNodes,first*2+3);
    vec3 x=(m0.xyz-p)*inv,y=(M0.xyz-p)*inv,n=min(x,y),f=max(x,y),X=(m1.xyz-p)*inv,Y=(M1.xyz-p)*inv,K=min(X,Y),L=max(X,Y);
    float a0=max(max(n.x,n.y),max(n.z,0.)),b0=min(min(f.x,f.y),min(f.z,T)),a1=max(max(K.x,K.y),max(K.z,0.)),b1=min(min(L.x,L.y),min(L.z,T));bool h0=a0<=b0,h1=a1<=b1;
    if(h0&&h1){bool s=a0<a1;st[sp++]=s?first+1:first;node=s?first:first+1;continue;}
    if(h0||h1){node=h0?first:first+1;continue;}}
  if(sp==0)return best;node=st[--sp];}
 return best;}
vec3 sky(float y){if(y<0.)return vec3(.1,.17,.2);float h=exp(-y*4.);return vec3(.42+.62*h,.6+.4*h,1.+.05*h);}
vec3 lamp(vec3 p,vec3 n,int i){vec3 e=vec3(0);float T;{vec4 l=fetch(uLamps,i*2);vec3 a=fetch(uLamps,i*2+1).xyz,d=l.xyz-p;float r=length(d);d/=r;float c=dot(n,d),k=-dot(a,d);
  if(c>0.&&k>.1){float off=sqrt(max(0.,1.-k*k))/k/l.w,cone=exp(-pow(off*1.35,4.))+.06*exp(-off*off);
   if(cone>.002&&trace(p,d,r-.02,true,T)<0)e+=LAMP*(19.*c*cone/max(1.,r*r));}}
 return e;}
vec3 direct(vec3 p,vec3 n,int cell,bool sun){vec3 e=vec3(0);float T;
 if(sun){float c=dot(n,SUN);if(c>0.&&trace(p,SUN,200.,true,T)<0)e+=SUNC*c;}
 if(cell<20)e+=10.*lamp(p,n,cell*10+min(9,int(rnd()*10.)));return e;}
vec3 around(vec3 n,float a,float b){float z=1.-2.*a,r=sqrt(max(0.,1.-z*z));b*=6.2831853;return normalize(n+vec3(r*cos(b),r*sin(b),z)*.9999)+1e-6;}
void main(){ivec2 at=ivec2(gl_FragCoord.xy);vec4 P=texelFetch(uP,at,0),Q=texelFetch(uN,at,0);o=vec4(0,0,0,1);if(P.w<0.)return;
 S=uvec4(uint(at.x),uint(at.y),uint(uPass),uint(at.x*7+at.y*131+uPass*977));rnd();rnd();
 vec3 p=P.xyz,n=Q.xyz,sum=vec3(0),w=vec3(1);int cell=int(P.w);bool hole=Q.w>1.5;vec3 d;
 if(uDirect>0){ /* noise-free part: lamps and, in the wings, the sun */
  if(!hole){float T,c=dot(n,SUN);if(Q.w<.5&&c>0.&&trace(p,SUN,200.,true,T)<0)sum=SUNC*c;if(cell<20)for(int i=0;i<10;i++)sum+=lamp(p,n,cell*10+i);}
  o=vec4(sum,1.);return;}
 if(hole)d=normalize(-n+vec3(rnd()-.5,rnd()-.5,rnd()-.5)*.5);
 else{
  /* one cell of a stratified grid per pass, shifted per texel */
  int g=int(sqrt(float(uTotal)));uint h=uint(at.x)*1973u+uint(at.y)*9277u;h=(h^(h>>13u))*1274126177u;vec2 sh=vec2(float(h&65535u),float(h>>16u))/65536.;
  vec2 u=fract((vec2(uPass%g,uPass/g)+vec2(rnd(),rnd()))/float(g)+sh);d=around(n,u.x,u.y);}
 for(int b=0;b<8;b++){float T;int q=trace(p,d,1e3,false,T);if(q<0){sum+=w*sky(d.y);break;}
  vec3 m=fetch(uQuads,q*6).xyz;if(dot(m,d)>0.)break;if(fetch(uQuads,q*6+2).w>.5){sum+=w*fetch(uQuads,q*6+5).xyz;break;}
  p+=d*T+m*2e-4;w*=fetch(uQuads,q*6+4).xyz;sum+=w*direct(p,m,int(fetch(uQuads,q*6+1).w),true);
  if(b>2){float k=max(max(w.r,w.g),max(w.b,.05));if(rnd()>k)break;w/=k;}
  d=around(m,rnd(),rnd());}
 o=vec4(min(sum,vec3(40.)),1.);}`;

// ---------- the page that does the work ----------
const browser = await chromium.launch({ channel: process.env.CHANNEL ?? 'msedge', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage(), files = new Map<string, Buffer>();
await page.route('http://bake/**', r => { const f = files.get(new URL(r.request().url()).pathname.slice(1)); return r.fulfill(f ? { body: f, contentType: 'application/octet-stream' } : { body: '<!doctype html>', contentType: 'text/html' }); });
await page.goto('http://bake/');
const pad = (a: Float32Array) => { const h = Math.ceil(a.length / 4096), b = new Float32Array(h * 4096); b.set(a); return Buffer.from(b.buffer); };
files.set('nodes', pad(nodeData)); files.set('quads', pad(quadData)); files.set('lamps', pad(lampData)); files.set('shader', Buffer.from(SHADER));

/** Light for a W x H field of points: position + cell (-1 = unused), normal + kind (0 lit by the sun too, 1 not, 2 opening). */
async function light(points: Float32Array, normals: Float32Array, W: number, H: number, passes: number, direct = false): Promise<Float32Array> {
  files.set('p', Buffer.from(points.buffer)); files.set('n', Buffer.from(normals.buffer));
  const text = await page.evaluate(async ([W, H, passes, direct]) => {
    const get = async (n: string) => (await fetch('/' + n)).arrayBuffer();
    const c = document.createElement('canvas'), gl = c.getContext('webgl2')!; gl.getExtension('EXT_color_buffer_float'); if (!gl.getExtension('EXT_float_blend')) throw new Error('float blend');
    const p = gl.createProgram()!, sh = (t: number, s: string) => { const x = gl.createShader(t)!; gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x)!); gl.attachShader(p, x); };
    sh(gl.VERTEX_SHADER, '#version 300 es\nvoid main(){gl_Position=vec4(vec2((gl_VertexID<<1)&2,gl_VertexID&2)*2.-1.,0.,1.);}'); sh(gl.FRAGMENT_SHADER, new TextDecoder().decode(await get('shader'))); gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p)!); gl.useProgram(p);
    const tex = (unit: number, name: string | null, w: number, h: number, data: Float32Array | null) => { const t = gl.createTexture()!; gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, w, h, 0, gl.RGBA, gl.FLOAT, data); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST); if (name) gl.uniform1i(gl.getUniformLocation(p, name), unit); return t; };
    let u = 0; for (const [f, n] of [['nodes', 'uNodes'], ['quads', 'uQuads'], ['lamps', 'uLamps']] as const) { const d = new Float32Array(await get(f)); tex(u++, n, 1024, d.length / 4096, d); }
    tex(u++, 'uP', W, H, new Float32Array(await get('p'))); tex(u++, 'uN', W, H, new Float32Array(await get('n')));
    const out = tex(u++, null, W, H, null); gl.bindFramebuffer(gl.FRAMEBUFFER, gl.createFramebuffer()); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, out, 0);
    gl.viewport(0, 0, W, H); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.enable(gl.SCISSOR_TEST); gl.uniform1i(gl.getUniformLocation(p, 'uTotal'), passes); gl.uniform1i(gl.getUniformLocation(p, 'uDirect'), +direct);
    const px = new Float32Array(4), pass = gl.getUniformLocation(p, 'uPass');
    for (let i = 0; i < passes; i++) { gl.uniform1i(pass, i); for (let y = 0; y < H; y += 256) { gl.scissor(0, y, W, 256); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.flush(); } if (i % 4 === 3) { gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.FLOAT, px); await new Promise(r => setTimeout(r)); } }
    const res = new Float32Array(W * H * 4); gl.readPixels(0, 0, W, H, gl.RGBA, gl.FLOAT, res); if (gl.getError()) throw new Error('gl'); gl.getExtension('WEBGL_lose_context')?.loseContext();
    return new Promise<string>(r => { const f = new FileReader(); f.onload = () => r((f.result as string).split(',')[1]!); f.readAsDataURL(new Blob([res])); });
  }, [W, H, passes, direct] as const);
  const b = Buffer.from(text, 'base64'), a = new Float32Array(b.buffer, b.byteOffset, b.length / 4), out = new Float32Array(W * H * 3);
  for (let i = 0; i < W * H; i++) for (let k = 0; k < 3; k++) out[i * 3 + k] = a[i * 4 + k]! / passes;
  return out;
}

let seed = 1;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
/** Edge-stopping blur in the chart. Indirect light is smooth, so a wide kernel only removes noise. */
function denoise(img: Float32Array, w: number, h: number): Float32Array {
  // Single texels far from all their neighbours are failed or lucky rays; the edge-stopping blur would keep them
  for (let n = 0; n < 2; n++) {
    const src = img.slice(), sum = (q: number) => src[q]! + src[q + 1]! + src[q + 2]!;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const near: number[] = [], c = (j * w + i) * 3, l = sum(c);
      for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) if ((x || y) && i + x >= 0 && i + x < w && j + y >= 0 && j + y < h) near.push(((j + y) * w + i + x) * 3);
      near.sort((a, b) => sum(a) - sum(b)); const m = near[near.length >> 1], v = m === undefined ? l : sum(m);
      if (m !== undefined && !(l > v * 0.6 && l < v * 1.7 + 0.02)) for (let k = 0; k < 3; k++) img[c + k] = src[m + k]!;
    }
  }
  for (const [step, tol] of [[1, 0.5], [2, 0.3], [4, 0.2], [1, 0.2]] as const) {
    const res = new Float32Array(img.length);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const c = (j * w + i) * 3, l = img[c]! + img[c + 1]! + img[c + 2]!;
      let W = 0, r = 0, g = 0, b = 0;
      for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) {
        const X = i + x * step, Y = j + y * step; if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
        const q = (Y * w + X) * 3, m = img[q]! + img[q + 1]! + img[q + 2]!, d = (m - l) / (tol * (l + 0.05));
        const k = Math.exp(-d * d - (x * x + y * y) * 0.35);
        W += k; r += k * img[q]!; g += k * img[q + 1]!; b += k * img[q + 2]!;
      }
      res[c] = r / W; res[c + 1] = g / W; res[c + 2] = b / W;
    }
    img = res;
  }
  return img;
}
/** Sun and lamps without noise, averaged over 4 x 4 points per texel so that shadow edges are smooth. */
async function direct(P: Float32Array, Q: Float32Array, W: number, H: number, list: typeof faces): Promise<Float32Array> {
  const sum = new Float32Array(W * H * 3);
  for (let n = 0; n < 16; n++) {
    const M = P.slice(), a = ((n & 3) + 0.5) / 4 - 0.5, b = ((n >> 2) + 0.5) / 4 - 0.5;
    for (const f of list) {
      if (f.emit) continue;
      const [x, y, w, h] = f.chart;
      for (let j = 1; j < h - 1; j++) for (let i = 1; i < w - 1; i++) { const k = ((y + j) * W + x + i) * 4; for (let c = 0; c < 3; c++) M[k + c]! += f.u[c]! * a / (w - 1) + f.v[c]! * b / (h - 1); }
    }
    const l = await light(M, Q, W, H, 1, true); for (let i = 0; i < sum.length; i++) sum[i]! += l[i]! / 16;
  }
  return sum;
}
const encode = (e: number) => Math.max(0, Math.min(255, Math.round(255 * Math.sqrt(Math.min(2, e) / 2) + (rnd() - 0.5) * 0.6)));

const passes = Math.floor(Math.sqrt(samples)) ** 2;
mkdirSync('public/light', { recursive: true });
if (only !== 'models') for (let atlas = 0; atlas < 3; atlas++) {
  const W = ATLAS_WIDTH, H = atlasHeight[atlas]!, P = new Float32Array(W * H * 4).fill(-1), Q = new Float32Array(W * H * 4), list = faces.filter(f => cells[f.cell]!.atlas === atlas);
  for (const f of list) {
    const [x, y, w, h] = f.chart, eu = Math.min(0.3, 0.02 / Math.hypot(...f.u)), ev = Math.min(0.3, 0.02 / Math.hypot(...f.v));
    if (!f.emit) for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const s = Math.min(1 - eu, Math.max(eu, i / (w - 1))), t = Math.min(1 - ev, Math.max(ev, j / (h - 1))), k = ((y + j) * W + x + i) * 4;
      for (let c = 0; c < 3; c++) { P[k + c] = f.o[c]! + s * f.u[c]! + t * f.v[c]! + f.n[c]! * 3e-3; Q[k + c] = f.n[c]!; }
      P[k + 3] = f.cell; Q[k + 3] = f.holes.some(o => s > o[0] && s < o[2] && t > o[1] && t < o[3]) ? 2 : cells[f.cell]!.sun ? 1 : 0;
    }
  }
  const raw = await light(P, Q, W, H, passes), lit = await direct(P, Q, W, H, list), img = Buffer.alloc(W * H * 3), wall: number[][] = cells.map(() => [0, 0]);
  for (const f of list) {
    const [x, y, w, h] = f.chart; let d = new Float32Array(w * h * 3);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) for (let c = 0; c < 3; c++) { const k = (y + j) * W + x + i; d[(j * w + i) * 3 + c] = f.emit ? f.emit[c]! : raw[k * 3 + c]! / (Q[k * 4 + 3] === 2 ? Math.max(f.col[c]!, 0.1) : 1); }
    if (!f.emit) {
      d = denoise(d, w, h) as typeof d;
      const glow = f.cell < 20 && ROOMS[f.cell]!.ceiling !== 'dark' ? 0.07 : 0.015;
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) for (let c = 0; c < 3; c++) d[(j * w + i) * 3 + c]! += glow + lit[((y + j) * W + x + i) * 3 + c]!;
    }
    if (!f.n[1] && w > 60) for (const e of d) { wall[f.cell]![0]! += e; wall[f.cell]![1]!++; }
    for (let j = -1; j <= h; j++) for (let k = -1; k <= w; k++) {
      const s = (Math.min(h - 1, Math.max(0, j)) * w + Math.min(w - 1, Math.max(0, k))) * 3, t = ((y + j) * W + x + k) * 3;
      for (let c = 0; c < 3; c++) img[t + c] = encode(d[s + c]!);
    }
  }
  const info = await sharp(img, { raw: { width: W, height: H, channels: 3 } }).webp({ quality: 93, effort: 6, smartSubsample: true }).toFile(`public/light/${atlas}.webp`);
  console.log(`light/${atlas}.webp ${W}x${H} ${(info.size / 1024).toFixed(0)} KB  wall means ${wall.flatMap((w, i) => (w[1] ? [`${i}:${(w[0]! / w[1]!).toFixed(2)}`] : [])).join(' ')}`);
}
// Sculptures: one light value per vertex, at the place where the model stands
if (only !== 'faces') {
  const dir = 'public/models/', have = existsSync(dir) ? readdirSync(dir) : [], list: { file: string; buf: Buffer; at: number; vc: number; first: number }[] = [], P: number[] = [], Q: number[] = [];
  for (const p of places) for (const file of [p.model + '.km', p.model + '-s.km']) {
    if (!have.includes(file)) continue;
    const buf = gunzipSync(readFileSync(dir + file)), vc = buf.readUInt32LE(4), f = (o: number) => buf.readFloatLE(o), min = [f(16), f(20), f(24)], max = [f(28), f(32), f(36)], c = Math.cos(p.yaw), s = Math.sin(p.yaw);
    list.push({ file, buf, at: 40 + vc * 16, vc, first: P.length / 4 });
    for (let i = 0; i < vc; i++) {
      const q = [0, 1, 2].map(k => (min[k]! + (max[k]! - min[k]!) * buf.readUInt16LE(40 + i * 8 + k * 2) / 65535) * p.scale), m = [0, 1, 2].map(k => buf.readInt8(40 + vc * 8 + i * 4 + k) / 127);
      const turn = (a: number[]): V3 => [c * a[0]! + s * a[2]!, a[1]!, c * a[2]! - s * a[0]!], w = turn(q), n = normalize(turn(m));
      P.push(w[0] + p.p[0] + n[0] * 0.012, w[1] + p.p[1] + Math.max(n[1], 0) * 0.012 + 0.004, w[2] + p.p[2] + n[2] * 0.012, p.cell); Q.push(...n, cells[p.cell]!.sun ? 1 : 0);
    }
  }
  if (list.length) {
    const H = Math.ceil(P.length / 4096), p = new Float32Array(H * 4096).fill(-1), q = new Float32Array(H * 4096); p.set(P); q.set(Q);
    const e = await light(p, q, 1024, H, Math.min(passes, 256)), l = await light(p, q, 1024, H, 1, true); e.forEach((x, i) => { e[i] = x + l[i]! + 0.03; });
    for (const m of list) { for (let i = 0; i < m.vc; i++) for (let c = 0; c < 3; c++) m.buf[m.at + i * 4 + c] = encode(e[(m.first + i) * 3 + c]!); writeFileSync(dir + m.file, gzipSync(m.buf, { level: 9 })); }
  }
  console.log(`${list.length} models`);
}
await browser.close();
console.log(`${passes} samples, ${((Date.now() - start) / 1000).toFixed(0)} s`);
