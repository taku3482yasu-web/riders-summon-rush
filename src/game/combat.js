// 技の動き（moves.json の shape ごと）・弾・設置物・ダメージのやり取り
import * as THREE from 'three';
import { inBeam, lineBlocked, resolveWalls, clampToMap } from '../core/physics.js';
import { addGauge } from '../core/rules.js';
import { toon } from '../render/toon.js';

const hex = (c) => (typeof c === 'string' ? parseInt(c.replace('#', ''), 16) : (c ?? 0xffffff));
const P_GRAVITY = 20;
let nextId = 1;

export function createCombat() {
  return { projectiles: [], scheduled: [], deployables: [] };
}

// 攻撃してよい相手の一覧（ライダー・怪人どうしは全員が敵。ゲート側はキャラクターだけをねらう）
export function hostilesOf(W, owner) {
  const out = [];
  for (const f of W.fighters) if (f.alive && f !== owner && f.team !== owner.team) out.push(f);
  if (owner.isFighter) for (const e of W.enemies) if (e.alive && e.team !== owner.team) out.push(e);
  return out;
}

const vertOk = (y, t, extra = 0) => t.pos.y - 1.2 - extra <= y && y <= t.pos.y + (t.height ?? 2) + extra;

export function schedule(W, delay, fn) {
  W.combat.scheduled.push({ at: W.time + delay, fn });
}

// ダメージを与える（ゲージ・ダメージの数字・記録もここで）
export function dealHit(W, owner, target, hit) {
  if (!target?.alive) return 0;
  const dealt = target.takeHit({ ...hit, from: owner });
  if (dealt > 0 && owner) {
    if (owner.stats) owner.stats.damage += dealt;
    if (owner.isFighter && !hit.finisher && !hit.counter) addGauge(owner, W.balance, dealt * W.balance.finisherGauge.dealt);
    if (W.hud && W.player && (owner === W.player || target === W.player)) {
      W.hud.damageNumber(new THREE.Vector3(target.pos.x, target.pos.y + (target.height ?? 2) + 0.3, target.pos.z), dealt, W.camera, target === W.player);
    }
    W.netDamage?.(owner, target, dealt);
  }
  return dealt;
}

// 前方の扇形に当てる
export function meleeSwing(W, owner, o) {
  const x = o.x ?? owner.pos.x, z = o.z ?? owner.pos.z, y = o.y ?? owner.pos.y;
  const facing = o.facing ?? owner.facing;
  const cosHalf = Math.cos(((o.angle ?? 90) / 2) * Math.PI / 180);
  const fx = Math.sin(facing), fz = Math.cos(facing);
  let hits = 0;
  for (const t of (o.targets ?? hostilesOf(W, owner))) {
    const dx = t.pos.x - x, dz = t.pos.z - z;
    const dist = Math.hypot(dx, dz);
    if (dist > o.range + t.radius || !vertOk(y, t)) continue;
    if (dist > 0.6 && (dx * fx + dz * fz) / dist < cosHalf) continue;
    if (dealHit(W, owner, t, o) > 0) hits++;
  }
  if (!o.quiet) W.effects.slash(x, y, z, facing, o.range, o.angle ?? 90, hex(o.color));
  return hits;
}

// 円の範囲に当てる
export function areaHit(W, owner, x, z, radius, hit, y = null) {
  let hits = 0;
  for (const t of hostilesOf(W, owner)) {
    if (Math.hypot(t.pos.x - x, t.pos.z - z) > radius + t.radius) continue;
    if (y !== null && !vertOk(y, t, 1.5)) continue;
    if (dealHit(W, owner, t, hit) > 0) hits++;
  }
  return hits;
}

