import {
  extractFrustum,
  frustumIntersectsAABB,
  aabbTransform,
  m4,
  type Mat4,
  type Vec3,
} from './math.ts';
import {
  createGLContext,
  GPUMesh,
  RenderTarget,
  ShaderProgram,
  type GLContext,
} from './gl.ts';
import {
  BLOOM_EXTRACT_FRAG,
  COMPOSITE_FRAG,
  FULLSCREEN_VERT,
  GODRAY_FRAG,
  GODRAY_VERT,
  HBAO_FRAG,
  KAWASE_BLUR_FRAG,
  MOUNTAIN_FRAG,
  MOUNTAIN_VERT,
  PBR_FRAG,
  PBR_VERT,
  POINTS_FRAG,
  POINTS_VERT,
  SHADOW_FRAG,
  SHADOW_VERT,
  SKY_FRAG,
  SKY_VERT,
  WATER_FRAG,
  WATER_VERT,
} from './shaders.ts';

export interface PBRMaterial {
  albedoTex?: WebGLTexture;
  normalTex?: WebGLTexture;
  armTex?: WebGLTexture;
  baseColor?: Vec3;
  uvScale?: [number, number];
  normalScale?: number;
  roughness?: number;
  metallic?: number;
  emissiveColor?: Vec3;
  emissiveIntensity?: number;
  opacity?: number;
  alphaTest?: number;
  useLightmap?: boolean;
  lightmapStrength?: number;
  envIntensity?: number;
  planarReflect?: boolean;
  planarReflStrength?: number;
  unlit?: boolean;
  doubleSide?: boolean;
  transparent?: boolean;
  additive?: boolean;
  depthWrite?: boolean;
  castShadow?: boolean;
  receiveShadow?: boolean;
  windAmp?: number;
  polygonOffset?: boolean;
}

export interface RenderItem {
  id?: string;
  mesh: GPUMesh;
  model: Mat4;
  material: PBRMaterial;
  visible?: boolean;
  kind?: 'pbr' | 'water' | 'mountain' | 'godray' | 'sky' | 'points';
  water?: {
    deepColor: Vec3;
    shallowColor: Vec3;
    reflectivity: number;
    opacity: number;
    isLake?: boolean;
    rippleFreq: number;
    rippleStrength: number;
  };
  godray?: { color: Vec3; opacity: number };
  points?: { color: Vec3; opacity: number; size: number };
}

export interface LocalPointLight {
  pos: Vec3;
  range: number;
  color: Vec3;
  intensity: number;
}

export interface RenderSettings {
  sunDir: Vec3;
  sunColor: Vec3;
  sunIntensity: number;
  skyZenith: Vec3;
  skyHorizon: Vec3;
  cloudColor: Vec3;
  cloudShadow: Vec3;
  fogColor: Vec3;
  fogRange: [number, number];
  ambientColor: Vec3;
  ambientLift: number;
  nightFactor: number;
  exposure: number;
  contrast: number;
  saturation: number;
  vignette: number;
  warmTint: Vec3;
  coolShadow: Vec3;
  bloomStrength: number;
  bloomThreshold: number;
  lightmapTex?: WebGLTexture;
  envMapTex?: WebGLTexture;
  aoEnabled: boolean;
  aoStrength: number;
  planarEnabled: boolean;
  fxaaEnabled: boolean;
  dofEnabled: boolean;
  dofFocus: number;
  dofAperture: number;
  pixelRatio: number;
}

export class WebGL2EngineRenderer {
  readonly ctx: GLContext;
  readonly gl: WebGL2RenderingContext;
  private pbrProg: ShaderProgram;
  private shadowProg: ShaderProgram;
  private waterProg: ShaderProgram;
  private skyProg: ShaderProgram;
  private mountainProg: ShaderProgram;
  private godrayProg: ShaderProgram;
  private pointsProg: ShaderProgram;
  private hbaoProg: ShaderProgram;
  private bloomExtractProg: ShaderProgram;
  private blurProg: ShaderProgram;
  private compositeProg: ShaderProgram;

  private shadowRT: RenderTarget;
  private planarRT: RenderTarget;
  private sceneRT: RenderTarget;
  private aoRT: RenderTarget;
  private bloomRT1: RenderTarget;
  private bloomRT2: RenderTarget;
  private emptyVAO: WebGLVertexArrayObject;

  private lightVP = m4.create();
  private planarVP = m4.create();
  private planarFrame = 0;
  private planarDirty = true;
  private shadowDirty = true;

