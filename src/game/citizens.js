// 一般人のNPC：街を歩き、怪人やゲートンが近づくと「！」を出して逃げる。
// ライダーが近くで G を押すと救助（アイテムと必殺技ゲージがもらえる）、怪人は長押しで吸収できる。
import * as THREE from 'three';
import { createCharacter } from '../render/character.js';
import { resolveWalls, clampToMap } from '../core/physics.js';
import { addGauge, capsuleForms } from '../core/rules.js';

const CLOTHES = [0x8d6e63, 0x5c6bc0, 0x26a69a, 0xec407a, 0xffa726, 0x78909c, 0x9ccc65, 0xab47bc];
const HAIR = [0x3e2723, 0x212121, 0x795548, 0xfdd835, 0x5d4037];

export function createCitizens(W) {
  const list = [];
  let nextId = 1;

  // rect：このエリアの中だけに出す（怪人サバイバル）
  function spawn(rng, count, rect = null) {
    for (let i = 0; i < count; i++) {
      const a = rect ?? rng.pick(W.stage.areaRects);
      const p = W.items.freeSpot(rng, a.x0 + 6, a.z0 + 6, a.x1 - 6, a.z1 - 6);
      const model = createCharacter({ body: rng.pick(CLOTHES), hair: rng.pick(HAIR), accent: 0xeeeeee, outline: false });
      model.root.scale.setScalar(0.85);
      W.scene.add(model.root);
      list.push({
        id: nextId++, isCitizen: true, pos: new THREE.Vector3(p.x, 0, p.z), home: { x: p.x, z: p.z },
        target: null, facing: rng.range(0, Math.PI * 2), danger: false, hold: 0, gone: false,
        model, wait: rng.range(0, 3), speed: 0
      });
    }
  }

  function threatNear(c) {
    let best = null, bd = 9;
    for (const f of W.fighters) {
      if (!f.alive || f.mode !== 'kaijin') continue;
      const d = Math.hypot(f.pos.x - c.pos.x, f.pos.z - c.pos.z);
      if (d < bd) { bd = d; best = f; }
    }
    for (const e of W.enemies) {
      if (!e.alive || !e.mobile) continue;
      const d = Math.hypot(e.pos.x - c.pos.x, e.pos.z - c.pos.z);
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }

  function update(dt) {
    for (const c of list) {
      const threat = threatNear(c);
      c.danger = !!threat;
      let mx = 0, mz = 0, speed = 0;
      if (W.time < c.hold) {
        speed = 0; // 吸収されかけて動けない
      } else if (threat) {
        mx = c.pos.x - threat.pos.x; mz = c.pos.z - threat.pos.z; speed = 4.2;
      } else {
        c.wait -= dt;
        if (!c.target && c.wait <= 0) {
          const a = Math.random() * Math.PI * 2, r = 4 + Math.random() * 8;
          c.target = { x: c.home.x + Math.sin(a) * r, z: c.home.z + Math.cos(a) * r };
        }
        if (c.target) {
          mx = c.target.x - c.pos.x; mz = c.target.z - c.pos.z;
          if (Math.hypot(mx, mz) < 0.5) { c.target = null; c.wait = 1 + Math.random() * 4; mx = mz = 0; }
          else speed = 1.6;
        }
      }
      const len = Math.hypot(mx, mz);
      if (len > 0.01 && speed > 0) {
        const ox = c.pos.x, oz = c.pos.z;
        c.pos.x += (mx / len) * speed * dt; c.pos.z += (mz / len) * speed * dt;
        resolveWalls(c.pos, 0, W.stage.boxes, 0.35);
        clampToMap(c.pos, W.stage.halfW, W.stage.halfD);
        if (Math.hypot(c.pos.x - ox, c.pos.z - oz) < speed * dt * 0.3) c.target = null; // 引っかかったら行き先を変える
        c.facing = Math.atan2(mx, mz);
      } else speed = 0;
      c.model.root.position.copy(c.pos);
      c.model.root.rotation.y = c.facing;
      c.model.update(dt, speed, true);
      c.model.showMark(c.danger);
    }
  }

  function nearest(x, z, r) {
    let best = null, bd = r;
    for (const c of list) {
      const d = Math.hypot(c.pos.x - x, c.pos.z - z);
      if (d < bd) { bd = d; best = c; }
    }
    return best;
  }

  function remove(c) {
    c.gone = true;
    W.scene.remove(c.model.root);
    const i = list.indexOf(c);
    if (i >= 0) list.splice(i, 1);
  }

  // ライダーが助ける：お礼のアイテム（自分のカプセルが出やすい）と必殺技ゲージ
  function rescue(c, f) {
    const rng = W.rng;
    let item;
    if (rng.next() < 0.55) {
      const grade = rng.next() < 0.12 ? 'rare' : 'normal';
      item = W.items.makeCapsule(f.rider, rng.pick(capsuleForms(W.data.items, f.rider, grade)));
    } else item = W.items.makeSupport(rng.pick(W.data.items.supports));
    const roomy = item.type === 'capsule' ? f.capsules.length < 3 : f.supports.length < 3;
    if (roomy) f.give(item); else W.items.drop(item, c.pos.x, c.pos.z);
    addGauge(f, W.balance, W.balance.finisherGauge.rescue);
    f.stats.rescued++;
    W.emit?.('rescue', { f });
    W.effects.ring(c.pos.x, c.pos.z, 1.8, 0x80deea);
    W.effects.pillar(c.pos.x, 0, c.pos.z, 0x80deea);
    W.tell(f, `救助した！「ありがとう！」 ${roomy ? '' : '（持ち物がいっぱいなので足元に置いた）'}`);
    remove(c);
  }

  function clear() { for (const c of [...list]) remove(c); }

  return { list, spawn, update, nearest, remove, rescue, clear };
}
