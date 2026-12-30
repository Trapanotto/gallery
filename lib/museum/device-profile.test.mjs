import test from 'node:test';
import assert from 'node:assert/strict';
import { TIER_PROFILES, QUALITY_ORDER, detectDevicePreset, nextResolutionScale } from './device-profile.ts';

test('detectDevicePreset classifies smartphones & mobile GPUs as mobile', () => {
  assert.equal(
    detectDevicePreset({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile' }),
    'mobile',
  );
  assert.equal(
    detectDevicePreset({ userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 9)' }),
    'mobile',
  );
  assert.equal(
    detectDevicePreset({ isCoarsePointer: true, screenMinDim: 430, gpuRenderer: 'Custom' }),
    'mobile',
  );
  assert.equal(
    detectDevicePreset({ gpuRenderer: 'Qualcomm Adreno (TM) 750' }),
    'mobile',
  );
  assert.equal(
    detectDevicePreset({ gpuRenderer: 'Samsung Xclipse 940' }),
    'mobile',
  );
  assert.equal(
    detectDevicePreset({
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
      isCoarsePointer: true,
      screenMinDim: 1024,
      maxTouchPoints: 5,
    }),
    'mobile',
  );
});

test('low-end laptops use mobile assets even with a large screen', () => {
  assert.equal(detectDevicePreset({ deviceMemory: 4, hardwareConcurrency: 4 }), 'mobile');
  assert.equal(detectDevicePreset({ gpuRenderer: 'ANGLE (Intel, Intel(R) UHD Graphics 620)' }), 'mobile');
});

test('detectDevicePreset classifies mid-range laptops & constrained hardware as standard', () => {
  assert.equal(
    detectDevicePreset({ gpuRenderer: 'ANGLE (Intel, Intel(R) Iris(R) Xe Graphics)', deviceMemory: 8, hardwareConcurrency: 8 }),
    'standard',
  );
  assert.equal(
    detectDevicePreset({ gpuRenderer: 'AMD Radeon Vega 8', deviceMemory: 8, hardwareConcurrency: 8 }),
    'standard',
  );
  assert.equal(
    detectDevicePreset({ gpuRenderer: 'Google SwiftShader', deviceMemory: 16, hardwareConcurrency: 12 }),
    'mobile',
  );
  assert.equal(
    detectDevicePreset({ deviceMemory: 4, hardwareConcurrency: 8 }),
    'standard',
  );
  assert.equal(
    detectDevicePreset({ deviceMemory: 8, hardwareConcurrency: 4 }),
    'standard',
  );
});

test('detectDevicePreset classifies high-end desktop & workstation GPUs as high', () => {
  assert.equal(
    detectDevicePreset({ gpuRenderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3080 Direct3D11)', deviceMemory: 32, hardwareConcurrency: 16 }),
    'high',
  );
  assert.equal(
    detectDevicePreset({ gpuRenderer: 'AMD Radeon RX 7900 XTX' }),
    'high',
  );
  assert.equal(
    detectDevicePreset({ gpuRenderer: 'Apple M3 Pro' }),
    'high',
  );
});

test('TIER_PROFILES budgets scale monotonically across mobile <= standard <= high <= ultra', () => {
  assert.deepEqual(QUALITY_ORDER, ['ultra', 'high', 'standard', 'mobile']);
  const m = TIER_PROFILES.mobile;
  const s = TIER_PROFILES.standard;
  const h = TIER_PROFILES.high;
  const u = TIER_PROFILES.ultra;

  assert.ok(m.maxDpr <= s.maxDpr && s.maxDpr <= h.maxDpr && h.maxDpr <= u.maxDpr);
  assert.ok(m.shadowMapSize <= s.shadowMapSize && s.shadowMapSize <= h.shadowMapSize && h.shadowMapSize <= u.shadowMapSize);
  assert.ok(m.maxAnisotropy <= s.maxAnisotropy && s.maxAnisotropy <= h.maxAnisotropy && h.maxAnisotropy <= u.maxAnisotropy);
  assert.ok(m.maxFullArtTextures <= s.maxFullArtTextures && s.maxFullArtTextures <= h.maxFullArtTextures && h.maxFullArtTextures <= u.maxFullArtTextures);
  assert.ok(m.artFullDist <= s.artFullDist && s.artFullDist <= h.artFullDist && h.artFullDist <= u.artFullDist);
  assert.ok(m.dustRatio <= s.dustRatio && s.dustRatio <= h.dustRatio && h.dustRatio <= u.dustRatio);
  assert.ok(m.weatherRatio <= s.weatherRatio && s.weatherRatio <= h.weatherRatio && h.weatherRatio <= u.weatherRatio);
  // Phones keep the look of the desktop: reflections, small details, glow and clean edges
  assert.equal(m.poolMirrorEnabled, true);
  assert.equal(m.lakeMirrorEnabled, true);
  assert.equal(m.showMicroDecor, true);
  assert.equal(m.gtaoEnabled, false);
  assert.equal(m.bloomEnabled, true);
  assert.equal(m.smaaEnabled, true);
  assert.equal(m.taaEnabled, false);
  assert.equal(m.contactShadowStrength, 0);
  assert.equal(m.atmosphericDepthEnabled, false);
  assert.equal(m.motionBlurStrength, 0);
  assert.equal(m.showPlazaButterflies, false);
  assert.equal(s.taaEnabled, true);
  assert.equal(s.atmosphericDepthEnabled, true);
  assert.equal(h.taaEnabled, true);
  assert.equal(u.taaEnabled, true);
  assert.ok(m.contactShadowStrength <= s.contactShadowStrength && s.contactShadowStrength <= h.contactShadowStrength && h.contactShadowStrength <= u.contactShadowStrength);
  assert.ok(m.motionBlurStrength <= s.motionBlurStrength && s.motionBlurStrength <= h.motionBlurStrength && h.motionBlurStrength <= u.motionBlurStrength);
  assert.equal(s.floorReflections, false);
  assert.equal(s.lakeMirrorEnabled, true);
  assert.equal(s.showMicroDecor, true);
  assert.equal(s.secondaryLights, false);
  assert.ok(m.poolUpdateInterval >= s.poolUpdateInterval && s.poolUpdateInterval >= h.poolUpdateInterval && h.poolUpdateInterval >= u.poolUpdateInterval);
  assert.ok(m.lakeUpdateInterval >= s.lakeUpdateInterval && s.lakeUpdateInterval >= h.lakeUpdateInterval && h.lakeUpdateInterval >= u.lakeUpdateInterval);
  assert.ok(m.smallestDetail >= s.smallestDetail && s.smallestDetail >= h.smallestDetail && h.smallestDetail >= u.smallestDetail);
  assert.equal(h.floorReflections, true);
  assert.equal(h.poolMirrorEnabled, true);
  assert.equal(h.lakeMirrorEnabled, true);
  assert.equal(h.showMicroDecor, true);
  assert.equal(u.poolMirrorEnabled, true);
  assert.equal(u.lakeMirrorEnabled, true);
  assert.equal(u.showMicroDecor, true);
});

test('adaptive resolution holds at 30 Hz on mobile, respects floors and recovers slowly', () => {
  assert.equal(nextResolutionScale('mobile', 1, 30, 0), 1);
  assert.equal(nextResolutionScale('mobile', 1, 20, 0), 0.82);
  assert.equal(nextResolutionScale('mobile', 0.6, 20, 0), 0.58);
  assert.equal(nextResolutionScale('high', 0.7, 20, 0), 0.7);
  assert.equal(nextResolutionScale('mobile', 0.8, 60, 1), 0.8);
  assert.equal(nextResolutionScale('mobile', 0.98, 60, 2), 1);
  assert.ok(nextResolutionScale('standard', 0.7, 60, 2) > 0.7);
});

test('Linux Raptor Lake-U and redacted eight-thread renderers use progressive startup', () => {
  const linux = { userAgent: 'X11; Linux x86_64', hardwareConcurrency: 8, deviceMemory: 8 };
  for (const gpuRenderer of ['Mesa Intel(R) Graphics (RPL-U)', 'Intel Raptor Lake-P UHD Graphics']) {
    assert.equal(detectDevicePreset({ ...linux, gpuRenderer }), 'mobile');
  }
  assert.equal(detectDevicePreset(linux), 'standard');
  assert.equal(detectDevicePreset({ ...linux, gpuRenderer: 'NVIDIA RTX 4080' }), 'high');
});