// 弾を撃つ
export function fireProjectile(W, owner, o) {
  const from = o.from ?? owner;
  const dir = (o.facing ?? from.facing ?? owner.facing) + (o.angleOffset ?? 0);
  const sx = Math.sin(dir), sz = Math.cos(dir);
  const time = o.range / o.speed;
  const p = {
    id: nextId++, owner, x: from.pos.x + sx * 0.7, y: from.pos.y + 1.2, z: from.pos.z + sz * 0.7,
    vx: sx * o.speed, vz: sz * o.speed, vy: o.gravity ? (P_GRAVITY * time) / 2 : 0,
    gravity: !!o.gravity, life: time, size: o.size ?? (o.explode ? 0.4 : 0.22), explode: o.explode ?? 0, color: hex(o.color),
    hit: { damage: o.damage, stun: o.stun, burn: o.burn, finisher: o.finisher, knock: o.explode ? 4 : 1 },
    mesh: W.effects.bullet(hex(o.color), o.size ?? (o.explode ? 0.4 : 0.22))
  };
  p.mesh.position.set(p.x, p.y, p.z);
  W.combat.projectiles.push(p);
}

function explodeAt(W, p) {
  areaHit(W, p.owner, p.x, p.z, p.explode, p.hit, p.y - 1);
  W.effects.ring(p.x, p.z, p.explode, p.color);
}

// 技を使う
export function executeMove(W, f, move, opts = {}) {
  const mult = f.attackMult() * (opts.bonus ?? 1);
  const dmg = (move.damage ?? 0) * mult;
  const color = hex(move.color);
  const finisher = !!opts.finisher;
  const hit = { damage: dmg, stun: move.stun, burn: move.burn, finisher, knock: finisher ? 5 : 2 };
  const fx = () => Math.sin(f.facing), fz = () => Math.cos(f.facing);

  switch (move.shape) {
    case 'arc':
      meleeSwing(W, f, { ...hit, range: move.range, angle: move.angle, color });
      break;
    case 'multi':
      for (let i = 0; i < move.hits; i++) {
        schedule(W, i * move.interval, () => {
          if (!f.alive) return;
          meleeSwing(W, f, { ...hit, knock: i === move.hits - 1 ? hit.knock : 0.3, range: move.range, angle: move.angle, color, quiet: i % 2 === 1 });
        });
      }
      break;
    case 'dash': {
      const t = 0.25, seen = new Set();
      W.effects.ring(f.pos.x, f.pos.z, 1.5, color);
      f.forced = {
        vx: fx() * move.distance / t, vz: fz() * move.distance / t, t,
        onTick: (me) => {
          if (dmg <= 0) return;
          for (const tg of hostilesOf(W, me)) {
            if (seen.has(tg) || Math.hypot(tg.pos.x - me.pos.x, tg.pos.z - me.pos.z) > 1.6 + tg.radius || !vertOk(me.pos.y, tg)) continue;
            seen.add(tg);
            dealHit(W, me, tg, hit);
          }
        },
        onEnd: (me) => W.effects.slash(me.pos.x, me.pos.y, me.pos.z, me.facing, 2.5, 120, color)
      };
      break;
    }
    case 'leap': {
      const t = 0.55;
      f.velY = (W.balance.gravity * t) / 2;
      f.onGround = false;
      f.forced = {
        vx: fx() * move.distance / t, vz: fz() * move.distance / t, t,
        onEnd: (me) => {
          if (!me.alive) return;
          areaHit(W, me, me.pos.x, me.pos.z, move.radius, hit);
          W.effects.ring(me.pos.x, me.pos.z, move.radius, color, 0.6);
          if (finisher) W.effects.pillar(me.pos.x, me.pos.y, me.pos.z, color);
        }
      };
      break;
    }
    case 'blink': {
      // 建物の手前まで一瞬で移動
      const sx = fx(), sz = fz();
      let d = 0;
      const tall = W.stage.boxes.filter(b => b.top > f.pos.y + 0.6);
      while (d < move.distance) {
        const nx = f.pos.x + sx * (d + 0.5), nz = f.pos.z + sz * (d + 0.5);
        if (tall.some(b => nx > b.minX - 0.5 && nx < b.maxX + 0.5 && nz > b.minZ - 0.5 && nz < b.maxZ + 0.5)) break;
        d += 0.5;
      }
      W.effects.ring(f.pos.x, f.pos.z, 1.2, color);
      f.pos.x += sx * d; f.pos.z += sz * d;
      clampToMap(f.pos, W.stage.halfW, W.stage.halfD);
      W.effects.ring(f.pos.x, f.pos.z, 1.2, color);
      break;
    }
    case 'area': {
      const ahead = move.ahead ?? 0;
      const cx = f.pos.x + fx() * ahead, cz = f.pos.z + fz() * ahead, cy = f.pos.y;
      const go = () => {
        areaHit(W, f, cx, cz, move.radius, hit, ahead ? null : cy);
        W.effects.ring(cx, cz, move.radius, color, 0.5);
        if (finisher) W.effects.pillar(cx, cy, cz, color);
      };
      if (move.delay) { W.effects.warn(cx, cz, move.radius, color, move.delay); schedule(W, move.delay, go); }
      else go();
      break;
    }
    case 'beam': {
      const x = f.pos.x, z = f.pos.z, y = f.pos.y, face = f.facing;
      for (const t of hostilesOf(W, f)) {
        if (inBeam(x, z, face, move.range, move.width + t.radius * 2, t.pos.x, t.pos.z) && vertOk(y, t, 1)) dealHit(W, f, t, hit);
      }
      W.effects.beam(x, z, face, move.range, move.width, color);
      break;
    }
    case 'projectile': {
      const count = move.count ?? 1;
      const one = (off) => fireProjectile(W, f, { ...hit, speed: move.speed, range: move.range, gravity: move.gravity, explode: move.explode, color, angleOffset: off });
      if (move.interval) {
        for (let i = 0; i < count; i++) schedule(W, i * move.interval, () => { if (f.alive) one((Math.random() - 0.5) * 0.06); });
      } else {
        const spread = ((move.spread ?? 0) * Math.PI) / 180;
        for (let i = 0; i < count; i++) one(count > 1 ? (i / (count - 1) - 0.5) * spread : 0);
      }
      break;
    }
    case 'buff':
      f.buffs.push({ until: W.time + move.duration, mult: move.mult, counter: move.counter, reveal: move.reveal, color: move.color });
      W.effects.ring(f.pos.x, f.pos.z, 2, color);
      break;
    case 'heal':
      f.heal(move.heal);
      W.effects.ring(f.pos.x, f.pos.z, 1.8, color);
      break;
    case 'deploy':
      for (let i = 0; i < (move.count ?? 1); i++) {
        const a = f.facing + (i - ((move.count ?? 1) - 1) / 2) * 0.9;
        addDeployable(W, f, move, f.pos.x + Math.sin(a) * 1.6, f.pos.z + Math.cos(a) * 1.6, dmg, color);
      }
      break;
  }
}

