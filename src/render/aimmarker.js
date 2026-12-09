// 投げる武器の落ちる所の印（自分の画面だけ）。山なりの投げる武器を持っているときに出す
import * as THREE from 'three';
import { groundHeightAt } from '../core/physics.js';
import { throwDistance } from '../core/rules.js';

export function createAimMarker(scene, balance) {
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.7, 0.95, 28),
    new THREE.MeshBasicMaterial({ color: 0xffeb3b, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false }));
  ring.rotation.x = -Math.PI / 2;
  ring.visible = false;
  scene.add(ring);
  // f：自分、ctrl：今フレームの操作、boxes：建物
  function update(f, ctrl, boxes) {
    const w = f?.alive ? f.weapon?.() : null;
    if (!w || w.kind !== 'throw' || !w.gravity || !(w.count > 0) || typeof ctrl?.aimPitch !== 'number') { ring.visible = false; return; }
    const d = throwDistance(ctrl.aimPitch, w.range, balance.throwAim);
    const x = f.pos.x + Math.sin(ctrl.faceYaw) * d, z = f.pos.z + Math.cos(ctrl.faceYaw) * d;
    ring.position.set(x, groundHeightAt(x, z, 100, boxes) + 0.08, z);
    const r = w.explode ?? w.blindRadius ?? 1;
    ring.scale.setScalar(Math.max(1, r * 0.9));
    ring.visible = true;
  }
  return { update, dispose: () => scene.remove(ring) };
}
