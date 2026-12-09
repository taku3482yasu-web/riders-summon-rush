// 安全エリア（時間がたつと小さくなる。外にいるとダメージ）
import * as THREE from 'three';

export function createZone(W, { short = false } = {}) {
  const z = W.balance.zone;
  const k = short ? 0.5 : 1;
  const stages = z.stages.map(s => ({ ...s, at: s.at * k, shrink: s.shrink * k }));
  const warnBefore = z.warnBefore * k;
  const center = { x: W.rng.range(-35, 35), z: W.rng.range(-20, 20) };

  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 60, 64, 1, true),
    new THREE.MeshBasicMaterial({ color: 0x40c4ff, transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false }));
  mesh.position.set(center.x, 30, center.z);
  W.scene.add(mesh);

  const warned = new Set(), started = new Set();
  let tick = 0;

  function radiusAt(t) {
    let r = z.startRadius;
    for (const s of stages) {
      if (t < s.at) break;
      const p = Math.min(1, (t - s.at) / s.shrink);
      r = r + (s.radius - r) * p;
      if (p < 1) break;
    }
    return r;
  }
  function dpsAt(t) {
    let d = 1;
    for (const s of stages) if (t >= s.at) d = s.dps;
    return d;
  }
  function next(t) { return stages.find(s => t < s.at + s.shrink) ?? null; }

  const state = { center, radius: z.startRadius, next: null, dps: 1 };

  function update(dt, elapsed) {
    state.radius = radiusAt(elapsed);
    state.dps = dpsAt(elapsed);
    state.next = next(elapsed);
    mesh.scale.set(state.radius, 1, state.radius);

    for (const [i, s] of stages.entries()) {
      if (!warned.has(i) && elapsed >= s.at - warnBefore) { warned.add(i); W.hud?.notice(`まもなく安全エリアが縮む（あと${Math.round(warnBefore)}秒）`); }
      if (!started.has(i) && elapsed >= s.at) { started.add(i); W.hud?.notice('安全エリアが縮みはじめた！'); }
    }

    tick -= dt;
    if (tick <= 0) {
      tick = 0.5;
      for (const f of W.fighters) {
        if (!f.alive || inside(f.pos.x, f.pos.z)) continue;
        f.takeHit({ damage: state.dps * 0.5, from: null, zone: true });
      }
    }
  }
  const inside = (x, zz, margin = 0) => Math.hypot(x - center.x, zz - center.z) <= state.radius - margin;
  const dispose = () => W.scene.remove(mesh);

  return { state, update, inside, dispose, stages };
}
