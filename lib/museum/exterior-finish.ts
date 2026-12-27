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
${metres ? `          {
            // Splash and algae at the foot, runs of rain below the copings, a dark line where the lake stands
            vec3 upV = normalize( ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz );
            float upright = 1.0 - smoothstep( 0.2, 0.6, abs( dot( nonPerturbedNormal, upV ) ) );
            float at = vSnowPos.x + vSnowPos.z;
            float broad = texture2D( tSnowNoise, vec2( at * 0.11, vSnowPos.y * 0.09 ) ).r;
            // Each run has its own length and strength; most of the wall has none
            float runs = texture2D( tSnowNoise, vec2( at * 0.47, vSnowPos.y * 0.016 ) ).g * ( 0.55 + 0.9 * texture2D( tSnowNoise, vec2( at * 0.061, 0.37 + vSnowPos.y * 0.03 ) ).r );
            float fine = texture2D( tSnowNoise, vec2( at, vSnowPos.y ) * 0.9 ).b;
            float foot = ( 1.0 - smoothstep( -1.15, -0.15 + broad * 1.5, vSnowPos.y + ( fine - 0.5 ) * 0.5 ) ) * upright;
            diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 0.60, 0.62, 0.52 ), foot * 0.85 );
            float high = smoothstep( 6.0, 11.4, vSnowPos.y );
            diffuseColor.rgb *= 1.0 - upright * smoothstep( 0.52, 0.80, runs ) * ( 0.06 + 0.20 * high );
            diffuseColor.rgb *= mix( 0.90, 1.08, broad );
            float wet = ( 1.0 - smoothstep( -1.48, -1.38, vSnowPos.y + ( fine - 0.5 ) * 0.14 ) ) * upright;
            diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * vec3( 0.34, 0.40, 0.30 ), wet );
            roughnessFactor = mix( roughnessFactor, 0.35, wet );
          }
` : ''}          if ( uSnow > 0.0 ) {
            float up = dot( normal, normalize( ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz ) );
            float n = texture2D( tSnowNoise, vSnowPos.xz * 0.23 ).r * 0.6 + texture2D( tSnowNoise, vSnowPos.xz * 1.1 ).g * 0.4;
            float open = max( smoothstep( 27.4, 28.4, vSnowPos.z + n ), max( smoothstep( 37.3, 38.3, -vSnowPos.z + n ), smoothstep( 10.4, 10.9, vSnowPos.y ) ) );
            // Keep the covered Seecafé kiosk interior, counter, and hot espresso free of snow
            open *= 1.0 - step( vSnowPos.y, 2.38 ) * smoothstep( 2.05, 1.82, abs( vSnowPos.x - 13.9 ) ) * smoothstep( 1.25, 1.02, abs( vSnowPos.z + 39.08 ) );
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
