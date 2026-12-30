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

export function entranceShaders(scene: THREE.Scene) {
  const entrance = new ShaderBatch();
  const later: THREE.Object3D[] = [];
  function collect(object: THREE.Object3D, visible: boolean) {
    visible = visible && object.visible;
    if (object instanceof THREE.Mesh || object instanceof THREE.Points ||
        object instanceof THREE.Line || object instanceof THREE.Sprite) {
      (visible ? entrance.objects : later).push(object);
    }
    for (const child of object.children) collect(child, visible);
  }
  collect(scene, true);
  return { entrance, later };
}
