// ゲート（敵の出てくる門）・ゲートン・ゲートナイト・アイテムボックス・練習用ダミー
import * as THREE from 'three';
import { createCharacter } from '../render/character.js';
import { createBar } from '../render/bars.js';
import { boxWithEdges } from '../render/toon.js';
import { resolveWalls, clampToMap, groundHeightAt } from '../core/physics.js';
import { meleeSwing, hostilesOf } from './combat.js';

const hex = (c) => (typeof c === 'string' ? parseInt(c.replace('#', ''), 16) : c);
const GATE_HP = 600;

export function createEnemies(W) {
  const list = W.enemies;
  let spawnTimer = 0, nextId = 1;

  function base(kind, team, x, z, hp, extra = {}) {
    const e = {
      id: nextId++, kind, team, pos: new THREE.Vector3(x, 0, z), radius: 0.5, height: 2, alive: true, hp, maxHp: hp,
      facing: Math.random() * Math.PI * 2, cd: 0, mobile: false, bar: createBar(), ...extra
    };
    W.scene.add(e.bar.group);
    e.takeHit = (hit) => {
      if (!e.alive) return 0;
      const dealt = Math.min(e.hp, hit.damage);
      e.hp -= dealt;
      e.model?.playHurt?.();
      const stop = Math.max(hit.stun ?? 0, hit.freeze ?? 0, hit.knockup ?? 0);
      if (stop) e.stunUntil = Math.max(e.stunUntil ?? 0, W.time + stop);
      if (e.mobile || e.kind === 'dummy') for (const k of ['freeze', 'stun', 'knockup', 'burn', 'slow', 'blind']) if (hit[k]) W.emit?.('status', { from: hit.from, to: e, status: k });
      if (e.hp <= 0) killEnemy(e, hit.from, hit);
      return dealt;
    };
    list.push(e);
    return e;
  }

  function killEnemy(e, by, hit = null) {
    e.alive = false;
    if (e.model) W.scene.remove(e.model.root);
    if (e.mesh) W.scene.remove(e.mesh);
    W.scene.remove(e.bar.group);
    e.onDeath?.(by);
    W.emit?.('kill', { by, target: e, hit });
    W.onEnemyDown?.(e, by);
  }

  // ── 歩いて襲ってくる敵 ──
  function spawnMob(def, x, z, extra = {}) {
    const model = createCharacter({ body: hex(def.color), skin: hex(def.color), accent: 0xff1744 });
    model.setLook({ mode: 'kaijin', color: hex(def.color), accentColor: 0xff1744, hornsOn: def.id === 'gate_knight', scale: def.scale });
    W.scene.add(model.root);
    const e = base(def.id, 'gate', x, z, def.hp, {
      def, model, mobile: true, radius: 0.5 * def.scale, height: 2 * def.scale, home: { x, z }, stunUntil: 0, name: def.name, ...extra
    });
    e.onDeath = () => {
      if (Math.random() < def.drop) W.items.drop(W.items.randomItem(W.rng, { better: def.id === 'gate_knight' }), e.pos.x, e.pos.z);
    };
    e.update = (dt) => {
      e.cd -= dt;
      let speed = 0;
      if (W.time >= e.stunUntil) {
        // 一番近いキャラクターをねらう（ゲートナイトは持ち場から離れすぎない）
        let target = null, bd = def.sight;
        for (const f of W.fighters) {
          if (!f.alive) continue;
          const d = Math.hypot(f.pos.x - e.pos.x, f.pos.z - e.pos.z);
          if (d < bd && (!def.leash || Math.hypot(f.pos.x - e.home.x, f.pos.z - e.home.z) < def.leash + 4)) { bd = d; target = f; }
        }
        let gx = null, gz = null;
        if (target) { gx = target.pos.x; gz = target.pos.z; }
        else if (def.leash && Math.hypot(e.home.x - e.pos.x, e.home.z - e.pos.z) > 1) { gx = e.home.x; gz = e.home.z; }
        else if (!def.leash) { // うろうろ
          e.wander = (e.wander ?? 0) - dt;
          if (e.wander <= 0) { e.wander = 2 + Math.random() * 3; e.wx = e.pos.x + (Math.random() - 0.5) * 12; e.wz = e.pos.z + (Math.random() - 0.5) * 12; }
          gx = e.wx; gz = e.wz;
        }
        if (gx !== null) {
          const dx = gx - e.pos.x, dz = gz - e.pos.z, d = Math.hypot(dx, dz);
          e.facing = Math.atan2(dx, dz);
          const stop = target ? def.range * 0.8 : 0.5;
          if (d > stop) {
            speed = target ? def.speed : def.speed * 0.5;
            e.pos.x += (dx / d) * speed * dt; e.pos.z += (dz / d) * speed * dt;
          }
        }
        if (target && bd < def.range + target.radius && e.cd <= 0) {
          e.cd = def.attackInterval;
          e.model.playAttack('swing'); W.netAnimE?.(e, 'swing');
          meleeSwing(W, e, { damage: def.damage, range: def.range, angle: 110, knock: 2, color: 0xb388ff });
        }
      }
      resolveWalls(e.pos, e.pos.y, W.stage.boxes, e.radius);
      clampToMap(e.pos, W.stage.halfW, W.stage.halfD);
      e.pos.y = groundHeightAt(e.pos.x, e.pos.z, e.pos.y, W.stage.boxes, e.radius);
      e.model.root.position.copy(e.pos);
      e.model.root.rotation.y = e.facing;
      e.model.update(dt, speed, true);
    };
    return e;
  }

  // ── ゲート ──
  function spawnGates() {
    for (const g of W.stage.gates) {
      g.ring.visible = g.core.visible = true;
      const e = base('gate', 'gate', g.x, g.z, GATE_HP, { radius: 2.4, height: 6, name: 'ゲート', gate: g });
      e.onDeath = (by) => {
        g.ring.visible = g.core.visible = false;
        W.effects.pillar(g.x, 0, g.z, 0xd04dff);
        W.effects.ring(g.x, g.z, 8, 0xd04dff, 0.8);
        // ゲートを壊すとよいアイテムが出る（装着武器も）
        W.items.drop(W.items.randomItem(W.rng, { better: true }), g.x - 2, g.z + 2);
        W.items.drop(W.items.randomItem(W.rng, { better: true }), g.x + 2, g.z + 2);
        const riders = W.ridersInMatch?.length ? W.ridersInMatch : W.data.riders.map(r => r.id);
        W.items.drop(W.items.makeArmament(W.data.riderById[W.rng.pick(riders)]), g.x, g.z + 3);
        W.feedAll(`${by?.name ?? '誰か'} がゲートを破壊した！`);
      };
      e.update = () => {};
    }
  }

  // ── アイテムボックス（ゲートナイトが守っている） ──
  function spawnBoxes(rng, count) {
    const knightDef = W.data.enemyById.gate_knight;
    // ステージのギミック item_box で決められたエリアに先に置き、残りはエリアを順に
    const fixed = (W.stageData?.gimmicks ?? []).filter(g => g.type === 'item_box').flatMap(g => Array(g.count ?? 1).fill(g.area));
    const total = Math.max(count, fixed.length);
    for (let i = 0; i < total; i++) {
      const a = (i < fixed.length ? W.stage.areaRects.find(r => r.id === fixed[i]) : null) ?? W.stage.areaRects[i % W.stage.areaRects.length];
      const p = W.items.freeSpot(rng, a.x0 + 12, a.z0 + 12, a.x1 - 12, a.z1 - 12);
      const mesh = boxWithEdges(1.2, 1.2, 1.2, 0xffc107);
      mesh.position.set(p.x, 0.6, p.z);
      W.scene.add(mesh);
      const e = base('box', 'box', p.x, p.z, 1, { radius: 0.8, height: 1.3, mesh, name: 'アイテムボックス' });
      e.bar.group.visible = false;
      e.onDeath = () => {
        W.effects.ring(p.x, p.z, 2, 0xffc107);
        W.items.drop(W.items.randomItem(rng, { better: true }), p.x - 1, p.z);
        W.items.drop(W.items.randomItem(rng, { better: true }), p.x + 1, p.z);
      };
      e.update = (dt) => { mesh.rotation.y += dt * 0.5; };
      spawnMob(knightDef, p.x + 2.5, p.z + 2.5);
    }
  }

  // ── 練習用ダミー（トレーニング） ──
  function spawnDummy(x, z, mode, facing) {
    const model = createCharacter({ body: mode === 'attack' ? 0xef6c00 : mode === 'walk' ? 0x43a047 : 0x9e9e9e, accent: 0xffffff });
    W.scene.add(model.root);
    const hp = W.balance.dummyHp;
    const e = base('dummy', 'dummy', x, z, hp, { model, mobile: false, facing, name: 'ダミー', mode, t: Math.random() * 6, home: { x, z } });
    e.onDeath = () => { W.trainingKills = (W.trainingKills ?? 0) + 1; };
    e.update = (dt) => {
      e.t += dt; e.cd -= dt;
      let speed = 0;
      if (mode === 'walk') {
        const nx = e.home.x + Math.sin(e.t * 0.6) * 5;
        e.facing = Math.cos(e.t * 0.6) > 0 ? Math.PI / 2 : -Math.PI / 2;
        speed = Math.abs(nx - e.pos.x) / Math.max(dt, 1e-3);
        e.pos.x = nx;
      } else if (mode === 'attack' && W.player?.alive) {
        const p = W.player;
        const d = Math.hypot(p.pos.x - e.pos.x, p.pos.z - e.pos.z);
        e.facing = Math.atan2(p.pos.x - e.pos.x, p.pos.z - e.pos.z);
        if (d < 2.4 && e.cd <= 0) {
          e.cd = W.balance.dummyAttackInterval;
          model.playAttack('punchR'); W.netAnimE?.(e, 'punchR');
          meleeSwing(W, e, { damage: W.balance.dummyAttackDamage, range: 2.2, angle: 100, targets: [p], color: 0xff8a65 });
        }
      }
      model.root.position.copy(e.pos);
      model.root.rotation.y = e.facing;
      model.update(dt, Math.min(speed, 3), true);
    };
    return e;
  }

  function update(dt) {
    // ゲートからゲートンが出てくる
    if (W.gatonSpawning ?? W.mode === 'battle') { // チャレンジでも出る。サバイバル・ボスラッシュは solo.js が出す
      spawnTimer -= dt;
      if (spawnTimer <= 0) {
        spawnTimer = W.balance.gatonSpawnInterval;
        const gates = list.filter(e => e.kind === 'gate' && e.alive);
        const gatons = list.filter(e => e.kind === 'gaton' && e.alive).length;
        for (const g of gates) {
          if (gatons >= W.balance.gatonMax) break;
          const a = Math.random() * Math.PI * 2;
          spawnMob(W.data.enemyById.gaton, g.pos.x + Math.sin(a) * 4, g.pos.z + Math.cos(a) * 4);
        }
      }
    }
    for (const e of list) {
      if (!e.alive) continue;
      e.update(dt);
      if (e.bar && e.bar.group.visible !== false && W.camera) e.bar.set(e.hp / e.maxHp, e.kind === 'gate' ? 0xd04dff : 0xff7043, e.pos.x, e.pos.y + e.height + 0.4, e.pos.z, W.camera);
    }
    // 倒れた敵は一覧から消す
    for (let i = list.length - 1; i >= 0; i--) if (!list[i].alive) list.splice(i, 1);
  }

  function clear() {
    for (const e of list) {
      if (e.model) W.scene.remove(e.model.root);
      if (e.mesh) W.scene.remove(e.mesh);
      if (e.bar) W.scene.remove(e.bar.group);
    }
    list.length = 0;
  }

  return { spawnMob, spawnGates, spawnBoxes, spawnDummy, update, clear, hostilesOf: (o) => hostilesOf(W, o) };
}
