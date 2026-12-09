// 頭の上の小さなHPバー（いつもカメラの方を向く）
import * as THREE from 'three';

export function createBar(width = 1.1) {
  const group = new THREE.Group();
  const bg = new THREE.Mesh(new THREE.PlaneGeometry(width + 0.08, 0.2),
    new THREE.MeshBasicMaterial({ color: 0x111111, transparent: true, opacity: 0.75, depthTest: false }));
  const fillGeo = new THREE.PlaneGeometry(width, 0.12);
  fillGeo.translate(width / 2, 0, 0);
  const fillMat = new THREE.MeshBasicMaterial({ color: 0x4caf50, depthTest: false });
  const fill = new THREE.Mesh(fillGeo, fillMat);
  fill.position.set(-width / 2, 0, 0.01);
  bg.renderOrder = 20; fill.renderOrder = 21;
  group.add(bg, fill);
  let lastColor = -1;

  return {
    group,
    set(ratio, color, x, y, z, camera) {
      group.position.set(x, y, z);
      group.quaternion.copy(camera.quaternion);
      fill.scale.x = Math.max(0.001, Math.min(1, ratio));
      if (color !== lastColor) { fillMat.color.setHex(color); lastColor = color; }
    }
  };
}
