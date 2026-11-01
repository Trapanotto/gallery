import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';

// One planar capture shared by the entrance and dark-wing stone floors.
export function createStoneReflection(scene:THREE.Scene, root:THREE.Object3D, coarsePointer=false) {
  // Desktop gets a sharper capture while touch devices keep a bounded target
  // that follows the camera every frame for a stable, responsive floor.
  const mirror=new Reflector(new THREE.PlaneGeometry(70,240),{
    textureWidth:coarsePointer?512:1024,
    textureHeight:coarsePointer?384:512,
    multisample:coarsePointer?2:0,
    clipBias:.001
  });
  mirror.rotation.x=-Math.PI/2;mirror.position.set(0,.025,-100);mirror.updateMatrixWorld(true);
  const reflectionTexture=mirror.getRenderTarget().texture;
  reflectionTexture.minFilter=THREE.LinearFilter;
  reflectionTexture.magFilter=THREE.LinearFilter;
  reflectionTexture.generateMipmaps=false;
  const mirrorMaterial=mirror.material as THREE.ShaderMaterial;
  mirror.renderOrder=-100;mirrorMaterial.colorWrite=false;mirrorMaterial.depthWrite=false;
  const reflectionArtwork: THREE.Mesh[]=[];
  if (coarsePointer) {
    root.traverse(object=>{if(object instanceof THREE.Mesh && object.userData.art)reflectionArtwork.push(object);});
  }
  if (reflectionArtwork.length) {
    // Keep artwork in the reflection, but use its already-loaded wall preview
    // instead of sampling the full 1024px map a second time on mobile. The
    // main wall remains on the sharp texture after this callback restores it.
    const renderReflection = mirror.onBeforeRender;
    mirror.onBeforeRender = function(renderer, scene, camera, geometry, material, group) {
      const swapped: {material:THREE.MeshBasicMaterial; map:THREE.Texture}[]=[];
      reflectionArtwork.forEach(object=>{
        if(!object.visible)return;
        const meshMaterial=object.material as THREE.MeshBasicMaterial;
        const preview=object.userData.previewTexture as THREE.Texture|undefined;
        if(preview && meshMaterial.map && meshMaterial.map!==preview){
          swapped.push({material:meshMaterial,map:meshMaterial.map});
          meshMaterial.map=preview;
        }
      });
      try { renderReflection?.call(this, renderer, scene, camera, geometry, material, group); }
      finally { swapped.forEach(({material:meshMaterial,map})=>{meshMaterial.map=map;}); }
    };
  }
  const inverse=mirror.matrixWorld.clone().invert();
  root.traverse(object=>{
    if(!(object instanceof THREE.Mesh))return;
    const material=object.material as THREE.MeshStandardMaterial;
    if(!material.userData.foyerFloor)return;
    material.onBeforeCompile=shader=>{
      shader.uniforms.stoneMirror={value:mirror.getRenderTarget().texture};
      shader.uniforms.stoneMatrix=mirrorMaterial.uniforms.textureMatrix;
      shader.uniforms.stoneInverse={value:inverse};
      shader.vertexShader='uniform mat4 stoneMatrix; uniform mat4 stoneInverse; varying vec4 stoneUV;\n'+shader.vertexShader;
      shader.vertexShader=shader.vertexShader.replace('#include <project_vertex>','#include <project_vertex>\nstoneUV=stoneMatrix*stoneInverse*modelMatrix*vec4(transformed,1.0);');
      shader.fragmentShader='uniform sampler2D stoneMirror; varying vec4 stoneUV;\n'+shader.fragmentShader;
      // Keep the room reflection, but soften oversized ceiling-light highlights.
      shader.fragmentShader=shader.fragmentShader.replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directSpecular *= 0.06; reflectedLight.indirectSpecular *= 0.08;');
      shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`#include <opaque_fragment>
        vec2 uv=stoneUV.xy/stoneUV.w;
        vec3 reflected=texture2D(stoneMirror,uv).rgb;
        float reflectionEdge=smoothstep(0.0,0.045,min(min(uv.x,1.0-uv.x),min(uv.y,1.0-uv.y)));
        float grazing=pow(1.0-clamp(abs(dot(normal,normalize(vViewPosition))),0.0,1.0),2.0);
        gl_FragColor.rgb=mix(gl_FragColor.rgb,reflected,(0.10+grazing*0.09)*reflectionEdge);
      `);
    };
    material.customProgramCacheKey=()=> 'stone-planar-v3';material.needsUpdate=true;
  });
  scene.add(mirror);
  return {mirror,invalidate:()=>{},dispose:()=>{mirror.dispose();mirror.geometry.dispose();scene.remove(mirror);}};
}
