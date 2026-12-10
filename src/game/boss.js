// ボス（enemies.json の kind: "boss"）：出る予定・予告・HP・怒り状態・弱点・技・倒したときのごほうび
// ステージの boss のボスだけが出る。データの数値は enemies.json と balance.boss を使う
import * as THREE from 'three';
import { createBossModel, HEAD_LAYOUT } from '../render/bossmodel.js';
import { createBar } from '../render/bars.js';
import { breakBox } from '../render/world.js';
import { resolveWalls, clampToMap, groundHeightAt } from '../core/physics.js';
import { meleeSwing, areaHit, fireProjectile, schedule, addDeployable } from './combat.js';
import * as BR from '../core/boss.js';

const hex = (c) => (typeof c === 'string' ? parseInt(c.replace('#', ''), 16) : c);
let nextBossId = 100000; // ゲートンなどの番号とぶつからないように

export function createBosses(W) {
  const cfg = W.balance.boss ?? {};
  const enemyById = W.data.enemyById;
  let plan = [];      // 出る予定 { at, def, warned, done, spot }
  let current = null; // 今いるボス

  // ── 出る予定 ──
  function setup(stageData) {
    plan = [];
    if (W.mode !== 'battle' || !stageData.boss || !enemyById[stageData.boss]) return;
    const def = enemyById[stageData.boss];
    plan = BR.bossTimes(cfg, W.rng).map(at => ({ at, def, warned: false, done: false }));
  }

  function appearSpot(def) {
    const areas = W.stage.areaRects;
    const a = areas.find(x => x.id === def.appear?.area) ?? W.rng.pick(areas);
    const m = Math.min(18, (a.x1 - a.x0) / 3);
    return W.items.freeSpot(W.rng, a.x0 + m, a.z0 + m, a.x1 - m, a.z1 - m);
  }

  function warn(p) {
    p.warned = true;
    if (current?.alive) { p.done = true; return; } // 前のボスが残っていたら、この回は出ない
    p.spot = appearSpot(p.def);
    W.bossWarn = { x: p.spot.x, z: p.spot.z, name: p.def.name };
    W.netBossWarn?.(W.bossWarn);
    W.setSky?.(true);
    W.announce(`ボス ${p.def.name} が現れる！（${Math.round(cfg.warn ?? 30)}秒後）`);
    W.sound?.('boss_warn');
  }

  function update() {
    for (const p of plan) {
      if (p.done) continue;
      if (!p.warned && W.elapsed >= p.at - (cfg.warn ?? 30)) warn(p);
      if (p.warned && !p.done && W.elapsed >= p.at) { p.done = true; spawn(p.def, p.spot.x, p.spot.z); }
    }
  }

  // ── ボスを出す ──
  function spawn(def, x, z) {
    if (x === undefined) ({ x, z } = appearSpot(def));
    const hp = BR.bossHp(def, W.fighters.length, cfg);
    const hpMult = W.bossHpMult ?? 1; // ボスラッシュの難しさ
    if (hpMult !== 1) { hp.body = Math.round(hp.body * hpMult); hp.heads = hp.heads.map(h => Math.round(h * hpMult)); }
    const model = createBossModel(def);
    W.scene.add(model.root);
    const e = {
      id: nextBossId++, kind: 'boss', isBoss: true, def, name: def.name, team: 'boss',
      pos: new THREE.Vector3(x, 0, z), radius: def.radius ?? 3, height: def.height ?? 8, facing: 0,
      alive: true, hp: hp.body, maxHp: hp.body, model, bar: null,
      stunUntil: W.time + 1.5, busyUntil: W.time + 2, emergedUntil: 0, vulnerableUntil: 0,
      rage: false, hidden: false, regrown: false, cds: {}, heads: [], burrow: null, dash: null,
      lastHitBy: null, lastHitAt: -99, speedNow: 0, stuck: { t: 0, x, z, detour: 0, a: 0 }, guardFx: 0
    };
    e.takeHit = (hit) => bodyHit(e, hit);
    e.update = (dt) => updateBoss(e, dt);
    e.stun = (t) => { e.stunUntil = Math.max(e.stunUntil, W.time + t); }; // 落石・封印装置（4-7 のギミックから呼ぶ）
    (def.heads ?? []).forEach((h, i) => e.heads.push(makeHead(e, h, i, hp.heads[i])));
    W.enemies.push(e);
    current = e;
    W.bossWarn = null;
    W.netBossWarn?.(null);
    W.setSky?.(true);
    W.effects.pillar(x, 0, z, hex(def.accent));
    W.effects.ring(x, z, 14, hex(def.accent), 1.2);
    if (def.appear?.fx === 'breakBuildings') breakAround(x, z, e.radius * 3);
    W.announce(`ボス ${def.name} 出現！ 倒すとスーパーアイテム！`);
    W.feedAll(`ボス ${def.name} が出現した`);
    W.sound?.('boss_roar');
    return e;
  }

  // ── 頭（コダイオロチ）：それぞれHPがあり、全部倒すと本体が無防備 ──
  function makeHead(boss, hdef, i, hp) {
    const bar = createBar(1.8);
    W.scene.add(bar.group);
    const h = {
      id: nextBossId++, kind: 'boss_head', isBossPart: true, boss, headIdx: i, def: hdef, name: hdef.name, team: 'boss',
      pos: new THREE.Vector3(), radius: 1.8, height: HEAD_LAYOUT[i % 3].y + 1.5, facing: 0, alive: true, hp, maxHp: hp, bar, cd: 1.5 + i
    };
    h.takeHit = (hit) => {
      if (!h.alive || !boss.alive || boss.hidden) return 0;
      const dealt = Math.min(h.hp, hit.damage);
      h.hp -= dealt;
      if (hit.from?.isFighter) { boss.lastHitBy = hit.from; boss.lastHitAt = W.time; }
      if (h.hp <= 0) headDown(boss, h);
      return dealt;
    };
    h.update = (dt) => updateHead(boss, h, dt);
    placeHead(boss, h);
    W.enemies.push(h);
    return h;
  }
  function placeHead(boss, h) {
    const L = HEAD_LAYOUT[h.headIdx % 3], a = boss.facing + L.angle;
    h.pos.set(boss.pos.x + Math.sin(a) * L.dist, 0, boss.pos.z + Math.cos(a) * L.dist); // 当たり判定は地面から頭まで
    h.facing = a;
  }
  function headDown(boss, h) {
    h.alive = false;
    W.scene.remove(h.bar.group);
    W.effects.pillar(h.pos.x, 0, h.pos.z, 0x9e9e9e);
    W.feedAll(`${boss.name} の${h.name}を倒した`);
    if (boss.heads.every(x => !x.alive)) {
      const t = boss.def.bodyVulnerableTime ?? 8;
      boss.vulnerableUntil = W.time + t;
      boss.stunUntil = Math.max(boss.stunUntil, W.time + t);
      W.announce(`${boss.name} の頭を全部倒した！ 本体が${t}秒無防備！`);
    }
  }
  function regrowHeads(boss) {
    for (const h of boss.heads) {
      if (h.alive) continue;
      h.alive = true; h.hp = h.maxHp;
      W.scene.add(h.bar.group);
      W.enemies.push(h);
      placeHead(boss, h);
      W.effects.pillar(h.pos.x, 0, h.pos.z, hex(boss.def.accent));
    }
    boss.regrown = true;
    W.announce(`${boss.name} の頭が再生した！`);
  }
  function updateHead(boss, h, dt) {
    if (!boss.alive) { h.alive = false; W.scene.remove(h.bar.group); return; }
    placeHead(boss, h);
    h.cd -= dt;
    if (h.cd > 0 || boss.hidden || W.time < boss.stunUntil) return;
    const t = nearestFighter(h.pos);
    if (!t) return;
    const a = h.def.attack;
    const d = Math.hypot(t.pos.x - h.pos.x, t.pos.z - h.pos.z);
    if (d > BR.attackReach(a) + 1) return;
    h.cd = a.cooldown ?? 4;
    const L = HEAD_LAYOUT[h.headIdx % 3];
    const facing = Math.atan2(t.pos.x - h.pos.x, t.pos.z - h.pos.z);
    const color = hex(boss.def.accent);
    boss.model.playAttack(); W.netAnimE?.(boss, 'swing');
    if (a.shape === 'projectile') {
      shoot(boss, a, t, { x: h.pos.x, z: h.pos.z, y: L.y });
    } else { // 炎を吐く（arc）・噛みつく（dash：細く長い一撃）
      const range = a.shape === 'dash' ? (a.distance ?? 8) + 1 : a.range ?? 8;
      const angle = a.shape === 'dash' ? 30 : a.angle ?? 60;
      W.effects.warn(h.pos.x + Math.sin(facing) * range / 2, h.pos.z + Math.cos(facing) * range / 2, range / 2, color, 0.5);
      const x = h.pos.x, z = h.pos.z;
      schedule(W, 0.5, () => { if (boss.alive && h.alive) meleeSwing(W, boss, { ...hitOf(a), x, z, y: 0, facing, range, angle, color }); });
    }
  }

  // ── 本体がダメージを受ける ──
  function bodyHit(e, hit) {
    if (!e.alive || e.hidden) return 0; // 地中にいる間は無敵
    if (e.heads.some(h => h.alive)) {     // 頭が残っている間、本体のHPは減らない
      if (hit.damage > 0 && W.time > e.guardFx) { e.guardFx = W.time + 0.5; W.effects.ring(e.pos.x, e.pos.z, e.radius + 0.5, 0x9e9e9e, 0.25); }
      return 0;
    }
    const mult = BR.weakMult(e.def, e, hit.from, W.time);
    const dealt = Math.min(e.hp, hit.damage * mult);
    e.hp -= dealt;
    if (hit.from?.isFighter) { e.lastHitBy = hit.from; e.lastHitAt = W.time; }
    if (mult > 1 && dealt > 0) W.effects.ring(e.pos.x, e.pos.z, 1.5, 0xffeb3b, 0.25);
    e.model.playHurt();
    if (!e.rage && BR.isRage(e.def, e.hp, e.maxHp, cfg) && e.hp > 0) {
      e.rage = true;
      W.announce(`${e.name} が怒った！ 攻撃が激しくなる`);
      W.effects.ring(e.pos.x, e.pos.z, 12, 0xff1744, 0.8);
    }
    if (e.hp <= 0) die(e, hit.from, hit);
    return dealt;
  }

  function die(e, by, hit = null) {
    e.alive = false;
    W.scene.remove(e.model.root);
    for (const h of e.heads) if (h.alive) { h.alive = false; W.scene.remove(h.bar.group); }
    const killer = by?.isFighter ? by : (W.time - e.lastHitAt < 10 ? e.lastHitBy : null);
    W.effects.pillar(e.pos.x, 0, e.pos.z, hex(e.def.accent));
    W.effects.ring(e.pos.x, e.pos.z, 16, 0xffd600, 1.2);
    // 最後の一撃の人にスーパーアイテム、周りにエピックのアイテム
    if ((e.def.drops ?? []).includes('super_item')) W.giveSuper(killer, e.pos);
    const n = cfg.epicDrops ?? 3;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      W.items.drop(W.items.randomEpic(W.rng), e.pos.x + Math.sin(a) * 4, e.pos.z + Math.cos(a) * 4);
    }
    W.announce(`${killer?.name ?? '誰か'} が ${e.name} を倒した！${killer?.alive ? ' スーパーアイテム獲得！' : ''}`);
    W.feedAll(`${killer?.name ?? '誰か'} がボス ${e.name} を倒した`);
    if (current === e) current = null;
    W.setSky?.(false);
    W.emit?.('kill', { by: killer, target: e, hit });
    W.onEnemyDown?.(e, killer);
  }

  // ── 毎フレーム ──
  function nearestFighter(p) { // 一番近いキャラクター（一般人は無視）
    let best = null, bd = Infinity;
    for (const f of W.fighters) {
      if (!f.alive) continue;
      const d = Math.hypot(f.pos.x - p.x, f.pos.z - p.z);
      if (d < bd) { bd = d; best = f; }
    }
    return best;
  }

  function updateBoss(e, dt) {
    const now = W.time;
    for (const k in e.cds) e.cds[k] -= dt;
    const t = nearestFighter(e.pos);
    const stunned = now < e.stunUntil;
    // 無防備の時間が終わった：怒り状態なら倒れた頭が1回だけ再生
    if (e.vulnerableUntil && now >= e.vulnerableUntil) e.vulnerableUntil = 0;
    if (e.heads.length && e.rage && e.def.headRegrowOnce && !e.regrown && !e.vulnerableUntil && e.heads.some(h => !h.alive)) regrowHeads(e);

    e.vulnerable = now < e.vulnerableUntil;
    let speed = 0;
    if (e.burrow) speed = updateBurrow(e, dt, t);
    else if (e.dash) updateDash(e, dt);
    else if (!stunned && t) {
      const dx = t.pos.x - e.pos.x, dz = t.pos.z - e.pos.z, d = Math.hypot(dx, dz);
      const free = now >= e.busyUntil;
      if (free) e.facing = turnTo(e.facing, Math.atan2(dx, dz), dt * 2.5);
      if (free && d > e.radius + 2.5) {
        speed = (e.def.speed ?? 2) * (e.rage ? cfg.rageSpeed ?? 1.3 : 1);
        let a = Math.atan2(dx, dz);
        if (e.stuck.detour > 0) { e.stuck.detour -= dt; a = e.stuck.a; }
        e.pos.x += Math.sin(a) * speed * dt; e.pos.z += Math.cos(a) * speed * dt;
        checkStuck(e, dt, a);
      }
      if (free) chooseAttack(e, t, d);
    }
    e.speedNow = speed;

    // 歩くと小さな建物を壊す（メガロゴーレム）
    if (e.def.appear?.fx === 'breakBuildings' && !e.hidden) breakAround(e.pos.x, e.pos.z, e.radius);
    // 低い段（1.6mくらいまで）は乗り越える。高い地形は壁
    resolveWalls(e.pos, e.pos.y + 1, W.stage.boxes, e.radius);
    clampToMap(e.pos, W.stage.halfW, W.stage.halfD, e.radius);
    e.pos.y = e.hidden ? 0 : groundHeightAt(e.pos.x, e.pos.z, e.pos.y + 1, W.stage.boxes, e.radius * 0.5);
    pushFighters(e);

    e.model.setState({ rage: e.rage, underground: e.hidden, stunned, heads: e.heads.length ? e.heads.map(h => h.alive) : null });
    e.model.root.position.copy(e.pos);
    e.model.root.rotation.y = e.facing;
    e.model.update(dt, speed);
  }

  function turnTo(cur, want, k) {
    const diff = Math.atan2(Math.sin(want - cur), Math.cos(want - cur));
    return cur + diff * Math.min(1, k);
  }
  function checkStuck(e, dt, a) {
    const s = e.stuck;
    s.t += dt;
    if (s.t < 1.5) return;
    if (Math.hypot(e.pos.x - s.x, e.pos.z - s.z) < 0.8 && s.detour <= 0) { s.detour = 1.5; s.a = a + (Math.random() < 0.5 ? 1 : -1) * Math.PI / 2; }
    s.t = 0; s.x = e.pos.x; s.z = e.pos.z;
  }
  // 体の中に入ったキャラクターを押し出す
  function pushFighters(e) {
    if (e.hidden) return;
    for (const f of W.fighters) {
      if (!f.alive || f.pos.y > e.height * 0.8) continue;
      const dx = f.pos.x - e.pos.x, dz = f.pos.z - e.pos.z, d = Math.hypot(dx, dz), min = e.radius + f.radius;
      if (d < min && d > 0.001) { f.pos.x = e.pos.x + (dx / d) * min; f.pos.z = e.pos.z + (dz / d) * min; resolveWalls(f.pos, f.pos.y, W.stage.boxes); }
    }
  }

  function breakAround(x, z, r) {
    for (const b of [...W.stage.breakables]) {
      if (!BR.breakable(b, cfg) || !BR.circleHitsBox(x, z, r, b)) continue;
      if (breakBox(W.stage, b.breakIdx)) {
        W.effects.ring((b.minX + b.maxX) / 2, (b.minZ + b.maxZ) / 2, 3, 0x9e9e9e, 0.6);
        W.netBreak?.(b.breakIdx);
        W.hud?.redrawMap?.();
      }
    }
  }

  // ── 技 ──
  function hitOf(a) {
    const h = { damage: (a.damage ?? 0) * (W.bossDamageMult ?? 1), knock: a.knock ?? 3 }; // bossDamageMult：ボスラッシュの難しさ
    for (const k of ['knockup', 'burn', 'stun', 'slow', 'slowTime']) if (a[k] !== undefined) h[k] = a[k];
    return h;
  }

  function chooseAttack(e, t, d) {
    const ready = BR.bossAttacks(e.def, e.rage, enemyById).filter(a => (e.cds[a.id] ?? 0) <= 0 && d <= BR.attackReach(a) + e.radius);
    if (!ready.length) return;
    const a = ready[Math.floor(Math.random() * ready.length)];
    e.cds[a.id] = a.cooldown ?? 5;
    e.busyUntil = W.time + (a.delay ?? 0.6) + 0.8;
    e.facing = Math.atan2(t.pos.x - e.pos.x, t.pos.z - e.pos.z);
    e.model.playAttack(); W.netAnimE?.(e, 'swing');
    const color = hex(e.def.accent);
    const fwd = (k) => ({ x: e.pos.x + Math.sin(e.facing) * k, z: e.pos.z + Math.cos(e.facing) * k });
    switch (a.shape) {
      case 'area': {
        const p = fwd((a.ahead ?? 0) + (a.ahead ? e.radius * 0.5 : 0));
        const delay = a.delay ?? 0.8;
        W.effects.warn(p.x, p.z, a.radius, color, delay);
        schedule(W, delay, () => {
          if (!e.alive) return;
          areaHit(W, e, p.x, p.z, a.radius, hitOf(a));
          W.effects.ring(p.x, p.z, a.radius, color, 0.6);
          if (a.breaksBuildings) breakAround(p.x, p.z, a.radius);
        });
        break;
      }
      case 'arc': {
        const range = (a.range ?? 5) + e.radius * 0.5, facing = e.facing;
        const p = fwd(range / 2);
        W.effects.warn(p.x, p.z, range / 2, color, 0.5);
        schedule(W, 0.5, () => { if (e.alive) meleeSwing(W, e, { ...hitOf(a), x: e.pos.x, z: e.pos.z, y: 0, facing, range, angle: a.angle ?? 120, color }); });
        break;
      }
      case 'projectile':
        shoot(e, a, t, { x: e.pos.x, z: e.pos.z, y: e.height * 0.7 });
        break;
      case 'dash': {
        const facing = e.facing, speed = 20;
        W.effects.warn(fwd(a.distance / 2).x, fwd(a.distance / 2).z, a.distance / 2, color, 0.5);
        schedule(W, 0.5, () => { if (e.alive) e.dash = { t: (a.distance ?? 8) / speed, vx: Math.sin(facing) * speed, vz: Math.cos(facing) * speed, hit: new Set(), a }; });
        break;
      }
      case 'burrow':
        e.hidden = true;
        e.burrow = { phase: 'move', t: a.underground ?? 3, a };
        e.busyUntil = Infinity;
        W.effects.ring(e.pos.x, e.pos.z, e.radius + 1, 0x6d4c41, 0.6);
        break;
      case 'multiArea': {
        const delay = a.delay ?? 1.2;
        for (let i = 0; i < (a.count ?? 6); i++) {
          const ang = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * (a.spreadRadius ?? 10);
          const x = t.pos.x + Math.sin(ang) * r, z = t.pos.z + Math.cos(ang) * r;
          W.effects.warn(x, z, a.radius ?? 3, color, delay);
          schedule(W, delay, () => { if (!e.alive) return; areaHit(W, e, x, z, a.radius ?? 3, hitOf(a)); W.effects.ring(x, z, a.radius ?? 3, color, 0.5); });
        }
        break;
      }
    }
  }

  // 弾（山なりの弾は相手の足元に落ちる）。毒の弾は落ちた所に毒の範囲を残す
  function shoot(owner, a, t, from) {
    const dx = t.pos.x - from.x, dz = t.pos.z - from.z, d = Math.hypot(dx, dz);
    const range = a.gravity ? Math.max(6, Math.min(a.range ?? 30, d)) : a.range ?? 30;
    const facing = Math.atan2(dx, dz);
    fireProjectile(W, owner, { ...hitOf(a), x: from.x - Math.sin(facing) * 0.7, z: from.z - Math.cos(facing) * 0.7, y: from.y, facing, speed: a.speed ?? 20, range, gravity: a.gravity, explode: a.explode, color: hex(owner.def.accent), size: 0.6 });
    if (a.leaveZone) {
      const lx = from.x + Math.sin(facing) * range, lz = from.z + Math.cos(facing) * range;
      const z = a.leaveZone;
      schedule(W, range / (a.speed ?? 20), () => {
        if (owner.alive) addDeployable(W, owner, { deploy: 'zone', radius: a.explode ?? 3, life: z.life ?? 6, zone: { dps: z.dps ?? 0, slow: z.slow } }, lx, lz, 0, 0x76ff03);
      });
    }
  }

  function updateDash(e, dt) {
    const s = e.dash;
    s.t -= dt;
    e.pos.x += s.vx * dt; e.pos.z += s.vz * dt;
    for (const f of W.fighters) {
      if (!f.alive || s.hit.has(f)) continue;
      if (Math.hypot(f.pos.x - e.pos.x, f.pos.z - e.pos.z) < e.radius + 1.2) { s.hit.add(f); areaHit(W, e, f.pos.x, f.pos.z, 0.1, hitOf(s.a)); }
    }
    if (s.t <= 0) e.dash = null;
  }

  // 地中を移動（無敵）→ 地面が盛り上がる合図 → 飛び出して攻撃 → 直後は弱点
  function updateBurrow(e, dt, t) {
    const b = e.burrow;
    b.t -= dt;
    let speed = 0;
    if (b.phase === 'move') {
      if (t) {
        const dx = t.pos.x - e.pos.x, dz = t.pos.z - e.pos.z, d = Math.hypot(dx, dz);
        speed = (e.def.speed ?? 6) * 1.3;
        if (d > 1) { e.pos.x += (dx / d) * speed * dt; e.pos.z += (dz / d) * speed * dt; }
      }
      if (b.t <= 0) {
        b.phase = 'telegraph';
        b.t = b.a.telegraph ?? 1.2;
        b.x = t ? t.pos.x : e.pos.x; b.z = t ? t.pos.z : e.pos.z;
        W.effects.warn(b.x, b.z, b.a.radius ?? 4, 0x8d6e63, b.t);
      }
    } else if (b.phase === 'telegraph') {
      e.pos.x += (b.x - e.pos.x) * Math.min(1, dt * 4); e.pos.z += (b.z - e.pos.z) * Math.min(1, dt * 4);
      if (b.t <= 0) {
        e.hidden = false;
        e.burrow = null;
        e.pos.x = b.x; e.pos.z = b.z;
        areaHit(W, e, b.x, b.z, b.a.radius ?? 4, hitOf(b.a));
        W.effects.ring(b.x, b.z, (b.a.radius ?? 4) + 1, 0x8d6e63, 0.7);
        e.emergedUntil = W.time + (e.def.weakPoint?.window ?? 2);
        e.busyUntil = W.time + 1;
        e.model.playAttack(); W.netAnimE?.(e, 'swing');
      }
    }
    return speed;
  }

  return { setup, update, spawn, current: () => current, plan: () => plan };
}
