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
  // 武器：エピックには属性（炎・雷・氷）を1つ。弾数・投げる数は持ち物ごとに数える
  const elementIds = Object.keys(data.items.elements ?? {});
  const makeWeapon = (def, grade = 'normal', element = null) => {
    const w = { ...def, type: 'weapon', grade, color: grades[grade].color };
    if (grade === 'epic' && elementIds.length) {
      w.element = element ?? (W.rng ? W.rng.pick(elementIds) : elementIds[Math.floor(Math.random() * elementIds.length)]);
      w.name = `${data.items.elements[w.element].name}の${def.name}`;
    }
    if (def.ammo !== undefined) w.ammoMax = def.ammo;
    return w;
  };
  // サポート：レアのシールドチップは量が多い
  const makeSupport = (def, grade = def.grade ?? 'normal') => {
    const s = { ...def, type: 'support', grade };
    if (grade === 'rare' && def.rareShield) { s.shield = def.rareShield; s.name = `${def.name}＋`; }
    return s;
  };
  const makeAmmo = () => ({ ...data.items.ammoBox, type: 'ammo', grade: 'normal' });
  // エピックのアイテム（ボスを倒したときに周りに出る）：エピックの武器・装着武器・エピックのサポート
  function randomEpic(rng) {
    const r = rng.next();
    const epicSup = data.items.supports.filter(s => s.grade === 'epic');
    if (r < 0.3) {
      const riders = W.ridersInMatch?.length ? W.ridersInMatch : data.riders.map(x => x.id);
      return makeArmament(data.riderById[rng.pick(riders)]);
    }
    if (r < 0.45 && epicSup.length) return makeSupport(rng.pick(epicSup));
    const ws = data.items.weapons.filter(w => (w.grades ?? ['epic']).includes('epic'));
    return makeWeapon(rng.pick(ws), 'epic');
  }
  // スーパーアイテム（ボスを倒したときだけ出る。ライダーは究極形態、怪人は完全体）
  const makeSuper = () => ({ ...data.items.super, type: 'super', grade: 'super' });

  function pickGrade(rng, better, epicBias = 1) {
    const r = rng.next();
    if (better) return r < 0.35 * epicBias ? 'epic' : 'rare';
    return r < 0.05 * epicBias ? 'epic' : r < 0.3 ? 'rare' : 'normal';
  }
  // 重みつきで1つ選ぶ
  const weighted = (rng, list, w) => {
    let r = rng.next() * list.reduce((s, x) => s + w(x), 0);
    for (const x of list) { r -= w(x); if (r <= 0) return x; }
    return list[list.length - 1];
  };
  function pickRider(rng) {
    const present = W.ridersInMatch ?? [];
    if (present.length && rng.next() < 0.7) return data.riderById[rng.pick(present)];
    return rng.pick(data.riders);
  }
  // 出現テーブルから1つ。bias：エリアの出やすさ（area.lootBias。テーブルの what ごとの倍率、
  // armament は装着武器の重み、ranged は射撃武器、epic はエピックの出やすさ）
  function randomItem(rng, { better = false, bias = {} } = {}) {
    const table = [...data.items.spawn.table];
    if (bias.armament) table.push({ what: 'armament', weight: 3 * bias.armament });
    let what = weighted(rng, table, t => t.weight * (bias[t.what] ?? 1)).what;
    if (better && (what === 'support' || what === 'ammo')) what = rng.next() < 0.5 ? 'weapon' : 'capsule_rare';
    if (what === 'ammo') return makeAmmo();
    if (what === 'armament') return makeArmament(pickRider(rng));
    if (what === 'capsule_normal' || what === 'capsule_rare') {
      const rider = pickRider(rng);
      const forms = capsuleForms(data.items, rider, what === 'capsule_rare' ? 'rare' : 'normal');
      return makeCapsule(rider, rng.pick(forms));
    }
    if (what === 'weapon' || what === 'throw') {
      const pool = data.items.weapons.filter(w => (w.kind === 'throw') === (what === 'throw'));
      const def = weighted(rng, pool, w => (w.kind === 'ranged' ? bias.ranged ?? 1 : 1));
      const allowed = def.grades ?? ['normal', 'rare', 'epic'];
      let grade = pickGrade(rng, better, bias.epic ?? 1);
      if (!allowed.includes(grade)) grade = better ? allowed[allowed.length - 1] : allowed[0];
      return makeWeapon(def, grade);
    }
    // サポート：エピック（クールダウン缶・御守り）は少なめ
    const sup = data.items.supports;
    if (better) return makeSupport(rng.pick(sup.filter(s => s.grade === 'rare')));
    const def = weighted(rng, sup, s => (s.grade === 'epic' ? 0.15 * (bias.epic ?? 1) : s.grade === 'rare' ? 0.5 : 1));
    const g = def.grades?.includes('rare') && rng.next() < 0.3 ? 'rare' : def.grade;
    return makeSupport(def, g);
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
        : item.kind === 'throw'
          ? new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 8), toon(item.id === 'flashbang' ? 0xeeeeee : item.id === 'throwing_knife' ? 0xb0bec5 : 0x33691e))
          : new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.0, 0.14), toon(0xb0bec5));
      inner.add(m);
      if (item.element) { // 属性の色の玉
        const ec = { fire: 0xff5722, thunder: 0xffeb3b, ice: 0x4fc3f7 }[item.element] ?? 0xffffff;
        const orb = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), new THREE.MeshBasicMaterial({ color: ec }));
        orb.position.y = 0.6;
        inner.add(orb);
      }
    } else if (item.type === 'ammo') {
      inner.add(new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.4, 0.4), toon(0x8d6e63)));
      const lid = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.08, 0.42), toon(0xffca28));
      lid.position.y = 0.22;
      inner.add(lid);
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
        drop(randomItem(rng, { bias: a.lootBias ?? {} }), p.x, p.z);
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

  return { list, makeCapsule, makeArmament, makeWeapon, makeSupport, makeSuper, makeAmmo, randomEpic, randomItem, drop, take, nearest, freeSpot, spawnInitial, update, clear };
}
