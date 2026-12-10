// トゥーン調の見た目をつくる道具
import * as THREE from 'three';

let gradient = null;
function gradientMap() {
  if (gradient) return gradient;
  const data = new Uint8Array([90, 90, 90, 255, 170, 170, 170, 255, 255, 255, 255, 255]);
  gradient = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat);
  gradient.minFilter = THREE.NearestFilter;
  gradient.magFilter = THREE.NearestFilter;
  gradient.needsUpdate = true;
  return gradient;
}

export function toon(color, opts = {}) {
  return new THREE.MeshToonMaterial({ color, gradientMap: gradientMap(), ...opts });
}

// 裏返した少し大きいメッシュで輪郭線を描く（キャラクター用）
const outlineMat = new THREE.MeshBasicMaterial({ color: 0x111111, side: THREE.BackSide });
// 画質「低」では全部の輪郭線をまとめて消す（同じマテリアルを使っているので、描く数も減る）
export function setOutlines(on) { outlineMat.visible = on; }
export function withOutline(mesh, thickness = 0.06) {
  const o = new THREE.Mesh(mesh.geometry, outlineMat);
  o.scale.setScalar(1 + thickness);
  mesh.add(o);
  return mesh;
}

// 箱の角に線を引く（建物用。軽い）
const edgeMat = new THREE.LineBasicMaterial({ color: 0x1b1f2a });
export function boxWithEdges(w, h, d, color) {
  const geo = new THREE.BoxGeometry(w, h, d);
  const mesh = new THREE.Mesh(geo, toon(color));
  mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), edgeMat));
  return mesh;
}