// ── 設置物（タレット・地雷・眷属） ──
// 設置物の見た目（クライアントでも使う）
export function deployMesh(kind, color) {
  const g = new THREE.Group();
  let height = 1;
  if (kind === 'turret') {
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.45, 0.8, 10), toon(0x455a64));
    base.position.y = 0.4;
    const gun = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.25, 0.8), toon(color));
    gun.position.set(0, 0.9, 0.3);
    g.add(base, gun);
  } else if (kind === 'mine') {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.15, 12), toon(color));
    m.position.y = 0.08;
    g.add(m);
    height = 0.2;
  } else {
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.4, 10, 8), toon(color));
    body.position.y = 0.45;
    const horn = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.35, 6), toon(0xfff3e0));
    horn.position.y = 0.9;
    g.add(body, horn);
  }
  return { g, height };
}

function addDeployable(W, owner, move, x, z, damage, color) {
  const { g, height } = deployMesh(move.deploy, color);
  g.position.set(x, owner.pos.y, z);
  W.scene.add(g);
  W.combat.deployables.push({
    id: nextId++, kind: move.deploy, owner, team: owner.team, pos: new THREE.Vector3(x, owner.pos.y, z), facing: owner.facing,
    life: move.life ?? 10, cd: 0.6, armed: 1, damage, radius: move.radius ?? 3, color, mesh: g, height
  });
}

