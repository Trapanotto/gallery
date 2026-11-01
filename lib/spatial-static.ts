import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Dequantize normalized integer and interleaved attributes before applying a
// node transform. Baking world coordinates into their original typed arrays
// wraps the values and scatters the quantized Blender geometry.
function toFloatAttribute(
  attribute: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
): THREE.BufferAttribute {
  if (
    attribute instanceof THREE.BufferAttribute &&
    attribute.array instanceof Float32Array &&
    !attribute.normalized
  ) return attribute.clone();
  const flat = new Float32Array(attribute.count * attribute.itemSize);
  for (let i = 0; i < attribute.count; i++)
    for (let k = 0; k < attribute.itemSize; k++)
      flat[i * attribute.itemSize + k] = attribute.getComponent(i, k);
  return new THREE.BufferAttribute(flat, attribute.itemSize, false);
}

function dequantize(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry();
  for (const name of Object.keys(geometry.attributes))
    out.setAttribute(name, toFloatAttribute(geometry.attributes[name]));
  if (geometry.index) out.setIndex(geometry.index.clone());
  const morphs = geometry.morphAttributes as Record<
    string, (THREE.BufferAttribute | THREE.InterleavedBufferAttribute)[]
  >;
  const outMorphs = out.morphAttributes as typeof morphs;
  for (const name of Object.keys(morphs))
    outMorphs[name] = morphs[name].map(toFloatAttribute);
  out.morphTargetsRelative = geometry.morphTargetsRelative;
  return out;
}

// Keep batching local so each camera (including the reflection camera) can
// reject offscreen sections independently. Never toggle mesh visibility here:
// an offscreen object can still cast a visible shadow or appear in a reflection.
export function mergeSpatialStatic(root: THREE.Group) {
  root.updateMatrixWorld(true);
  const inverse = root.matrixWorld.clone().invert();
  const buckets = new Map<string, { material: THREE.Material; geometries: THREE.BufferGeometry[] }>();
  const center = new THREE.Vector3();
  const meshes: THREE.Mesh[] = [];
  root.traverse(object => {
    if (!(object instanceof THREE.Mesh) || Array.isArray(object.material)) return;
    const geometry = dequantize(object.geometry).applyMatrix4(inverse.clone().multiply(object.matrixWorld));
    geometry.computeBoundingBox();
    geometry.boundingBox!.getCenter(center);
    const cell = [center.x, center.y, center.z].map(value => Math.floor(value / 8)).join(':');
    const signature = Object.keys(geometry.attributes).sort()
      .map(name => `${name}:${geometry.attributes[name].itemSize}`).join('|');
    const key = object.material.uuid + ':' + cell + ':' + signature + Boolean(geometry.index);
    if (!buckets.has(key)) buckets.set(key, { material: object.material, geometries: [] });
    buckets.get(key)!.geometries.push(geometry);
    meshes.push(object);
  });
  meshes.forEach(mesh => mesh.removeFromParent());
  buckets.forEach(({ material, geometries }, key) => {
    const merged = mergeGeometries(geometries, false);
    // Keep all geometry even if an unexpected attribute prevents batching.
    const outputs = merged ? [merged] : geometries;
    outputs.forEach(geometry => {
      geometry.computeBoundingBox();
      geometry.computeBoundingSphere();
      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = 'Spatial batch ' + key;
      mesh.frustumCulled = true;
      root.add(mesh);
    });
    if (merged) geometries.forEach(geometry => geometry.dispose());
  });
}
