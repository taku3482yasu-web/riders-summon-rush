// ボスの見た目（簡単な形を大きく組み合わせる。3D生成AIのモデルは後で差し替え）
//   メガロゴーレム＝四角い岩の巨人（背中にコア）、ガンクツオウ＝大きな爪のモグラ、コダイオロチ＝長い首3本の大蛇
// look（def.id で分ける）は見た目の飾りだけ。動きの計算は game/boss.js
import * as THREE from 'three';
import { toon, withOutline } from './toon.js';

const hex = (c) => (typeof c === 'string' ? parseInt(c.replace('#', ''), 16) : c);
const ol = (m) => withOutline(m, 0.03);

// 長い首の頭の置き場所（体から見た向きと距離）。当たり判定の位置も game/boss.js でこれを使う
export const HEAD_LAYOUT = [{ angle: -0.55, dist: 5.5, y: 6 }, { angle: 0, dist: 6.5, y: 7 }, { angle: 0.55, dist: 5.5, y: 6 }];

export function createBossModel(def) {
  const root = new THREE.Group();
  const body = new THREE.Group(); // 地中に潜るときに隠す部分
  root.add(body);
  const color = hex(def.color), accent = hex(def.accent);
  const parts = { heads: [], arms: [] };
  let core = null, mound = null, bobY = 0;
  const box = (w, h, d, c) => ol(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), toon(c)));

  if (def.id === 'megalo_golem' || def.id === 'gate_chimera') {
    // 四角い岩の巨人（高さ12m）
    const torso = box(7, 5.5, 4.5, color); torso.position.y = 8;
    const head = box(2.8, 2.4, 2.6, color); head.position.y = 11.6;
    const eye = new THREE.Mesh(new THREE.BoxGeometry(2, 0.35, 0.2), new THREE.MeshBasicMaterial({ color: accent }));
    eye.position.set(0, 11.8, 1.35);
    const hips = box(5, 1.6, 3.5, color); hips.position.y = 4.8;
    for (const sx of [-1, 1]) {
      const leg = box(2, 4.2, 2.4, color); leg.position.set(sx * 1.6, 2.1, 0);
      const arm = new THREE.Group();
      const upper = box(2, 5, 2, color); upper.position.y = -2.5;
      const fist = box(2.8, 2.6, 2.8, color); fist.position.y = -5.6;
      arm.add(upper, fist);
      arm.position.set(sx * 4.6, 10, 0);
      parts.arms.push(arm);
      body.add(leg, arm);
    }
    body.add(torso, head, eye, hips);
    // 背中のコア（弱点。怒り状態で光る）
    core = new THREE.Mesh(new THREE.SphereGeometry(1.1, 16, 12), new THREE.MeshBasicMaterial({ color: 0x8d6e63 }));
    core.position.set(0, def.weakPoint?.height ?? 9, -2.4);
    body.add(core);
    if (def.id === 'gate_chimera') { // 合体ボス：首と尾を足す
      const tail = ol(new THREE.Mesh(new THREE.ConeGeometry(1.2, 8, 8), toon(accent)));
      tail.rotation.x = -Math.PI / 2.4; tail.position.set(0, 4, -5);
      body.add(tail);
    }
  } else if (def.id === 'gankutsuou') {
    // 大きな爪のモグラ（高さ6m）
    const trunk = ol(new THREE.Mesh(new THREE.SphereGeometry(3, 16, 12), toon(color)));
    trunk.scale.set(1, 0.9, 1.3); trunk.position.y = 3;
    const snout = ol(new THREE.Mesh(new THREE.ConeGeometry(1.2, 2.6, 10), toon(0xffab91)));
    snout.rotation.x = Math.PI / 2; snout.position.set(0, 3, 4.6);
    body.add(trunk, snout);
    for (const sx of [-1, 1]) {
      const arm = new THREE.Group();
      const paw = ol(new THREE.Mesh(new THREE.SphereGeometry(1.1, 10, 8), toon(color)));
      arm.add(paw);
      for (let i = -1; i <= 1; i++) {
        const claw = ol(new THREE.Mesh(new THREE.ConeGeometry(0.3, 2.2, 6), toon(0xfff3e0)));
        claw.rotation.x = Math.PI / 2; claw.position.set(i * 0.55, -0.2, 1.6);
        arm.add(claw);
      }
      arm.position.set(sx * 3, 2.2, 2.6);
      parts.arms.push(arm);
      body.add(arm);
    }
    for (const sx of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.25, 8, 6), new THREE.MeshBasicMaterial({ color: accent }));
      eye.position.set(sx * 0.9, 4.4, 3.5);
      body.add(eye);
    }
    // 地中にいるときの土の盛り上がり
    mound = new THREE.Mesh(new THREE.SphereGeometry(3, 14, 8), toon(0x6d4c41));
    mound.scale.set(1, 0.35, 1);
    mound.visible = false;
    root.add(mound);
  } else {
    // 長い首3本の大蛇（高さ8m）
    const trunk = ol(new THREE.Mesh(new THREE.SphereGeometry(4, 16, 12), toon(color)));
    trunk.scale.set(1, 0.7, 1.3); trunk.position.y = 2.8;
    const tail = ol(new THREE.Mesh(new THREE.ConeGeometry(1.8, 10, 10), toon(color)));
    tail.rotation.x = -Math.PI / 2; tail.position.set(0, 1.6, -9);
    body.add(trunk, tail);
    const headColors = [0xff5722, 0x8bc34a, accent];
    HEAD_LAYOUT.forEach((L, i) => {
      const hx = Math.sin(L.angle) * L.dist, hz = Math.cos(L.angle) * L.dist;
      const base = new THREE.Vector3(Math.sin(L.angle) * 2, 4, Math.cos(L.angle) * 2.5);
      const tip = new THREE.Vector3(hx, L.y, hz);
      const len = base.distanceTo(tip);
      const neck = ol(new THREE.Mesh(new THREE.CylinderGeometry(0.7, 1, len, 10), toon(color)));
      neck.position.copy(base).lerp(tip, 0.5);
      neck.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), tip.clone().sub(base).normalize());
      const head = ol(new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.3, 2.6), toon(headColors[i])));
      head.position.copy(tip);
      head.rotation.y = L.angle;
      const g = new THREE.Group();
      g.add(neck, head);
      body.add(g);
      parts.heads.push(g);
    });
  }

  let attackT = 0, hurtT = 0, t = 0;
  const state = { rage: false, underground: false, heads: null, stunned: false };
  return {
    root,
    update(dt, speed = 0) {
      t += dt;
      attackT = Math.max(0, attackT - dt); hurtT = Math.max(0, hurtT - dt);
      bobY = speed > 0.1 ? Math.abs(Math.sin(t * 3)) * 0.4 : 0;
      body.position.y = bobY;
      body.rotation.x = attackT > 0 ? Math.sin((attackT / 0.6) * Math.PI) * 0.25 : 0;
      for (const [i, a] of parts.arms.entries()) a.rotation.x = attackT > 0 ? -Math.sin((attackT / 0.6) * Math.PI) * 1.4 : Math.sin(t * 3 + i * Math.PI) * 0.3 * Math.min(1, speed);
      if (core) { // 怒り状態でコアが光る
        const k = state.rage ? 0.5 + 0.5 * Math.sin(t * 8) : 0;
        core.material.color.setRGB(0.55 + 0.45 * k, 0.43 + 0.3 * k, 0.39 - 0.3 * k);
        core.scale.setScalar(state.rage ? 1.2 : 1);
      }
      if (mound) mound.scale.y = 0.3 + Math.abs(Math.sin(t * 10)) * 0.08;
      body.rotation.z = state.stunned ? Math.sin(t * 12) * 0.05 : 0;
    },
    setState(s) {
      Object.assign(state, s);
      body.visible = !state.underground;
      if (mound) mound.visible = state.underground;
      if (state.heads) parts.heads.forEach((h, i) => { h.visible = state.heads[i] !== false; });
    },
    playAttack() { attackT = 0.6; },
    playHurt() { hurtT = 0.15; }
  };
}
