import * as THREE from 'three';

/**
 * three.js looks a material's program up again whenever it alternates between plain and
 * instanced meshes, and draws see-through double-sided surfaces twice while marking the
 * material as changed each time. Both happened dozens of times per frame.
 */
type Variant = 'plain' | 'instanced' | 'tinted';
const variants = new WeakMap<THREE.Material, Map<Variant, THREE.Material>>();

function variantFor(material: THREE.Material, kind: Variant): THREE.Material {
  let known = variants.get(material);
  if (!known) variants.set(material, known = new Map([[kind, material]]));
  let own = known.get(kind);
  if (!own) {
    // Inherits every property, so later changes to the original (mood, weather) carry over
    own = Object.create(material, { id: { value: (new THREE.Material() as THREE.Material & { id: number }).id }, uuid: { value: THREE.MathUtils.generateUUID() } }) as THREE.Material;
    known.set(kind, own);
    variants.set(own, known);
  }
  return own;
}

export function tidyMaterials(root: THREE.Object3D): void {
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const kind: Variant = o instanceof THREE.InstancedMesh ? (o.instanceColor ? 'tinted' : 'instanced') : 'plain';
    const tidy = (m: THREE.Material) => {
      if (m.transparent && m.side === THREE.DoubleSide) m.forceSinglePass = true;
      return variantFor(m, kind);
    };
    o.material = Array.isArray(o.material) ? o.material.map(tidy) : tidy(o.material);
  });
}
