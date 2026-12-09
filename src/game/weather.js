// 天気の動き（ホストだけ）：雷雨の落雷（予告の輪 → 落雷）。明るさ・霧・空の色は match.js の applyWeather
import * as THREE from 'three';
import { dealHit, schedule } from './combat.js';

export function createWeather(W) {
  const w = W.weather;
  const L = w?.lightning;
  let timer = L ? L.interval : Infinity;
  // 落雷そのもの（ダメージの出どころ）
  const bolt = { name: '落雷', team: 'weather', isWeather: true, alive: true, pos: new THREE.Vector3(), facing: 0 };

  function update(dt) {
    if (!L || W.mode !== 'battle') return;
    timer -= dt;
    if (timer > 0) return;
    timer = L.interval * (0.7 + W.rng.next() * 0.6);
    // 生きているキャラクターのそばに落ちる
    const alive = W.fighters.filter(f => f.alive);
    if (!alive.length) return;
    const t = W.rng.pick(alive);
    const a = W.rng.next() * Math.PI * 2, r = W.rng.next() * 6;
    const x = t.pos.x + Math.sin(a) * r, z = t.pos.z + Math.cos(a) * r;
    W.effects.warn(x, z, L.radius, 0xfff59d, L.warn);
    schedule(W, L.warn, () => {
      bolt.pos.set(x, 0, z);
      W.effects.pillar(x, 0, z, 0xfffde7);
      W.effects.ring(x, z, L.radius, 0xffff8d, 0.4);
      for (const f of W.fighters) {
        if (f.alive && Math.hypot(f.pos.x - x, f.pos.z - z) <= L.radius + f.radius) dealHit(W, bolt, f, { damage: L.damage, stun: 0.3, knock: 2 });
      }
    });
  }
  return { update };
}