function nearestHostile(W, d, range, needSight) {
  let best = null, bd = range;
  for (const t of hostilesOf(W, d.owner)) {
    const dist = Math.hypot(t.pos.x - d.pos.x, t.pos.z - d.pos.z);
    if (dist < bd && (!needSight || !lineBlocked(d.pos.x, d.pos.z, t.pos.x, t.pos.z, W.stage.boxes, d.pos.y + 1))) { bd = dist; best = t; }
  }
  return best;
}

// 毎フレーム：予約した攻撃・弾・設置物
export function updateCombat(W, dt) {
  const C = W.combat;
  for (let i = C.scheduled.length - 1; i >= 0; i--) {
    if (W.time >= C.scheduled[i].at) { const s = C.scheduled[i]; C.scheduled.splice(i, 1); s.fn(); }
  }

  for (let i = C.projectiles.length - 1; i >= 0; i--) {
    const p = C.projectiles[i];
    p.life -= dt;
    p.x += p.vx * dt; p.z += p.vz * dt;
    if (p.gravity) { p.vy -= P_GRAVITY * dt; p.y += p.vy * dt; }
    p.mesh.position.set(p.x, p.y, p.z);
    let done = p.life <= 0 || p.y < 0;
    if (!done) {
      for (const t of hostilesOf(W, p.owner)) {
        if (Math.hypot(t.pos.x - p.x, t.pos.z - p.z) < t.radius + 0.35 && p.y > t.pos.y - 0.2 && p.y < t.pos.y + (t.height ?? 2) + 0.3) {
          if (!p.explode) dealHit(W, p.owner, t, p.hit);
          done = true; break;
        }
      }
    }
    if (!done) done = W.stage.boxes.some(b => p.y < b.top && p.x > b.minX && p.x < b.maxX && p.z > b.minZ && p.z < b.maxZ);
    if (done) {
      if (p.explode) explodeAt(W, p);
      W.effects.remove(p.mesh);
      C.projectiles.splice(i, 1);
    }
  }

  for (let i = C.deployables.length - 1; i >= 0; i--) {
    const d = C.deployables[i];
    d.life -= dt; d.cd -= dt; d.armed -= dt;
    let remove = d.life <= 0 || !d.owner.alive;
    if (!remove && d.kind === 'turret' && d.cd <= 0) {
      const t = nearestHostile(W, d, 18, true);
      if (t) {
        d.facing = Math.atan2(t.pos.x - d.pos.x, t.pos.z - d.pos.z);
        d.mesh.rotation.y = d.facing;
        fireProjectile(W, d.owner, { from: d, facing: d.facing, damage: d.damage, speed: 36, range: 20, color: d.color, size: 0.15 });
        d.cd = 0.6;
      }
    } else if (!remove && d.kind === 'mine' && d.armed <= 0) {
      const t = nearestHostile(W, d, 1.6, false);
      if (t) {
        areaHit(W, d.owner, d.pos.x, d.pos.z, d.radius, { damage: d.damage, knock: 4 });
        W.effects.ring(d.pos.x, d.pos.z, d.radius, d.color);
        remove = true;
      }
    } else if (!remove && d.kind === 'minion') {
      const t = nearestHostile(W, d, 16, false);
      if (t) {
        const dx = t.pos.x - d.pos.x, dz = t.pos.z - d.pos.z, dist = Math.hypot(dx, dz);
        d.facing = Math.atan2(dx, dz);
        if (dist > 1.3) { d.pos.x += (dx / dist) * 5 * dt; d.pos.z += (dz / dist) * 5 * dt; }
        else if (d.cd <= 0) { dealHit(W, d.owner, t, { damage: d.damage }); d.cd = 1; }
        resolveWalls(d.pos, 0, W.stage.boxes, 0.4);
        d.mesh.position.set(d.pos.x, 0, d.pos.z);
        d.mesh.rotation.y = d.facing;
      }
    }
    if (remove) { W.scene.remove(d.mesh); C.deployables.splice(i, 1); }
  }
}

export function clearCombat(W) {
  for (const p of W.combat.projectiles) W.effects.remove(p.mesh);
  for (const d of W.combat.deployables) W.scene.remove(d.mesh);
  W.combat.projectiles.length = 0; W.combat.deployables.length = 0; W.combat.scheduled.length = 0;
}
