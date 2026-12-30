import * as THREE from 'three';

// WebGLRenderer.compile visits every descendant, including hidden rooms. A flat
// selection visits only its own drawables, without reparenting them or gathering
// their lights twice. The full scene remains the renderer's lighting target.
export class ShaderBatch extends THREE.Group {
  readonly objects: THREE.Object3D[] = [];

  override traverse(visit: (object: THREE.Object3D) => void) {
    for (const object of this.objects) visit(object);
  }
}

export function entranceShaders(scene: THREE.Scene, camera?: THREE.Camera) {
  // The first camera faces the hall. Leave the geometry behind it for later.
  const view = camera && new THREE.Frustum().setFromProjectionMatrix(
    new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
  );
  const entrance = new ShaderBatch();
  const later: THREE.Object3D[] = [];
  function collect(object: THREE.Object3D, visible: boolean) {
    visible = visible && object.visible;
    if (object instanceof THREE.Mesh || object instanceof THREE.Points ||
        object instanceof THREE.Line || object instanceof THREE.Sprite) {
      const needed = visible && (!view || !object.frustumCulled ||
        (object instanceof THREE.Sprite ? view.intersectsSprite(object) : view.intersectsObject(object)));
      (needed ? entrance.objects : later).push(object);
    }
    for (const child of object.children) collect(child, visible);
  }
  collect(scene, true);
  return { entrance, later };
}
