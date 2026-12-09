// 技や変身の見た目（光の輪・ビーム・弾・クレスト）
import * as THREE from 'three';
import { createHenshin } from './henshin.js';

// data を渡すと変身演出（henshin）も使える。opts.sound は音（4-10 でつなぐ）
export function createEffects(scene, data = null, opts = {}) {
  const list = [];
  const hs = data ? createHenshin(scene, data, opts) : null;
  const basic = (color, opacity = 0.8) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide });

  function add(mesh, life, onUpdate) {
    scene.add(mesh);
    list.push({ mesh, life, max: life, onUpdate });
    return mesh;
  }

  return {
    // 地面に広がる輪（範囲攻撃・着地の爆発）
    ring(x, z, radius, color, life = 0.45) {
      const m = new THREE.Mesh(new THREE.RingGeometry(0.2, 1, 40), basic(color, 0.85));
      m.rotation.x = -Math.PI / 2;
      m.position.set(x, 0.15, z);
      add(m, life, (e, k) => { m.scale.setScalar(radius * (0.3 + 0.7 * k)); m.material.opacity = 0.85 * (1 - k); });
    },
    // 予告の輪（遅れて当たる技）
    warn(x, z, radius, color, life) {
      const m = new THREE.Mesh(new THREE.CircleGeometry(radius, 40), basic(color, 0.25));
      m.rotation.x = -Math.PI / 2;
      m.position.set(x, 0.12, z);
      add(m, life, (e, k) => { m.material.opacity = 0.15 + 0.25 * Math.abs(Math.sin(k * 12)); });
    },
    // 前方への斬撃（扇形）
    slash(x, y, z, facing, range, angleDeg, color) {
      const a = (angleDeg * Math.PI) / 180;
      const m = new THREE.Mesh(new THREE.CircleGeometry(range, 24, -a / 2, a), basic(color, 0.7));
      m.rotation.x = -Math.PI / 2;
      m.rotation.z = facing - Math.PI / 2;
      m.position.set(x, y + 1, z);
      add(m, 0.2, (e, k) => { m.material.opacity = 0.7 * (1 - k); });
    },
    // まっすぐ伸びるビーム
    beam(x, z, facing, range, width, color) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(width, width * 0.6, range), basic(color, 0.75));
      m.position.set(x + Math.sin(facing) * range / 2, 1.2, z + Math.cos(facing) * range / 2);
      m.rotation.y = facing;
      add(m, 0.4, (e, k) => { m.material.opacity = 0.75 * (1 - k); m.scale.x = m.scale.y = 1 - 0.6 * k; });
    },
    // 弾
    bullet(color, size = 0.25) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(size, 8, 6), new THREE.MeshBasicMaterial({ color }));
      scene.add(m);
      return m;
    },
    // 変身のライダークレスト（輪が体の前に現れて重なる）
    crest(target, color, life) {
      const g = new THREE.Group();
      const ring = new THREE.Mesh(new THREE.TorusGeometry(1.1, 0.08, 8, 40), new THREE.MeshBasicMaterial({ color }));
      const emblem = new THREE.Mesh(new THREE.CircleGeometry(0.9, 6), basic(color, 0.35));
      g.add(ring, emblem);
      add(g, life, (e, k) => {
        const f = target.facing;
        const d = 1.6 * (1 - Math.min(1, Math.max(0, (k - 0.55) / 0.35)));
        g.position.set(target.pos.x + Math.sin(f) * d, target.pos.y + 1.1, target.pos.z + Math.cos(f) * d);
        g.rotation.y = f;
        ring.rotation.z += 0.1;
        g.scale.setScalar(k < 0.2 ? k / 0.2 : 1);
      });
    },
    // 召喚獣の全身が現れて体に重なる（究極形態・完全体）。大きな半透明の形が背後から近づき、縮みながら体に入る
    beast(target, color, life) {
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.IcosahedronGeometry(1.6, 1), basic(color, 0.3));
      body.scale.set(1, 1.5, 0.8);
      const head = new THREE.Mesh(new THREE.OctahedronGeometry(0.8), basic(color, 0.35));
      head.position.y = 2.6;
      const wingL = new THREE.Mesh(new THREE.ConeGeometry(1.4, 4, 3), basic(color, 0.22));
      wingL.position.set(1.9, 1, 0); wingL.rotation.z = -1.1;
      const wingR = wingL.clone(); wingR.position.x = -1.9; wingR.rotation.z = 1.1;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(2.4, 0.07, 8, 48), new THREE.MeshBasicMaterial({ color }));
      ring.rotation.x = Math.PI / 2;
      g.add(body, head, wingL, wingR, ring);
      const mats = [body, head, wingL, wingR].map(m => m.material);
      add(g, life, (e, k) => {
        const fa = target.facing ?? 0;
        const back = 2.5 * (1 - Math.min(1, k / 0.6)); // 背後から重なる
        g.position.set(target.pos.x - Math.sin(fa) * back, target.pos.y + 1 + (1 - k) * 0.8, target.pos.z - Math.cos(fa) * back);
        g.rotation.y = fa;
        const s = k < 0.15 ? k / 0.15 * 1.6 : 1.6 - 0.9 * Math.max(0, (k - 0.6) / 0.4);
        g.scale.setScalar(s);
        ring.rotation.z += 0.08;
        const fade = k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3;
        mats.forEach((m, i) => { m.opacity = (i === 0 ? 0.3 : 0.25) * fade; });
      });
    },
    // 光の柱（変身完了・進化）
    pillar(x, y, z, color) {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 6, 20, 1, true), basic(color, 0.6));
      m.position.set(x, y + 3, z);
      add(m, 0.6, (e, k) => { m.material.opacity = 0.6 * (1 - k); m.scale.x = m.scale.z = 1 + k; });
    },
    // 変身・フォームチェンジ・進化・必殺技の演出（render/henshin.js）
    henshin(target, info) { hs?.play(target, info); },
    henshinActive: () => hs?.active ?? 0,
    update(dt) {
      hs?.update(dt);
      for (let i = list.length - 1; i >= 0; i--) {
        const e = list[i];
        e.life -= dt;
        const k = 1 - Math.max(0, e.life) / e.max;
        e.onUpdate?.(e, k);
        if (e.life <= 0) { scene.remove(e.mesh); list.splice(i, 1); }
      }
    },
    remove(mesh) { scene.remove(mesh); }
  };
}