  drawCalls = 0;
  triangles = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.ctx = createGLContext(canvas);
    this.gl = this.ctx.gl;

    this.pbrProg = new ShaderProgram(this.gl, PBR_VERT, PBR_FRAG, 'pbr');
    this.shadowProg = new ShaderProgram(this.gl, SHADOW_VERT, SHADOW_FRAG, 'shadow');
    this.waterProg = new ShaderProgram(this.gl, WATER_VERT, WATER_FRAG, 'water');
    this.skyProg = new ShaderProgram(this.gl, SKY_VERT, SKY_FRAG, 'sky');
    this.mountainProg = new ShaderProgram(this.gl, MOUNTAIN_VERT, MOUNTAIN_FRAG, 'mountain');
    this.godrayProg = new ShaderProgram(this.gl, GODRAY_VERT, GODRAY_FRAG, 'godray');
    this.pointsProg = new ShaderProgram(this.gl, POINTS_VERT, POINTS_FRAG, 'points');
    this.hbaoProg = new ShaderProgram(this.gl, FULLSCREEN_VERT, HBAO_FRAG, 'hbao');
    this.bloomExtractProg = new ShaderProgram(this.gl, FULLSCREEN_VERT, BLOOM_EXTRACT_FRAG, 'bloomExtract');
    this.blurProg = new ShaderProgram(this.gl, FULLSCREEN_VERT, KAWASE_BLUR_FRAG, 'kawase');
    this.compositeProg = new ShaderProgram(this.gl, FULLSCREEN_VERT, COMPOSITE_FRAG, 'composite');

