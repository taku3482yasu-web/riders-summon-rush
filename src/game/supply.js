// 補給投下（items.supplyDrop）：決まった時間に空から箱が落ちてくる。予告は warn 秒前。中身はエピック count 個
import * as THREE from 'three';
import { toon } from '../render/toon.js';

export function createSupply(W) {
  const cfg = W.data.items.supplyDrop;
  let plan = [];
  let crates = [];

  function setup() {
    plan = W.mode === 'battle' && cfg ? cfg.times.map(at => ({ at, warned: false, done: false })) : [];
  }

  // 落ちる場所：安全地帯の中（なければランダムなエリア）
  function spot() {
    const z = W.zone?.state;
    if (z?.center) {
      const r = Math.max(4, (z.next?.radius ?? z.radius ?? 30) * 0.6);
      const p = W.items.freeSpot(W.rng, z.center.x - r, z.center.z - r, z.center.x + r, z.center.z + r);
      if (Math.abs(p.x) < W.stage.halfW - 4 && Math.abs(p.z) < W.stage.halfD - 4) return p;
    }
    const a = W.rng.pick(W.stage.areaRects);
    return W.items.freeSpot(W.rng, a.x0 + 10, a.z0 + 10, a.x1 - 10, a.z1 - 10);
  }

  function warn(p) {
    p.warned = true;
    p.spot = spot();
    W.dropWarn = { x: p.spot.x, z: p.spot.z };
    W.netDropWarn?.(W.dropWarn);
    W.announce(`補給物資が投下される！（${cfg.warn}秒後・ミニマップの■）`);
  }

  function land(p) {
    p.done = true;
    const { x, z } = p.spot;
    const mesh = new THREE.Group();
    const box = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.2, 1.6), toon(0x546e7a));
    const band = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.2, 1.65), toon(0xab47bc));
    const chute = new THREE.Mesh(new THREE.SphereGeometry(2, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), toon(0xffffff));
    chute.position.y = 4;
    mesh.add(box, band, chute);
    mesh.position.set(x, 30, z);
    W.scene.add(mesh);
    crates.push({ mesh, x, z, t: 0 });
    W.effects.warn(x, z, 2.5, 0xab47bc, 3);
  }

  function open(c) {
    W.scene.remove(c.mesh);
    W.dropWarn = null;
    W.netDropWarn?.(null);
    W.effects.pillar(c.x, 0, c.z, 0xab47bc);
    W.effects.ring(c.x, c.z, 3, 0xab47bc, 0.8);
    const n = cfg.contents?.count ?? 3;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      W.items.drop(W.items.randomEpic(W.rng), c.x + Math.sin(a) * 1.6, c.z + Math.cos(a) * 1.6);
    }
    W.announce('補給物資が届いた！ エピックアイテム！');
  }

  function update(dt) {
    for (const p of plan) {
      if (p.done) continue;
      if (!p.warned && W.elapsed >= p.at - cfg.warn) warn(p);
      if (p.warned && W.elapsed >= p.at - 3) land(p); // 3秒かけて落ちてくる
    }
    for (let i = crates.length - 1; i >= 0; i--) {
      const c = crates[i];
      c.t += dt;
      c.mesh.position.y = Math.max(0.6, 30 - c.t * 10);
      if (c.t >= 3) { open(c); crates.splice(i, 1); }
    }
  }

  // トレーニング：今すぐ目の前に落とす
  function dropNow(x, z) { const p = { spot: { x, z }, done: false }; land(p); }

  return { setup, update, dropNow, get plan() { return plan; } };
}
