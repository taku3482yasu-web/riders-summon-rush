// 地面に落ちているアイテム（カプセル・武器・装着武器・サポートアイテム）
import * as THREE from 'three';
import { toon } from '../render/toon.js';
import { insideAnyBox } from '../core/physics.js';
import { capsuleForms } from '../core/rules.js';

const hex = (c) => (typeof c === 'string' ? parseInt(c.replace('#', ''), 16) : c);

export function createItems(W) {
  const { data } = W;
  const list = [];
  let nextId = 1;
  const grades = data.items.grades;

  // ── アイテムを作る ──
  const makeCapsule = (rider, form) => ({
    type: 'capsule', riderId: rider.id, formId: form.id, name: `${form.name}カプセル`,
    grade: form.tier === 'enhanced' ? 'rare' : 'normal', color: rider.color, formColor: form.look.color
  });
  const makeArmament = (rider) => {
    const form = rider.forms.find(x => x.tier === 'enhanced');
    return { type: 'armament', riderId: rider.id, formId: form.id, name: form.weapon, grade: 'epic', kind: 'melee', color: form.look.accent, ...data.items.armament };
  };
  const makeWeapon = (def, grade = 'normal') => ({ ...def, type: 'weapon', grade, color: grades[grade].color });
  const makeSupport = (def) => ({ ...def, type: 'support' });
  // エピックのアイテム（ボスを倒したときに周りに出る）：エピックの武器・装着武器・エピックのサポート
  function randomEpic(rng) {
    const r = rng.next();
    const epicSup = data.items.supports.filter(s => s.grade === 'epic');
    if (r < 0.3) {
      const riders = W.ridersInMatch?.length ? W.ridersInMatch : data.riders.map(x => x.id);
      return makeArmament(data.riderById[rng.pick(riders)]);
    }
    if (r < 0.45 && epicSup.length) return makeSupport(rng.pick(epicSup));
    const ws = data.items.weapons.filter(w => w.kind !== 'throw' && (w.grades ?? ['epic']).includes('epic'));
    return makeWeapon(rng.pick(ws), 'epic');
  }
  // スーパーアイテム（ボスを倒したときだけ出る。ライダーは究極形態、怪人は完全体）
  const makeSuper = () => ({ ...data.items.super, type: 'super', grade: 'super' });

  function pickGrade(rng, better) {
    const r = rng.next();
    if (better) return r < 0.35 ? 'epic' : 'rare';
    return r < 0.05 ? 'epic' : r < 0.3 ? 'rare' : 'normal';
  }
  function pickRider(rng) {
    const present = W.ridersInMatch ?? [];
    if (present.length && rng.next() < 0.7) return data.riderById[rng.pick(present)];
    return rng.pick(data.riders);
  }
  // 出現テーブルから1つ
  function randomItem(rng, { better = false } = {}) {
    const table = data.items.spawn.table;
    let r = rng.next() * table.reduce((s, t) => s + t.weight, 0);
    let what = table[0].what;
    for (const t of table) { r -= t.weight; if (r <= 0) { what = t.what; break; } }
    if (what === 'throw') what = 'weapon'; // 投げる武器は 4-8 で対応。それまではふつうの武器にする
    if (what === 'ammo') what = 'support';
    if (better && what === 'support') what = rng.next() < 0.5 ? 'weapon' : 'capsule_rare';
    if (what === 'capsule_normal' || what === 'capsule_rare') {
      const rider = pickRider(rng);
      const forms = capsuleForms(data.items, rider, what === 'capsule_rare' ? 'rare' : 'normal');
      return makeCapsule(rider, rng.pick(forms));
    }
    if (what === 'weapon') {
      const def = rng.pick(data.items.weapons.filter(w => w.kind !== 'throw'));
      const allowed = def.grades ?? ['normal', 'rare', 'epic'];
      let grade = pickGrade(rng, better);
      if (!allowed.includes(grade)) grade = better ? allowed[allowed.length - 1] : allowed[0];
      return makeWeapon(def, grade);
    }
    const sup = data.items.supports;
    return makeSupport(better ? rng.pick(sup.filter(s => s.grade === 'rare')) : rng.pick(sup));
  }

  // ── 見た目 ──
  function meshFor(item) {
    const g = new THREE.Group();
    const inner = new THREE.Group();
    g.add(inner);
    if (item.type === 'capsule') {
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.45, 12), toon(hex(item.color)));
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 8), toon(hex(item.formColor)));
      cap.position.y = 0.24;
      inner.add(body, cap);
    } else if (item.type === 'armament') {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.3, 0.3), toon(hex(item.color)));
      const hilt = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.12, 0.12), toon(0x263238));
      hilt.position.y = -0.45;
      inner.add(blade, hilt);
      const glow = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 3, 12, 1, true),
        new THREE.MeshBasicMaterial({ color: hex(item.color), transparent: true, opacity: 0.25, side: THREE.DoubleSide, depthWrite: false }));
      glow.position.y = 0.8;
      g.add(glow);
    } else if (item.type === 'super') {
      const c = hex(item.color ?? '#ffd600');
      const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.38), toon(c));
      const halo = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.05, 6, 32), new THREE.MeshBasicMaterial({ color: 0xffffff }));
      inner.add(gem, halo);
      const glow = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.7, 8, 16, 1, true),
        new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false }));
      glow.position.y = 3;
      g.add(glow);
    } else if (item.type === 'weapon') {
      const m = item.kind === 'ranged'
        ? new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.25, 0.8), toon(0x546e7a))
        : new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.0, 0.14), toon(0xb0bec5));
      inner.add(m);
    } else {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), toon(item.heal ? 0x66bb6a : item.shield ? 0x42a5f5 : item.gauge ? 0xffa000 : 0x26c6da));
      inner.add(m);
    }
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.6, 24),
      new THREE.MeshBasicMaterial({ color: hex(grades[item.grade ?? 'normal']?.color ?? '#ffffff'), transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = -0.75;
    g.add(ring);
    return { g, inner };
  }

  function drop(item, x, z) {
    const { g, inner } = meshFor(item);
    g.position.set(x, 0.8, z);
    W.scene.add(g);
    const gi = { id: nextId++, item, pos: new THREE.Vector3(x, 0, z), mesh: g, inner, gone: false, phase: Math.random() * 6 };
    list.push(gi);
    W.netItem?.('add', gi);
    return gi;
  }

  function take(gi) {
    if (gi.gone) return;
    gi.gone = true;
    W.scene.remove(gi.mesh);
    const i = list.indexOf(gi);
    if (i >= 0) list.splice(i, 1);
    W.netItem?.('del', gi);
  }

  function nearest(x, z, r, filter) {
    let best = null, bd = r;
    for (const gi of list) {
      if (filter && !filter(gi.item)) continue;
      const d = Math.hypot(gi.pos.x - x, gi.pos.z - z);
      if (d < bd) { bd = d; best = gi; }
    }
    return best;
  }

  // 建物と重ならない場所
  function freeSpot(rng, x0, z0, x1, z1) {
    for (let i = 0; i < 30; i++) {
      const x = rng.range(x0, x1), z = rng.range(z0, z1);
      if (!insideAnyBox(x, z, W.stage.boxes, 0.9)) return { x, z };
    }
    return { x: (x0 + x1) / 2, z: (z0 + z1) / 2 };
  }

  function spawnInitial(rng) {
    for (const a of W.stage.areaRects) {
      for (let i = 0; i < data.items.spawn.perArea; i++) {
        const p = freeSpot(rng, a.x0 + 4, a.z0 + 4, a.x1 - 4, a.z1 - 4);
        drop(randomItem(rng), p.x, p.z);
      }
    }
  }

  function update(dt) {
    const t = W.time;
    for (const gi of list) {
      gi.inner.rotation.y += dt * 1.5;
      gi.inner.position.y = Math.sin(t * 2.5 + gi.phase) * 0.12;
    }
  }

  function clear() { for (const gi of [...list]) take(gi); }

  return { list, makeCapsule, makeArmament, makeWeapon, makeSupport, makeSuper, randomEpic, randomItem, drop, take, nearest, freeSpot, spawnInitial, update, clear };
}
