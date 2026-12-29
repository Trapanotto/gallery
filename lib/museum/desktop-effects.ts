import type { DepthTexture, PerspectiveCamera, Scene } from 'three';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import type { QualityPreset } from './architecture-spec.ts';
import type { TierProfile } from './device-profile.ts';

/** Only the desktop pipeline uses the separate occlusion and edge passes. */
export function createDesktopEffects(scene: Scene, camera: PerspectiveCamera, depthTexture: DepthTexture) {
  const gtaoPass = new GTAOPass(scene, camera, 2, 2);
  gtaoPass.output = GTAOPass.OUTPUT.Default;
  // Reconstruct normals from the depth already drawn instead of rendering the scene twice.
  gtaoPass.setGBuffer(depthTexture);
  // Half-size AO must read the depth texel it reconstructs from, or tilted planes shade themselves;
  // samples beyond the frame know nothing, and far terrain is finer than the depth buffer.
  gtaoPass.gtaoMaterial.fragmentShader = gtaoPass.gtaoMaterial.fragmentShader
    .replace('float sampleSceneDepth = getDepth(sampleUv);', 'vec2 texels = vec2(textureSize(tDepth, 0));\n sampleUv = (floor(sampleUv * texels) + 0.5) / texels;\n float sampleSceneDepth = any(lessThan(sampleUv, vec2(0.0))) || any(greaterThan(sampleUv, vec2(1.0))) ? 1.0 : getDepth(sampleUv);')
    .replace('void main() {\n\t\t\tfloat depth = getDepth(vUv.xy);', 'void main() {\n\t\t\tvec2 depthSize = vec2(textureSize(tDepth, 0));\n\t\t\tvec2 pUv = (floor(vUv * depthSize) + 0.5) / depthSize;\n\t\t\tfloat depth = getDepth(pUv);')
    .replace('getViewPosition(vUv, depth)', 'getViewPosition(pUv, depth)')
    .replace('getViewNormal(vUv)', 'getViewNormal(pUv)')
    .replaceAll('dot(viewDir, normalize(viewDelta));', 'dot(viewDir, normalize(viewDelta)) - 0.08;')
    .replace('ao = pow(ao, scale);', 'ao = mix(pow(ao, scale), 1.0, smoothstep(25.0, 60.0, -viewPos.z));');
  gtaoPass.blendIntensity = 0.66;
  gtaoPass.updateGtaoMaterial({
    radius: 0.42,
    distanceExponent: 1.8,
    thickness: 0.9,
    scale: 1.15,
    samples: 12,
  });
  gtaoPass.updatePdMaterial({
    lumaPhi: 10,
    depthPhi: 2,
    normalPhi: 3,
    radius: 5,
    rings: 2,
    samples: 8,
  });
  // The raw AO repeats a 5 x 5 noise tile. Averaging exactly one tile removes it without a trace, where the
  // stock eight scattered taps leave a dotted weave; only the plane is compared, so it reads less as well.
  gtaoPass.pdMaterial.fragmentShader = gtaoPass.pdMaterial.fragmentShader.replace(/void main\(\) \{[\s\S]*$/, /* glsl */`void main() {
			float depth = getDepth(vUv);
			if (depth == 1.) { discard; return; }
			vec3 viewNormal = getViewNormal(vUv);
			vec3 viewPos = getViewPosition(vUv, depth);
			float reach = 0.02 - 0.006 * viewPos.z;
			vec3 denoised = vec3(0.);
			float totalWeight = 0.;
			for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
				vec2 sampleUv = vUv + vec2(float(x), float(y)) / resolution;
				float off = abs(dot(viewPos - getViewPosition(sampleUv, getDepth(sampleUv)), viewNormal));
				float w = max(1. - off / reach, x == 0 && y == 0 ? 1. : 0.);
				denoised += w * textureLod(tDiffuse, sampleUv, 0.).rgb;
				totalWeight += w;
			}
			denoised /= totalWeight;
			gl_FragColor = FRAGMENT_OUTPUT;
		}`);
  gtaoPass.pdMaterial.needsUpdate = true;

  const smaaPass = new SMAAPass();
  return {
    gtaoPass,
    smaaPass,
    configure(preset: QualityPreset, profile: TierProfile) {
      gtaoPass.enabled = profile.gtaoEnabled;
      if (gtaoPass.enabled) {
        gtaoPass.blendIntensity = preset === 'ultra' ? 0.72 : preset === 'high' ? 0.66 : 0.52;
        gtaoPass.updateGtaoMaterial({ samples: profile.gtaoSamples });
      }
      smaaPass.enabled = profile.smaaEnabled && preset !== 'mobile';
    },
    resize(width: number, height: number, scale: number) {
      gtaoPass.setSize(
        gtaoPass.enabled ? Math.max(2, Math.floor(width * scale)) : 2,
        gtaoPass.enabled ? Math.max(2, Math.floor(height * scale)) : 2,
      );
      smaaPass.setSize(smaaPass.enabled ? width : 2, smaaPass.enabled ? height : 2);
    },
    showAmbientOcclusion(on: boolean) {
      gtaoPass.output = on ? GTAOPass.OUTPUT.Denoise : GTAOPass.OUTPUT.Default;
    },
    dispose() {
      gtaoPass.dispose();
      smaaPass.dispose();
    },
  };
}