    this.shadowRT = new RenderTarget(this.ctx, 2048, 2048, { depthOnly: true });
    this.planarRT = new RenderTarget(this.ctx, 512, 512, { hdr: false, depth: true });
    const w = Math.max(1, canvas.width);
    const h = Math.max(1, canvas.height);
    this.sceneRT = new RenderTarget(this.ctx, w, h, { hdr: true, depth: true });
    this.aoRT = new RenderTarget(this.ctx, Math.max(1, w >> 1), Math.max(1, h >> 1), { hdr: false });
    this.bloomRT1 = new RenderTarget(this.ctx, Math.max(1, w >> 2), Math.max(1, h >> 2), { hdr: true });
    this.bloomRT2 = new RenderTarget(this.ctx, Math.max(1, w >> 2), Math.max(1, h >> 2), { hdr: true });
    this.emptyVAO = this.gl.createVertexArray()!;
  }

  resize(cssW: number, cssH: number, pixelRatio: number): void {
    const w = Math.max(1, Math.floor(cssW * pixelRatio));
    const h = Math.max(1, Math.floor(cssH * pixelRatio));
    this.ctx.canvas.width = w;
    this.ctx.canvas.height = h;
    this.sceneRT.resize(this.ctx, w, h);
    this.aoRT.resize(this.ctx, Math.max(1, w >> 1), Math.max(1, h >> 1));
    this.bloomRT1.resize(this.ctx, Math.max(1, w >> 2), Math.max(1, h >> 2));
    this.bloomRT2.resize(this.ctx, Math.max(1, w >> 2), Math.max(1, h >> 2));
  }

  markShadowsDirty(): void { this.shadowDirty = true; }
  markPlanarDirty(): void { this.planarDirty = true; }

  private bindPointLights(prog: ShaderProgram, lights: LocalPointLight[]): void {
    const count = Math.min(8, lights.length);
    prog.setInt('uPointCount', count);
    for (let i = 0; i < count; i++) {
      const l = lights[i];
      const lp = prog.loc(`uPointPosRange[${i}]`);
      const lc = prog.loc(`uPointColInt[${i}]`);
      if (lp) this.gl.uniform4f(lp, l.pos[0], l.pos[1], l.pos[2], l.range);
      if (lc) this.gl.uniform4f(lc, l.color[0], l.color[1], l.color[2], l.intensity);
    }
  }

  private drawMeshStats(item: RenderItem): void {
    const m = item.mesh;
    const tris = (m.indexCount > 0 ? m.indexCount : m.vertexCount) / 3;
    this.drawCalls++;
    this.triangles += tris * Math.max(1, m.instanceCount);
    m.draw(item.kind === 'points' ? this.gl.POINTS : this.gl.TRIANGLES);
  }

  private renderPassPBR(
    items: RenderItem[],
    vp: Mat4,
    camPos: Vec3,
    settings: RenderSettings,
    lights: LocalPointLight[],
    time: number,
    isPlanar: boolean,
  ): void {
    const gl = this.gl;
    const frustum = extractFrustum(vp);
    const prog = this.pbrProg;
    prog.use();
    prog.setMat4('uVP', vp);
    prog.setMat4('uLightVP', this.lightVP);
    prog.setMat4('uPlanarVP', this.planarVP);
    prog.setVec3('uCamPos', camPos);
    prog.setVec3('uSunDir', settings.sunDir);
    prog.setVec3('uSunColor', settings.sunColor);
    prog.setFloat('uSunIntensity', settings.sunIntensity);
    prog.setVec3('uFogColor', settings.fogColor);
    prog.setVec2('uFogRange', settings.fogRange[0], settings.fogRange[1]);
    prog.setFloat('uAmbientLift', settings.ambientLift);
    prog.setFloat('uWindTime', time);
    prog.setTex('uLightmap', 3, settings.lightmapTex ?? this.ctx.whiteLightmapTex);
    prog.setTex('uEnvMap', 4, settings.envMapTex ?? this.ctx.defaultHdriTex);
    prog.setTex('uShadowMap', 5, this.shadowRT.depthTex);
    prog.setTex('uPlanarRefl', 6, isPlanar ? this.ctx.blackTex : this.planarRT.colorTex);
    this.bindPointLights(prog, lights);

    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (it.visible === false || it.kind && it.kind !== 'pbr') continue;
      if (it.mesh.instanceCount === 0) {
        const wa = aabbTransform(it.mesh.aabb, it.model);
        if (!frustumIntersectsAABB(frustum, wa)) continue;
      }
      const mat = it.material;
      prog.setMat4('uModel', it.model);
      prog.setInt('uInstanced', it.mesh.instanceCount > 0 ? 1 : 0);
      prog.setTex('uAlbedo', 0, mat.albedoTex ?? this.ctx.whiteTex);
      prog.setTex('uNormal', 1, mat.normalTex ?? this.ctx.flatNormalTex);
      prog.setTex('uArm', 2, mat.armTex ?? this.ctx.defaultArmTex);
      prog.setVec3('uBaseColor', mat.baseColor ?? [1, 1, 1]);
      prog.setVec2('uUvScale', mat.uvScale?.[0] ?? 1, mat.uvScale?.[1] ?? 1);
      prog.setFloat('uNormalScale', mat.normalScale ?? 1.0);
      prog.setFloat('uRoughness', mat.roughness ?? 0.65);
      prog.setFloat('uMetallic', mat.metallic ?? 0.0);
      prog.setVec3('uEmissiveColor', mat.emissiveColor ?? [0, 0, 0]);
      prog.setFloat('uEmissiveIntensity', mat.emissiveIntensity ?? 0);
      prog.setFloat('uOpacity', mat.opacity ?? 1.0);
      prog.setFloat('uAlphaTest', mat.alphaTest ?? 0.0);
      prog.setFloat('uUseLightmap', mat.useLightmap ? 1 : 0);
      prog.setFloat('uLightmapStrength', mat.lightmapStrength ?? 1.0);
      prog.setFloat('uEnvIntensity', mat.envIntensity ?? 0.55);
      prog.setFloat('uPlanarReflStrength', !isPlanar && settings.planarEnabled && mat.planarReflect ? (mat.planarReflStrength ?? 0.24) : 0.0);
      prog.setInt('uUnlit', mat.unlit ? 1 : 0);
      prog.setInt('uReceiveShadow', mat.receiveShadow === false ? 0 : 1);
      prog.setFloat('uWindAmp', mat.windAmp ?? 0);

      if (mat.doubleSide) gl.disable(gl.CULL_FACE);
      else gl.enable(gl.CULL_FACE);
      if (mat.polygonOffset) {
        gl.enable(gl.POLYGON_OFFSET_FILL);
        gl.polygonOffset(-2, -2);
      } else {
        gl.disable(gl.POLYGON_OFFSET_FILL);
      }
      if (mat.transparent) {
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, mat.additive ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA);
        gl.depthMask(Boolean(mat.depthWrite));
      } else {
        gl.disable(gl.BLEND);
        gl.depthMask(true);
      }
      this.drawMeshStats(it);
    }
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    gl.enable(gl.CULL_FACE);
  }

  render(
    items: RenderItem[],
    camPos: Vec3,
    view: Mat4,
    proj: Mat4,
    near: number,
    far: number,
    settings: RenderSettings,
    lights: LocalPointLight[],
    time: number,
    planarY = 0.0,
  ): void {
    const gl = this.gl;
    this.drawCalls = 0;
    this.triangles = 0;

    // 1. Static Sun Shadow Map (2048×2048, ONLY re-rendered when dirty!)
    if (this.shadowDirty) {
      this.shadowDirty = false;
      const sDir = settings.sunDir;
      const lView = m4.create();
      const lProj = m4.create();
      m4.lookAt(lView, [sDir[0] * 62, sDir[1] * 62, sDir[2] * 62], [0, 0, -6], [0, 1, 0]);
      m4.ortho(lProj, -62, 62, -62, 62, 4, 150);
      m4.multiply(this.lightVP, lProj, lView);

      this.shadowRT.bind();
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      gl.enable(gl.CULL_FACE);
      gl.cullFace(gl.BACK);
      this.shadowProg.use();
      this.shadowProg.setMat4('uLightVP', this.lightVP);
      for (const it of items) {
        if (it.visible === false || (it.kind && it.kind !== 'pbr') || !it.material.castShadow || it.mesh.instanceCount > 0) continue;
        this.shadowProg.setMat4('uModel', it.model);
        this.drawMeshStats(it);
      }
    }

    const vp = m4.create();
    m4.multiply(vp, proj, view);

    // 2. Single Throttled Planar Reflection Pass (shared by pools AND polished floors -> ZERO Z-fighting!)
    if (settings.planarEnabled && (this.planarDirty || this.planarFrame % 2 === 0)) {
      this.planarDirty = false;
      // Reflect camera vertically across plane y = planarY
      const reflView = m4.create();
      const mirror = m4.create();
      mirror.set([
        1, 0, 0, 0,
        0, -1, 0, 0,
        0, 0, 1, 0,
        0, 2 * planarY, 0, 1,
      ]);
      m4.multiply(reflView, view, mirror);
      m4.multiply(this.planarVP, proj, reflView);

      this.planarRT.bind();
      // Clear reflection buffer to sky horizon tint (slightly darker so interior reflections stay deep!)
      gl.clearColor(settings.skyHorizon[0] * 0.45, settings.skyHorizon[1] * 0.48, settings.skyHorizon[2] * 0.56, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      // Render sky dome into planar reflection so pools & Alpine water reflect real sky!
      const skyPlanar = items.find((i) => i.kind === 'sky');
      if (skyPlanar) {
        const noTrans = new Float32Array(reflView);
        noTrans[12] = noTrans[13] = noTrans[14] = 0;
        const skyPVP = m4.create();
        m4.multiply(skyPVP, proj, noTrans);
        gl.depthMask(false);
        gl.disable(gl.CULL_FACE);
        this.skyProg.use();
        this.skyProg.setMat4('uVP', skyPVP);
        this.skyProg.setVec3('uSunDir', settings.sunDir);
        this.skyProg.setVec3('uSunColor', settings.sunColor);
        this.skyProg.setVec3('uZenith', settings.skyZenith);
        this.skyProg.setVec3('uHorizon', settings.skyHorizon);
        this.skyProg.setVec3('uCloudColor', settings.cloudColor);
        this.skyProg.setVec3('uCloudShadow', settings.cloudShadow);
        this.skyProg.setFloat('uTime', time);
        this.skyProg.setFloat('uNight', settings.nightFactor);
        this.drawMeshStats(skyPlanar);
        gl.depthMask(true);
        gl.enable(gl.CULL_FACE);
      }
      // Mirror flips winding -> temporarily cull FRONT
      gl.cullFace(gl.FRONT);
      const reflCamPos: Vec3 = [camPos[0], 2 * planarY - camPos[1], camPos[2]];
      this.renderPassPBR(items.filter((x) => !x.material.transparent && !x.material.planarReflect), this.planarVP, reflCamPos, settings, lights, time, true);
      gl.cullFace(gl.BACK);
    }
    this.planarFrame++;

    // 3. Main HDR Scene Pass
    this.sceneRT.bind();
    gl.clearColor(settings.fogColor[0], settings.fogColor[1], settings.fogColor[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.cullFace(gl.BACK);

    // Sky dome first (centered on camera, depth write off)
    const skyItem = items.find((i) => i.kind === 'sky');
    if (skyItem) {
      const noTransView = new Float32Array(view);
      noTransView[12] = noTransView[13] = noTransView[14] = 0;
      const skyVP = m4.create();
      m4.multiply(skyVP, proj, noTransView);
      gl.depthMask(false);
      gl.disable(gl.CULL_FACE);
      this.skyProg.use();
      this.skyProg.setMat4('uVP', skyVP);
      this.skyProg.setVec3('uSunDir', settings.sunDir);
      this.skyProg.setVec3('uSunColor', settings.sunColor);
      this.skyProg.setVec3('uZenith', settings.skyZenith);
      this.skyProg.setVec3('uHorizon', settings.skyHorizon);
      this.skyProg.setVec3('uCloudColor', settings.cloudColor);
      this.skyProg.setVec3('uCloudShadow', settings.cloudShadow);
      this.skyProg.setFloat('uTime', time);
      this.skyProg.setFloat('uNight', settings.nightFactor);
      this.drawMeshStats(skyItem);
      gl.depthMask(true);
      gl.enable(gl.CULL_FACE);
    }

    // Mountains
    const mtns = items.filter((i) => i.kind === 'mountain' && i.visible !== false);
    if (mtns.length) {
      this.mountainProg.use();
      this.mountainProg.setMat4('uVP', vp);
      this.mountainProg.setVec3('uCamPos', camPos);
      this.mountainProg.setVec3('uSunDir', settings.sunDir);
      this.mountainProg.setVec3('uSunColor', settings.sunColor);
      this.mountainProg.setVec3('uFogColor', settings.fogColor);
      this.mountainProg.setVec3('uAmbientColor', settings.ambientColor);
      for (const m of mtns) {
        this.mountainProg.setMat4('uModel', m.model);
        this.drawMeshStats(m);
      }
    }

    // Opaque PBR first, then Transparent PBR
    const opaque: RenderItem[] = [];
    const transp: RenderItem[] = [];
    for (const it of items) {
      if (it.visible === false || (it.kind && it.kind !== 'pbr')) continue;
      if (it.material.transparent) transp.push(it);
      else opaque.push(it);
    }
    this.renderPassPBR(opaque, vp, camPos, settings, lights, time, false);

    // Water surfaces (pools + alpine lake)
    const waters = items.filter((i) => i.kind === 'water' && i.visible !== false && i.water);
    if (waters.length) {
      this.waterProg.use();
      this.waterProg.setMat4('uVP', vp);
      this.waterProg.setMat4('uPlanarVP', this.planarVP);
      this.waterProg.setTex('uPlanarRefl', 0, this.planarRT.colorTex);
      this.waterProg.setFloat('uTime', time);
      this.waterProg.setVec3('uCamPos', camPos);
      this.waterProg.setVec3('uSunDir', settings.sunDir);
      this.waterProg.setVec3('uSunColor', settings.sunColor);
      this.waterProg.setVec3('uFogColor', settings.fogColor);
      this.waterProg.setVec2('uFogRange', settings.fogRange[0], settings.fogRange[1]);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      for (const wi of waters) {
        const w = wi.water!;
        this.waterProg.setMat4('uModel', wi.model);
        this.waterProg.setVec3('uDeepColor', w.deepColor);
        this.waterProg.setVec3('uShallowColor', w.shallowColor);
        this.waterProg.setFloat('uReflectivity', w.reflectivity);
        this.waterProg.setFloat('uOpacity', w.opacity);
        this.waterProg.setFloat('uIsLake', w.isLake ? 1 : 0);
        this.waterProg.setFloat('uRippleFreq', w.rippleFreq);
        this.waterProg.setFloat('uRippleStrength', w.rippleStrength);
        this.drawMeshStats(wi);
      }
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }

    // Transparent PBR (glass, decals, IES washes, foliage blend)
    this.renderPassPBR(transp, vp, camPos, settings, lights, time, false);

    // Volumetric Fresnel God-Ray Shafts
    const rays = items.filter((i) => i.kind === 'godray' && i.visible !== false && i.godray);
    if (rays.length) {
      this.godrayProg.use();
      this.godrayProg.setMat4('uVP', vp);
      this.godrayProg.setVec3('uCamPos', camPos);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
      gl.disable(gl.CULL_FACE);
      gl.depthMask(false);
      for (const ri of rays) {
        this.godrayProg.setMat4('uModel', ri.model);
        this.godrayProg.setVec3('uColor', ri.godray!.color);
        this.godrayProg.setFloat('uOpacity', ri.godray!.opacity);
        this.drawMeshStats(ri);
      }
      gl.depthMask(true);
      gl.enable(gl.CULL_FACE);
      gl.disable(gl.BLEND);
    }

    // Dust motes & Weather particles (snow / fireflies)
    const pts = items.filter((i) => i.kind === 'points' && i.visible !== false && i.points);
    if (pts.length) {
      this.pointsProg.use();
      this.pointsProg.setMat4('uVP', vp);
      this.pointsProg.setFloat('uPixelRatio', settings.pixelRatio);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      for (const pi of pts) {
        this.pointsProg.setVec3('uColor', pi.points!.color);
        this.pointsProg.setFloat('uOpacity', pi.points!.opacity);
        this.pointsProg.setFloat('uSize', pi.points!.size);
        this.drawMeshStats(pi);
      }
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }

    // 4. Post-Processing Stack
    gl.disable(gl.DEPTH_TEST);
    gl.bindVertexArray(this.emptyVAO);

    // 4a. Half-Res HBAO
    if (settings.aoEnabled) {
      this.aoRT.bind();
      this.hbaoProg.use();
      this.hbaoProg.setTex('uDepthTex', 0, this.sceneRT.depthTex);
      this.hbaoProg.setVec2('uTexelSize', 1 / this.aoRT.width, 1 / this.aoRT.height);
      this.hbaoProg.setFloat('uNear', near);
      this.hbaoProg.setFloat('uFar', far);
      this.hbaoProg.setFloat('uStrength', settings.aoStrength);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    // 4b. Dual-Kawase HDR Bloom
    this.bloomRT1.bind();
    this.bloomExtractProg.use();
    this.bloomExtractProg.setTex('uTex', 0, this.sceneRT.colorTex);
    this.bloomExtractProg.setFloat('uThreshold', settings.bloomThreshold);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    this.blurProg.use();
    this.blurProg.setVec2('uTexelSize', 1 / this.bloomRT1.width, 1 / this.bloomRT1.height);
    this.bloomRT2.bind();
    this.blurProg.setTex('uTex', 0, this.bloomRT1.colorTex);
    this.blurProg.setFloat('uOffset', 1.4);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    this.bloomRT1.bind();
    this.blurProg.setTex('uTex', 0, this.bloomRT2.colorTex);
    this.blurProg.setFloat('uOffset', 2.4);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // 4c. Final AgX Filmic + Split-Tone + DoF + FXAA Composite to Screen
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.ctx.canvas.width, this.ctx.canvas.height);
    this.compositeProg.use();
    this.compositeProg.setTex('uScene', 0, this.sceneRT.colorTex);
    this.compositeProg.setTex('uAO', 1, this.aoRT.colorTex);
    this.compositeProg.setTex('uBloom', 2, this.bloomRT1.colorTex);
    this.compositeProg.setTex('uDepth', 3, this.sceneRT.depthTex);
    this.compositeProg.setVec2('uTexelSize', 1 / this.ctx.canvas.width, 1 / this.ctx.canvas.height);
    this.compositeProg.setFloat('uExposure', settings.exposure);
    this.compositeProg.setFloat('uAOEnabled', settings.aoEnabled ? 1 : 0);
    this.compositeProg.setFloat('uBloomStrength', settings.bloomStrength);
    this.compositeProg.setFloat('uContrast', settings.contrast);
    this.compositeProg.setFloat('uSaturation', settings.saturation);
    this.compositeProg.setFloat('uVignette', settings.vignette);
    this.compositeProg.setVec3('uWarmTint', settings.warmTint);
    this.compositeProg.setVec3('uCoolShadow', settings.coolShadow);
    this.compositeProg.setFloat('uDofEnabled', settings.dofEnabled ? 1 : 0);
    this.compositeProg.setFloat('uDofFocus', settings.dofFocus);
    this.compositeProg.setFloat('uDofAperture', settings.dofAperture);
    this.compositeProg.setFloat('uNear', near);
    this.compositeProg.setFloat('uFar', far);
    this.compositeProg.setFloat('uFxaa', settings.fxaaEnabled ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  dispose(): void {
    this.pbrProg.dispose();
    this.shadowProg.dispose();
    this.waterProg.dispose();
    this.skyProg.dispose();
    this.mountainProg.dispose();
    this.godrayProg.dispose();
    this.pointsProg.dispose();
    this.hbaoProg.dispose();
    this.bloomExtractProg.dispose();
    this.blurProg.dispose();
    this.compositeProg.dispose();
    this.shadowRT.dispose();
    this.planarRT.dispose();
    this.sceneRT.dispose();
    this.aoRT.dispose();
    this.bloomRT1.dispose();
    this.bloomRT2.dispose();
    this.gl.deleteVertexArray(this.emptyVAO);
    this.ctx.dispose();
  }
}
