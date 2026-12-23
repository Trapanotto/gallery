import * as THREE from 'three';

/**
 * Maps an axis-aligned stone body in metres instead of per face, so slabs keep
 * their size on a 44 m plaza and on a 60 cm step alike.
 */
export function mapInMetres(material: THREE.MeshStandardMaterial, metres: number): void {
  material.userData.metres = metres;
}

/**
 * Lets everything standing outdoors collect snow on its upper faces.
 * `uSnow` is the uniform shared with the landscape; the museum's covered zone stays bare.
 */
export function weatherExterior(root: THREE.Object3D, uSnow: THREE.IUniform<number>, noise: THREE.Texture): void {
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    for (const material of Array.isArray(o.material) ? o.material : [o.material]) {
      if (!(material instanceof THREE.MeshStandardMaterial) || material.transparent || material.userData.weathered) continue;
      material.userData.weathered = true;
      const metres = Number(material.userData.metres ?? 0);
      const before = material.onBeforeCompile.bind(material);
      const key = material.customProgramCacheKey();
      material.onBeforeCompile = (shader, renderer) => {
        before(shader, renderer);
        Object.assign(shader.uniforms, { uSnow, tSnowNoise: { value: noise } });
        shader.vertexShader = `varying vec3 vSnowPos;\n${shader.vertexShader}`.replace('#include <project_vertex>', `#include <project_vertex>
          #ifdef USE_INSTANCING
            mat4 snowM = modelMatrix * instanceMatrix;
          #else
            mat4 snowM = modelMatrix;
          #endif
          vSnowPos = ( snowM * vec4( transformed, 1.0 ) ).xyz;
          ${metres ? `vec3 faceN = abs( mat3( snowM ) * normal );
          vec2 metreUv = ( faceN.y > max( faceN.x, faceN.z ) ? vSnowPos.xz : faceN.x > faceN.z ? vSnowPos.zy : vSnowPos.xy ) / ${metres.toFixed(3)};
          #ifdef USE_MAP
            vMapUv = metreUv;
          #endif
          #ifdef USE_NORMALMAP
            vNormalMapUv = metreUv;
          #endif
          #ifdef USE_ROUGHNESSMAP
            vRoughnessMapUv = metreUv;
          #endif` : ''}`);
        shader.fragmentShader = `uniform float uSnow; uniform sampler2D tSnowNoise; varying vec3 vSnowPos;\n${shader.fragmentShader}`.replace('#include <lights_physical_fragment>', `
          if ( uSnow > 0.0 ) {
            float up = dot( normal, normalize( ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz ) );
            float n = texture2D( tSnowNoise, vSnowPos.xz * 0.23 ).r * 0.6 + texture2D( tSnowNoise, vSnowPos.xz * 1.1 ).g * 0.4;
            float open = max( smoothstep( 27.4, 28.4, vSnowPos.z + n ), max( smoothstep( 37.3, 38.3, -vSnowPos.z + n ), smoothstep( 10.4, 10.9, vSnowPos.y ) ) );
            // Visitors keep a trodden path through the forecourt
            float path = ( 1.0 - smoothstep( 1.4, 3.6, abs( vSnowPos.x ) + ( n - 0.5 ) * 5.0 ) ) * step( vSnowPos.y, 0.4 ) * step( 0.0, vSnowPos.z );
            float snow = uSnow * open * smoothstep( 0.35, 0.75, up + ( n - 0.5 ) * 0.5 ) * ( 1.0 - path * smoothstep( 0.30, 0.55, n ) * 0.9 );
            diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.80, 0.83, 0.88 ) * ( 0.88 + 0.2 * n ), snow );
            roughnessFactor = mix( roughnessFactor, 0.92, snow );
            metalnessFactor *= 1.0 - snow;
            normal = normalize( mix( normal, nonPerturbedNormal, snow * 0.8 ) );
          }
          #include <lights_physical_fragment>`);
      };
      material.customProgramCacheKey = () => `${key}|snow${metres}`;
      material.needsUpdate = true;
    }
  });
}
