// 技の動き（moves.json の shape ごと）・弾・設置物・ダメージのやり取り
import * as THREE from 'three';
import { inBeam, lineBlocked, resolveWalls, clampToMap } from '../core/physics.js';
import { addGauge, buffValue, isBehind, distToSegment, tribeChill } from '../core/rules.js';
import { toon } from '../render/toon.js';
import { createCharacter } from '../render/character.js';

const hex = (c) => (typeof c === 'string' ? parseInt(c.replace('#', ''), 16) : (c ?? 0xffffff));
const P_GRAVITY = 20;
let nextId = 1;

// 当たった相手にかかる効果（どの技にもつけられる。指示書 4-2「当たったときの効果」）
const HIT_KEYS = ['stun', 'burn', 'slow', 'slowTime', 'freeze', 'knockup', 'pull', 'blind', 'drain', 'weaken', 'healBlock', 'invert', 'cdUp'];
// 自分にかける効果（shape: buff で使う。指示書 4-2「自分にかける効果」）
const BUFF_KEYS = ['stealth', 'breakOnAttack', 'glide', 'hover', 'flight', 'projectileBlock', 'projDefense', 'superArmor', 'shieldHits', 'evadeHits',
  'backstab', 'nextHitMult', 'berserk', 'atkSpeed', 'contactSlow', 'taunt', 'invulnerable', 'root', 'reveal', 'autoFire', 'push', 'counter'];
// 数字なら「その秒数だけ」かかる効果（buff 以外の技についているときも使う）
const TIMED_SELF_KEYS = ['stealth', 'hover', 'invulnerable', 'projectileBlock', 'superArmor'];

const pickKeys = (src, keys) => { const o = {}; for (const k of keys) if (src[k] !== undefined) o[k] = src[k]; return o; };

export function createCombat() {
  return { projectiles: [], scheduled: [], deployables: [] };
}

// 攻撃してよい相手の一覧（ライダー・怪人どうしは全員が敵。ゲート側はキャラクターだけをねらう）
// 壁や分身など、こわせる設置物（takeHit を持つもの）も入る
export function hostilesOf(W, owner) {
  const out = [];
  for (const f of W.fighters) if (f.alive && f !== owner && f.team !== owner.team) out.push(f);
  if (owner.isFighter) for (const e of W.enemies) if (e.alive && e.team !== owner.team && !e.hidden) out.push(e); // 地中のボスはねらえない
  for (const d of W.combat.deployables) if (d.takeHit && d.alive && d.team !== owner.team) out.push(d);
  return out;
}

const vertOk = (y, t, extra = 0) => t.pos.y - 1.2 - extra <= y && y <= t.pos.y + (t.height ?? 2) + extra;

export function schedule(W, delay, fn) {
  W.combat.scheduled.push({ at: W.time + delay, fn });
}

// ダメージを与える（ゲージ・ダメージの数字・記録もここで）
export function dealHit(W, owner, target, hit) {
  if (!target?.alive) return 0;
  let h = hit;
  // 攻撃した人の効果：背後から×、次の1発だけ×
  if (owner?.isFighter && hit.damage > 0) {
    let m = 1;
    const behind = isBehind(owner, target);
    const bs = buffValue(owner.buffs, 'backstab', W.time);
    if (bs && behind) m *= bs;
    if (hit.backstabMult && behind) m *= hit.backstabMult;
    const nh = owner.buffs.find(b => b.until > W.time && b.nextHitMult);
    if (nh) { m *= nh.nextHitMult; nh.until = 0; }
    if (m !== 1) h = { ...hit, damage: hit.damage * m };
  }
  const dealt = target.takeHit({ ...h, from: owner });
  if (dealt > 0) {
    W.emit?.('damage', { from: owner, to: target, amount: dealt, hit: h });
    // 背後から：連打する技は、同じ相手に1回の技で1回だけ数える
    if (owner?.isFighter && isBehind(owner, target) && !hit.cast?.behind?.has(target)) {
      if (hit.cast) (hit.cast.behind ??= new Set()).add(target);
      W.emit?.('backstab', { from: owner, to: target, hit: h });
    }
    if (hit.cast && !hit.cast.targets.has(target)) { hit.cast.targets.add(target); W.emit?.('castHit', { from: owner, cast: hit.cast, count: hit.cast.targets.size }); }
  }
  if (dealt > 0 && owner) {
    if (owner.stats) owner.stats.damage += dealt;
    if (owner.isFighter && !hit.finisher && !hit.counter) addGauge(owner, W.balance, dealt * W.balance.finisherGauge.dealt);
    if (hit.drain && owner.heal) owner.heal(dealt * hit.drain);
    // 北の怪人：当てた相手を少し遅くする
    const chill = owner.mode === 'kaijin' && tribeChill(owner.kaijin, W.weather, W.balance);
    if (chill && target.applySlow) target.applySlow(chill.slow, chill.time);
    // 触れた相手を遅くする（氷の鎧など）
    const cs = target.buffs && buffValue(target.buffs, 'contactSlow', W.time);
    if (cs && hit.melee && owner.applySlow) owner.applySlow(cs, 2);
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
    if (dealHit(W, owner, t, { ...o, melee: true }) > 0) hits++;
  }
  if (!o.quiet) W.effects.slash(x, y, z, facing, o.range, o.angle ?? 90, hex(o.color));
  return hits;
}

// 円の範囲に当てる（引き寄せは円の中心へ）
export function areaHit(W, owner, x, z, radius, hit, y = null) {
  let hits = 0;
  const h = hit.pull ? { ...hit, pullFrom: { x, z } } : hit;
  for (const t of hostilesOf(W, owner)) {
    if (Math.hypot(t.pos.x - x, t.pos.z - z) > radius + t.radius) continue;
    if (y !== null && !vertOk(y, t, 1.5)) continue;
    if (dealHit(W, owner, t, h) > 0) hits++;
  }
  return hits;
}

// 弾を撃つ
export function fireProjectile(W, owner, o) {
  const from = o.from ?? owner;
  const dir = (o.facing ?? from.facing ?? owner.facing) + (o.angleOffset ?? 0);
  const sx = Math.sin(dir), sz = Math.cos(dir);
  const time = o.range / o.speed;
  const size = o.size ?? (o.explode ? 0.4 : 0.22);
  const p = {
    id: nextId++, owner, x: (o.x ?? from.pos.x) + sx * 0.7, y: o.y ?? from.pos.y + 1.2, z: (o.z ?? from.pos.z) + sz * 0.7,
    vx: sx * o.speed, vz: sz * o.speed, vy: o.gravity ? (P_GRAVITY * time) / 2 : 0, speed: o.speed,
    gravity: !!o.gravity, life: time, size, explode: o.explode ?? 0, color: hex(o.color),
    pierce: !!o.pierce, homing: o.homing ?? 0, split: o.split ?? 0, hitSet: o.pierce ? new Set() : null,
    // 投げる武器：fuse 秒で爆発（地面や壁で止まって待つ）、sticky はくっつく、blindRadius は閃光
    fuse: o.fuse ?? 0, sticky: !!o.sticky, blindRadius: o.blindRadius ?? 0, blind: o.blind ?? 0, rest: false, stuck: null,
    falloff: !!o.falloff, sx: 0, sz: 0, range: o.range,
    hit: { ...pickKeys(o, HIT_KEYS), damage: o.damage, finisher: o.finisher, knock: o.explode ? 4 : (o.knock ?? 1), projectile: true, backstabMult: o.backstabMult, move: o.move, kick: o.kick, cast: o.cast, source: o.source },
    mesh: W.effects.bullet(hex(o.color), size)
  };
  if (p.fuse && p.gravity) {
    // 投げた物は range 先の地面に落ちるように、飛ぶ時間 T を決めて横と上の速さを決め直す
    const T = Math.max(0.45, o.range / o.speed), h = p.y - (o.groundY ?? from.pos.y);
    const v = o.range / T;
    p.vx = sx * v; p.vz = sz * v;
    p.vy = (P_GRAVITY * T * T / 2 - h) / T;
  }
  p.sx = p.x; p.sz = p.z;
  if (p.fuse) p.life = p.fuse;
  p.mesh.position.set(p.x, p.y, p.z);
  W.combat.projectiles.push(p);
  return p;
}

function explodeAt(W, p) {
  areaHit(W, p.owner, p.x, p.z, p.explode, p.hit, p.y - 1);
  W.effects.ring(p.x, p.z, p.explode, p.color);
}

// 閃光弾：blindRadius の中で、光の方を向いていて、建物にさえぎられていない相手が目くらまし
function flashAt(W, p) {
  W.effects.ring(p.x, p.z, p.blindRadius, 0xffffff, 0.5);
  W.effects.pillar(p.x, p.y, p.z, 0xffffff);
  for (const t of hostilesOf(W, p.owner)) {
    if (!t.isFighter) continue;
    const dx = p.x - t.pos.x, dz = p.z - t.pos.z, d = Math.hypot(dx, dz);
    if (d > p.blindRadius) continue;
    const looking = d < 1.5 || (dx * Math.sin(t.facing) + dz * Math.cos(t.facing)) / d > 0; // 前の半分
    if (!looking || lineBlocked(t.pos.x, t.pos.z, p.x, p.z, W.stage.boxes, t.pos.y + 1.5)) continue;
    t.blindUntil = Math.max(t.blindUntil, W.time + p.blind);
    W.tell?.(t, '閃光で目がくらんだ！');
  }
}

// 投げた物の時間切れ（爆発・閃光）
function detonate(W, p) {
  if (p.blindRadius) flashAt(W, p);
  else if (p.explode) explodeAt(W, p);
}

// 当たった（または消えた）弾が小さな弾に分かれる
function splitAt(W, p) {
  for (let i = 0; i < p.split; i++) {
    const a = (i / p.split) * Math.PI * 2;
    fireProjectile(W, p.owner, { x: p.x, y: p.y, z: p.z, from: p.owner, facing: a, damage: p.hit.damage * 0.2, speed: 18, range: 8, color: p.color, size: 0.15 });
  }
}

// 建物の手前まで、向いている方へ瞬間移動
function blinkForward(W, f, dir, distance) {
  const sx = Math.sin(dir), sz = Math.cos(dir);
  let d = 0;
  const tall = W.stage.boxes.filter(b => b.top > f.pos.y + 0.6);
  while (d < distance) {
    const nx = f.pos.x + sx * (d + 0.5), nz = f.pos.z + sz * (d + 0.5);
    if (tall.some(b => nx > b.minX - 0.5 && nx < b.maxX + 0.5 && nz > b.minZ - 0.5 && nz < b.maxZ + 0.5)) break;
    d += 0.5;
  }
  f.pos.x += sx * d; f.pos.z += sz * d;
  clampToMap(f.pos, W.stage.halfW, W.stage.halfD);
}

// range 以内で一番近い相手の背後へ。いなければ前へ distance
function blinkBehind(W, f, move, color) {
  W.effects.ring(f.pos.x, f.pos.z, 1.2, color);
  let best = null, bd = move.range ?? 10;
  for (const t of hostilesOf(W, f)) {
    if (!t.isFighter && !t.mobile && t.kind !== 'boss') continue;
    const d = Math.hypot(t.pos.x - f.pos.x, t.pos.z - f.pos.z);
    if (d < bd) { bd = d; best = t; }
  }
  if (best) {
    const tf = best.facing ?? 0, back = 1.2 + (best.radius ?? 0.5);
    f.pos.x = best.pos.x - Math.sin(tf) * back;
    f.pos.z = best.pos.z - Math.cos(tf) * back;
    f.facing = Math.atan2(best.pos.x - f.pos.x, best.pos.z - f.pos.z);
    resolveWalls(f.pos, f.pos.y, W.stage.boxes);
    clampToMap(f.pos, W.stage.halfW, W.stage.halfD);
  } else blinkForward(W, f, f.facing, move.distance ?? 6);
  W.effects.ring(f.pos.x, f.pos.z, 1.2, color);
  return best;
}

// 技を使う
export function executeMove(W, f, moveIn, opts = {}) {
  const finisher = !!opts.finisher;
  const bonusFx = finisher && f.form?.finisherBonus?.fx;
  let move = moveIn;
  // 別フォームの必殺技の追加効果（威力×1.15 はそのまま。指示書 4-2）
  if (bonusFx === 'windBlade') move = { ...move, radius: move.radius && move.radius * 1.2, range: move.range && move.range * 1.2, width: move.width && move.width * 1.2 };
  let mult = f.attackMult() * (opts.bonus ?? 1);
  if (bonusFx === 'airBoost' && !f.onGround) mult *= 1.1;
  if (bonusFx === 'lowHpBoost') mult *= 1 + 0.2 * (1 - f.healthRatio());
  const dmg = (move.damage ?? 0) * mult;
  const color = hex(move.color);
  // move・kick・cast はできごと（チャレンジの判定）のため。cast：この1回で当たった相手
  const hit = { ...pickKeys(move, HIT_KEYS), damage: dmg, finisher, knock: move.knock ?? (finisher ? 5 : 2), move: move.id, kick: !!move.kick, cast: { move: move.id, targets: new Set() } };
  if (bonusFx === 'bigKnock') hit.knock *= 2;
  if (bonusFx === 'backstab') hit.backstabMult = 1.2;
  if (bonusFx === 'slowOnHit') { hit.slow = 0.3; hit.slowTime = 3; }
  if (bonusFx === 'guard') f.buffs.push({ until: W.time + 1.5, mult: { defense: 0.5 } });
  if (bonusFx === 'healAlly') f.heal(20);
  const fx = () => Math.sin(f.facing), fz = () => Math.cos(f.facing);
  const fwd = (d) => ({ x: f.pos.x + fx() * d, z: f.pos.z + fz() * d });

  switch (move.shape) {
    case 'arc':
      meleeSwing(W, f, { ...hit, range: move.range, angle: move.angle, color });
      break;
    case 'multi':
      for (let i = 0; i < move.hits; i++) {
        schedule(W, i * move.interval, () => {
          if (!f.alive) return;
          if (move.advance) { // 1発ごとに前へ進む
            f.pos.x += fx() * move.advance; f.pos.z += fz() * move.advance;
            resolveWalls(f.pos, f.pos.y, W.stage.boxes);
          }
          const last = i === move.hits - 1;
          const h = { ...hit, knock: last ? hit.knock : 0.3 };
          if (last && move.freezeLast) h.freeze = move.freezeLast;
          meleeSwing(W, f, { ...h, range: move.range, angle: move.angle, color, quiet: i % 2 === 1 });
          if (last && move.poisonCloud) { const p = fwd(2); addZone(W, f, p.x, p.z, move.poisonCloud, 5, { dps: 5 }, 0x76ff03); }
        });
      }
      break;
    case 'dash': {
      const t = 0.25, seen = new Set();
      const dir = () => f.facing + (move.backward ? Math.PI : 0);
      const once = (left) => {
        W.effects.ring(f.pos.x, f.pos.z, 1.5, color);
        if (move.guard) f.buffs.push({ until: W.time + t + 0.2, mult: { defense: move.guard } });
        f.forced = {
          vx: Math.sin(dir()) * move.distance / t, vz: Math.cos(dir()) * move.distance / t, t,
          onTick: (me) => {
            if (dmg <= 0) return;
            for (const tg of hostilesOf(W, me)) {
              if (seen.has(tg) || Math.hypot(tg.pos.x - me.pos.x, tg.pos.z - me.pos.z) > 1.6 + tg.radius || !vertOk(me.pos.y, tg)) continue;
              seen.add(tg);
              dealHit(W, me, tg, hit);
            }
          },
          onEnd: (me) => {
            W.effects.slash(me.pos.x, me.pos.y, me.pos.z, me.facing, 2.5, 120, color);
            if (left > 1 && me.alive) { seen.clear(); once(left - 1); } // 続けて何回か突進する
          }
        };
      };
      once(move.repeat ?? 1);
      break;
    }
    case 'leap': {
      const t = 0.55;
      if (move.preStun) { // 跳ぶ前に正面の相手をしびれさせる
        meleeSwing(W, f, { damage: 0, stun: move.preStun, range: 4, angle: 100, color, quiet: true });
        W.effects.ring(f.pos.x, f.pos.z, 3, color, 0.3);
      }
      f.velY = (W.balance.gravity * t) / 2;
      f.onGround = false;
      f.forced = {
        vx: fx() * move.distance / t, vz: fz() * move.distance / t, t,
        onEnd: (me) => {
          if (!me.alive) return;
          areaHit(W, me, me.pos.x, me.pos.z, move.radius, hit);
          W.effects.ring(me.pos.x, me.pos.z, move.radius, color, 0.6);
          for (let r = 1; r < (move.rings ?? 1); r++) { // 衝撃波を何回か広げる（見た目）
            schedule(W, r * 0.2, () => W.effects.ring(me.pos.x, me.pos.z, move.radius * (1 + r * 0.35), color, 0.5));
          }
          if (move.iceLine) iceLine(W, me, move.iceLine, color);
          if (finisher) W.effects.pillar(me.pos.x, me.pos.y, me.pos.z, color);
        }
      };
      break;
    }
    case 'blink': {
      W.effects.ring(f.pos.x, f.pos.z, 1.2, color);
      blinkForward(W, f, f.facing, move.distance);
      W.effects.ring(f.pos.x, f.pos.z, move.radius ?? 1.2, color);
      if (move.radius && dmg > 0) areaHit(W, f, f.pos.x, f.pos.z, move.radius, hit);
      break;
    }
    case 'blink_behind':
      blinkBehind(W, f, move, color);
      break;
    case 'blink_strike': {
      blinkBehind(W, f, move, color);
      for (let i = 0; i < Math.min(move.clones ?? 0, 9); i++) { // 分身（見た目）
        const a = (i / Math.max(1, move.clones)) * Math.PI * 2;
        W.effects.ring(f.pos.x + Math.sin(a) * 2, f.pos.z + Math.cos(a) * 2, 0.8, color, 0.4);
      }
      areaHit(W, f, f.pos.x, f.pos.z, move.radius, hit);
      W.effects.ring(f.pos.x, f.pos.z, move.radius, color, 0.6);
      if (finisher) W.effects.pillar(f.pos.x, f.pos.y, f.pos.z, color);
      break;
    }
    case 'jump': {
      if (!f.onGround && !move.air) break;
      f.velY = W.balance.jumpSpeed * (move.boost ?? 1.5);
      f.onGround = false;
      W.effects.ring(f.pos.x, f.pos.z, move.radius ?? 1.5, color, 0.4);
      if (dmg > 0) areaHit(W, f, f.pos.x, f.pos.z, move.radius ?? 2.5, hit);
      break;
    }
    case 'dive': {
      const t = f.onGround ? 0.25 : 0.35;
      const dist = f.onGround ? move.distance * 0.6 : move.distance;
      if (!f.onGround) f.velY = -Math.max(10, f.pos.y / t);
      f.forced = {
        vx: fx() * dist / t, vz: fz() * dist / t, t,
        onEnd: (me) => {
          if (!me.alive) return;
          areaHit(W, me, me.pos.x, me.pos.z, move.radius ?? 2.5, hit);
          W.effects.ring(me.pos.x, me.pos.z, move.radius ?? 2.5, color, 0.5);
        }
      };
      break;
    }
    case 'rewind': {
      const target = W.time - (move.seconds ?? 3);
      const hist = f.history ?? [];
      const past = hist.find(h => h.t >= target) ?? hist[0];
      if (past) {
        W.effects.ring(f.pos.x, f.pos.z, 1.5, color);
        f.pos.set(past.x, past.y, past.z);
        f.velY = 0;
        W.effects.pillar(f.pos.x, f.pos.y, f.pos.z, color);
      }
      break;
    }
    case 'area': {
      const ahead = move.ahead ?? 0;
      const cx = f.pos.x + fx() * ahead, cz = f.pos.z + fz() * ahead, cy = f.pos.y;
      const times = move.repeat ?? 1;
      const go = () => {
        areaHit(W, f, cx, cz, move.radius, times > 1 ? { ...hit, damage: hit.damage / times } : hit, ahead ? null : cy);
        W.effects.ring(cx, cz, move.radius, color, 0.5);
        if (finisher) W.effects.pillar(cx, cy, cz, color);
        if (move.leaveZone) addZone(W, f, cx, cz, move.radius, move.leaveZone.life ?? 5, move.leaveZone, color);
      };
      const first = move.delay ?? 0;
      if (first) W.effects.warn(cx, cz, move.radius, color, first);
      for (let i = 0; i < times; i++) {
        const at = first + i * 0.5;
        if (at > 0) schedule(W, at, () => { if (f.alive || i === 0) go(); }); else go();
      }
      break;
    }
    case 'beam': {
      const x = f.pos.x, z = f.pos.z, y = f.pos.y, face = f.facing;
      const sweep = ((move.sweep ?? 0) * Math.PI) / 180;
      const angles = sweep ? [-0.5, -0.25, 0, 0.25, 0.5].map(k => face + k * sweep) : [face];
      const hitOnce = new Set();
      for (const a of angles) {
        for (const t of hostilesOf(W, f)) {
          if (hitOnce.has(t)) continue;
          if (inBeam(x, z, a, move.range, move.width + t.radius * 2, t.pos.x, t.pos.z) && vertOk(y, t, 1)) { hitOnce.add(t); dealHit(W, f, t, hit); }
        }
        W.effects.beam(x, z, a, move.range, move.width, color);
      }
      break;
    }
    case 'projectile': {
      // charge（ためて撃つ）は、今はためずに最大の威力で撃つ
      const count = move.count ?? 1;
      const one = (off) => fireProjectile(W, f, {
        ...hit, speed: move.speed, range: move.range, gravity: move.gravity, explode: move.explode, color, angleOffset: off,
        pierce: move.pierce, homing: move.homing, split: move.split
      });
      if (move.interval) {
        for (let i = 0; i < count; i++) schedule(W, i * move.interval, () => { if (f.alive) one((Math.random() - 0.5) * 0.06); });
      } else {
        const spread = ((move.spread ?? 0) * Math.PI) / 180;
        for (let i = 0; i < count; i++) one(count > 1 ? (i / (count - 1) - 0.5) * spread : 0);
      }
      break;
    }
    case 'buff': {
      const b = { until: W.time + (move.duration ?? 5), mult: move.mult, color: move.color, ...pickKeys(move, BUFF_KEYS) };
      for (const k of TIMED_SELF_KEYS) {
        if (typeof move[k] === 'number' && move.duration && move[k] !== move.duration) {
          delete b[k];
          f.buffs.push({ until: W.time + move[k], [k]: true });
        }
      }
      if (b.shieldHits) b.hitsLeft = b.shieldHits;
      if (b.evadeHits) b.hitsLeft = b.evadeHits;
      if (b.autoFire) b.fireTimer = 0;
      f.buffs.push(b);
      W.effects.ring(f.pos.x, f.pos.z, 2, color);
      break;
    }
    case 'heal':
      if (move.over) f.buffs.push({ until: W.time + move.over, regen: move.heal / move.over, color: move.color });
      else f.heal(move.heal);
      W.effects.ring(f.pos.x, f.pos.z, 1.8, color);
      break;
    case 'deploy':
      for (let i = 0; i < (move.count ?? 1); i++) {
        const a = f.facing + (i - ((move.count ?? 1) - 1) / 2) * 0.9;
        const dist = move.deploy === 'wall' ? 2.2 : move.deploy === 'zone' || move.deploy === 'smoke' ? (move.radius ?? 3) * 0.6 : 1.6;
        addDeployable(W, f, move, f.pos.x + Math.sin(a) * dist, f.pos.z + Math.cos(a) * dist, dmg, color, mult);
      }
      break;
  }

  // 技を出した人への効果（どの形の技にもつけられる）
  if (move.shape !== 'buff') {
    for (const k of TIMED_SELF_KEYS) if (move[k]) f.buffs.push({ until: W.time + (typeof move[k] === 'number' ? move[k] : 2), [k]: true });
  }
  if (move.healSelf) f.heal(move.healSelf);
  if (move.buffSelf) f.buffs.push({ until: W.time + (move.buffSelf.time ?? 5), mult: { attack: move.buffSelf.attack ?? 1 } });
  if (move.guardSelf) f.buffs.push({ until: W.time + 2, mult: { defense: move.guardSelf } });
  if (move.echo) schedule(W, move.echo, () => { if (f.alive) executeMove(W, f, { ...moveIn, echo: 0 }, opts); }); // 同じ攻撃がもう一度

  // 別フォームの必殺技の追加効果（見た目と小さな効果）
  if (bonusFx) finisherBonus(W, f, bonusFx, color);
}

function finisherBonus(W, f, fx, color) {
  const ahead = (d) => ({ x: f.pos.x + Math.sin(f.facing) * d, z: f.pos.z + Math.cos(f.facing) * d });
  const at = ahead(4);
  switch (fx) {
    case 'followSlash': schedule(W, 0.3, () => W.effects.slash(f.pos.x, f.pos.y, f.pos.z, f.facing, 3.5, 160, color)); break;
    case 'explosion': case 'cannon': case 'iceShards': case 'cloneEcho':
      schedule(W, 0.3, () => { W.effects.ring(at.x, at.z, 3, color, 0.5); W.effects.pillar(at.x, 0, at.z, color); }); break;
    case 'lightning': schedule(W, 0.3, () => W.effects.pillar(at.x, 0, at.z, 0xffff8d)); break;
    case 'preDash': W.effects.ring(f.pos.x, f.pos.z, 1.5, color); break;
    case 'hasteAfter': f.buffs.push({ until: W.time + 3, mult: { speed: 1.2 } }); break;
    case 'mines':
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        addDeployable(W, f, { deploy: 'mine', life: 20, radius: 2.5 }, f.pos.x + Math.sin(a) * 1.5, f.pos.z + Math.cos(a) * 1.5, 10, color, 1);
      }
      break;
    case 'leaveStars':
      for (let i = 0; i < 3; i++) {
        const a = f.facing + (i - 1) * 1.2;
        addDeployable(W, f, { deploy: 'star', life: 8 }, f.pos.x + Math.sin(a) * 3, f.pos.z + Math.cos(a) * 3, 8, color, 1);
      }
      break;
    case 'iceWall': schedule(W, 0.2, () => { const p = ahead(2.5); addDeployable(W, f, { deploy: 'wall', width: 4, wallHp: 80, life: 6 }, p.x, p.z, 0, 0xb3e5fc, 1); }); break;
  }
}

// 着地点から前へ氷の柱を並べる（遅くするゾーン）
function iceLine(W, f, o, color) {
  for (let i = 1; i <= (o.count ?? 5); i++) {
    const d = i * (o.gap ?? 2);
    const x = f.pos.x + Math.sin(f.facing) * d, z = f.pos.z + Math.cos(f.facing) * d;
    schedule(W, i * 0.06, () => {
      W.effects.pillar(x, 0, z, color);
      addZone(W, f, x, z, 1.2, 3, { slow: o.slow ?? 0.5 }, 0xb3e5fc);
    });
  }
}

function addZone(W, owner, x, z, radius, life, zone, color) {
  return addDeployable(W, owner, { deploy: 'zone', radius, life, zone }, x, z, 0, color, 1);
}

// ── 設置物 ──
// 設置物の見た目（クライアントでも使う）。size は半径か幅
export function deployMesh(kind, color, size = 1) {
  const g = new THREE.Group();
  let height = 1;
  const glass = (c, o) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, depthWrite: false, side: THREE.DoubleSide });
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
  } else if (kind === 'wall') {
    const m = new THREE.Mesh(new THREE.BoxGeometry(size, 3, 0.6), toon(color));
    m.position.y = 1.5;
    g.add(m);
    height = 3;
  } else if (kind === 'clone') {
    const c = createCharacter({ body: color, accent: 0xffffff });
    c.setLook({ mode: 'rider', color, accentColor: 0xffffff });
    g.add(c.root);
    height = 2;
  } else if (kind === 'smoke') {
    const m = new THREE.Mesh(new THREE.SphereGeometry(size, 16, 10), glass(0x9e9e9e, 0.75));
    m.position.y = size * 0.5;
    g.add(m);
    height = size;
  } else if (kind === 'zone' || kind === 'web') {
    const m = new THREE.Mesh(new THREE.CircleGeometry(size, 32), glass(color, kind === 'web' ? 0.5 : 0.35));
    m.rotation.x = -Math.PI / 2;
    m.position.y = 0.08;
    g.add(m);
    if (kind === 'web') {
      const ring = new THREE.Mesh(new THREE.RingGeometry(size * 0.5, size * 0.55, 24), glass(0xffffff, 0.8));
      ring.rotation.x = -Math.PI / 2; ring.position.y = 0.09;
      g.add(ring);
    }
    height = 0.1;
  } else if (kind === 'star') {
    const m = new THREE.Mesh(new THREE.OctahedronGeometry(0.35, 0), new THREE.MeshBasicMaterial({ color }));
    m.position.y = 1.2;
    g.add(m);
  } else if (kind === 'timebomb') {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.25, 16), toon(color));
    m.rotation.x = Math.PI / 2; m.position.y = 0.6;
    const hand = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.35, 0.05), new THREE.MeshBasicMaterial({ color: 0x111111 }));
    hand.position.set(0, 0.72, 0.14);
    g.add(m, hand);
  } else if (kind === 'tornado') {
    const m = new THREE.Mesh(new THREE.ConeGeometry(size, 4, 16, 1, true), glass(color, 0.45));
    m.rotation.x = Math.PI; m.position.y = 2;
    g.add(m);
    height = 4;
  } else if (kind === 'procession') {
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.4, 10, 8), glass(color, 0.6));
      m.position.set((i - 1) * 0.9, 1, -i * 0.6);
      g.add(m);
    }
    height = 2;
  } else { // minion
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.4, 10, 8), toon(color));
    body.position.y = 0.45;
    const horn = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.35, 6), toon(0xfff3e0));
    horn.position.y = 0.9;
    g.add(body, horn);
  }
  return { g, height };
}

export function addDeployable(W, owner, move, x, z, damage, color, mult = 1) {
  const kind = move.deploy;
  const size = kind === 'wall' ? (move.width ?? 4) : (move.radius ?? 1);
  const { g, height } = deployMesh(kind, color, size);
  const y = kind === 'zone' || kind === 'web' || kind === 'smoke' ? 0 : owner.pos.y;
  g.position.set(x, y, z);
  g.rotation.y = owner.facing;
  W.scene.add(g);
  const d = {
    id: nextId++, kind, owner, team: owner.team, pos: new THREE.Vector3(x, y, z), facing: owner.facing,
    life: move.life ?? (kind === 'timebomb' ? (move.delay ?? 2) : 10), cd: kind === 'zone' ? 0 : 0.6, armed: 1, damage,
    radius: move.radius ?? 3, size, color, mesh: g, height, alive: true, seen: new Set(),
    zone: move.zone ? { ...move.zone, dps: (move.zone.dps ?? 0) * mult } : null, move: move.id,
    stun: move.stun, knockup: move.knockup, speed: move.speed ?? 0
  };
  if (kind === 'wall' || kind === 'clone') {
    // こわせる設置物：壁は人も弾も止める（当たり判定の箱を一時的に足す）
    d.hp = d.maxHp = kind === 'wall' ? (move.wallHp ?? 100) : 40;
    d.radius = kind === 'wall' ? size / 2 : 0.5;
    d.takeHit = (hit) => {
      if (!d.alive) return 0;
      const dealt = Math.min(d.hp, hit.damage ?? 0);
      d.hp -= dealt;
      if (d.hp <= 0) d.alive = false;
      return dealt;
    };
    if (kind === 'clone') { d.isDecoy = true; d.name = owner.name; }
    if (kind === 'wall') {
      d.boxes = [];
      const seg = 0.8, n = Math.ceil(size / seg);
      const rx = Math.cos(owner.facing), rz = -Math.sin(owner.facing); // 向きに対して横方向
      for (let i = 0; i < n; i++) {
        const o = (i - (n - 1) / 2) * seg;
        const bx = x + rx * o, bz = z + rz * o;
        const b = { minX: bx - seg / 2, maxX: bx + seg / 2, minZ: bz - seg / 2, maxZ: bz + seg / 2, top: 3, temp: true };
        d.boxes.push(b);
        W.stage.boxes.push(b);
      }
    }
  }
  W.combat.deployables.push(d);
  return d;
}

function removeDeployable(W, d) {
  d.alive = false;
  if (d.boxes) for (const b of d.boxes) { const i = W.stage.boxes.indexOf(b); if (i >= 0) W.stage.boxes.splice(i, 1); }
  W.scene.remove(d.mesh);
}

// 煙の中にいるか・煙が視線をさえぎるか
export function smokes(W) { return W.combat.deployables.filter(d => d.kind === 'smoke'); }
export function inSmoke(W, x, z) { return smokes(W).some(s => Math.hypot(s.pos.x - x, s.pos.z - z) < s.size); }

function nearestHostile(W, d, range, needSight) {
  let best = null, bd = range;
  for (const t of hostilesOf(W, d.owner)) {
    const dist = Math.hypot(t.pos.x - d.pos.x, t.pos.z - d.pos.z);
    if (dist < bd && (!needSight || !lineBlocked(d.pos.x, d.pos.z, t.pos.x, t.pos.z, W.stage.boxes, d.pos.y + 1))) { bd = dist; best = t; }
  }
  return best;
}

// 自動で撃つ（全砲門展開など）。fighter.js から呼ぶ
export function autoFireAt(W, f, o) {
  let best = null, bd = o.range ?? 22;
  for (const t of hostilesOf(W, f)) {
    if (t.isDecoy || t.kind === 'wall') continue;
    const d = Math.hypot(t.pos.x - f.pos.x, t.pos.z - f.pos.z);
    if (d < bd && !lineBlocked(f.pos.x, f.pos.z, t.pos.x, t.pos.z, W.stage.boxes, f.pos.y + 1.5)) { bd = d; best = t; }
  }
  if (!best) return false;
  fireProjectile(W, f, { facing: Math.atan2(best.pos.x - f.pos.x, best.pos.z - f.pos.z), damage: o.damage * f.attackMult(), speed: 40, range: (o.range ?? 22) + 2, color: 0x69f0ae, size: 0.12 });
  return true;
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
    if (p.homing) { // 近い相手へ少しずつ曲がる
      let best = null, bd = 30;
      for (const t of hostilesOf(W, p.owner)) {
        if (t.kind === 'wall') continue;
        const d = Math.hypot(t.pos.x - p.x, t.pos.z - p.z);
        if (d < bd) { bd = d; best = t; }
      }
      if (best) {
        const cur = Math.atan2(p.vx, p.vz), want = Math.atan2(best.pos.x - p.x, best.pos.z - p.z);
        let diff = Math.atan2(Math.sin(want - cur), Math.cos(want - cur));
        diff = Math.max(-p.homing * dt, Math.min(p.homing * dt, diff));
        const a = cur + diff;
        p.vx = Math.sin(a) * p.speed; p.vz = Math.cos(a) * p.speed;
      }
    }
    if (p.fuse) { // 投げた物：飛ぶ→止まる→時間で爆発
      if (updateThrown(W, p, dt)) { detonate(W, p); W.effects.remove(p.mesh); C.projectiles.splice(i, 1); }
      continue;
    }
    // 速い弾が相手をすり抜けないように、1回に0.8mずつ進めて調べる
    const sub = Math.max(1, Math.ceil((Math.hypot(p.vx, p.vz) * dt) / 0.8));
    let done = false;
    for (let n = 0; n < sub && !done; n++) {
      const h = dt / sub;
      p.x += p.vx * h; p.z += p.vz * h;
      if (p.gravity) { p.vy -= P_GRAVITY * h; p.y += p.vy * h; }
      done = p.life <= 0 || p.y < 0;
      if (!done) {
        for (const t of hostilesOf(W, p.owner)) {
          if (p.hitSet?.has(t)) continue;
          if (Math.hypot(t.pos.x - p.x, t.pos.z - p.z) < t.radius + 0.35 && p.y > t.pos.y - 0.2 && p.y < t.pos.y + (t.height ?? 2) + 0.3) {
            if (t.buffs && buffValue(t.buffs, 'projectileBlock', W.time)) { W.effects.ring(p.x, p.z, 0.8, 0xffffff, 0.3); done = true; break; }
            if (!p.explode) {
              // 散弾：遠いほど弱い（撃った所からの距離で、最低3割）
              const k = p.falloff ? Math.max(0.3, 1 - Math.hypot(p.x - p.sx, p.z - p.sz) / p.range) : 1;
              dealHit(W, p.owner, t, k === 1 ? p.hit : { ...p.hit, damage: p.hit.damage * k });
            }
            if (p.pierce && !p.explode) { p.hitSet.add(t); continue; }
            done = true; break;
          }
        }
      }
      if (!done) done = W.stage.boxes.some(b => p.y < b.top && p.x > b.minX && p.x < b.maxX && p.z > b.minZ && p.z < b.maxZ);
    }
    p.mesh.position.set(p.x, p.y, p.z);
    if (done) {
      if (p.explode) explodeAt(W, p);
      if (p.split) splitAt(W, p);
      W.effects.remove(p.mesh);
      C.projectiles.splice(i, 1);
    }
  }

  for (let i = C.deployables.length - 1; i >= 0; i--) {
    const d = C.deployables[i];
    d.life -= dt; d.cd -= dt; d.armed -= dt;
    let remove = d.life <= 0 || !d.owner.alive || (d.takeHit && !d.alive);
    if (!remove) remove = updateDeployable(W, d, dt) === true;
    if (remove) { removeDeployable(W, d); C.deployables.splice(i, 1); }
  }
  updateStarLines(W);
}

// 投げた物の動き。true を返すと爆発する
function updateThrown(W, p, dt) { // life は updateCombat で減らしてある
  if (p.stuck) { // くっついた相手について行く
    const t = p.stuck;
    if (t.alive) { p.x = t.pos.x + p.ox; p.y = t.pos.y + p.oy; p.z = t.pos.z + p.oz; }
    else p.stuck = null;
  } else if (!p.rest) {
    const px = p.x, pz = p.z;
    p.x += p.vx * dt; p.z += p.vz * dt;
    p.vy -= P_GRAVITY * dt; p.y += p.vy * dt;
    const wall = W.stage.boxes.find(b => p.y < b.top && p.x > b.minX && p.x < b.maxX && p.z > b.minZ && p.z < b.maxZ);
    if (wall) {
      if (py(p, wall)) { p.y = wall.top + 0.15; p.rest = true; } // 屋根の上に落ちた
      else { p.x = px; p.z = pz; p.vx = 0; p.vz = 0; if (p.sticky) p.rest = true; } // 壁に当たった（粘着はくっつく）
    }
    if (p.y <= 0.15) { p.y = 0.15; p.rest = true; }
    if (!p.rest) {
      for (const t of hostilesOf(W, p.owner)) {
        if (Math.hypot(t.pos.x - p.x, t.pos.z - p.z) > t.radius + 0.35 || p.y < t.pos.y - 0.2 || p.y > t.pos.y + (t.height ?? 2) + 0.3) continue;
        if (p.sticky) { p.stuck = t; p.ox = p.x - t.pos.x; p.oy = Math.min(p.y - t.pos.y, (t.height ?? 2) * 0.7); p.oz = p.z - t.pos.z; W.tell?.(t, '粘着爆弾がくっついた！'); }
        else if (!p.explode && !p.blindRadius) { dealHit(W, p.owner, t, p.hit); return true; }
        else { p.vx *= -0.2; p.vz *= -0.2; }
        break;
      }
    }
  }
  if (p.rest || p.stuck) { p.vx = 0; p.vy = 0; p.vz = 0; } // 参加者の画面で動かないように
  p.mesh.position.set(p.x, p.y, p.z);
  return p.life <= 0;
}
const py = (p, b) => p.y - p.vy * 0.05 >= b.top - 0.3; // 上から落ちてきたか

// 設置物ごとの動き。true を返すと消える
function updateDeployable(W, d, dt) {
  switch (d.kind) {
    case 'turret': {
      if (d.cd > 0) return;
      const t = nearestHostile(W, d, 18, true);
      if (t) {
        d.facing = Math.atan2(t.pos.x - d.pos.x, t.pos.z - d.pos.z);
        d.mesh.rotation.y = d.facing;
        fireProjectile(W, d.owner, { from: d, facing: d.facing, damage: d.damage, speed: 36, range: 20, color: d.color, size: 0.15, source: d.kind, move: d.move });
        d.cd = 0.6;
      }
      return;
    }
    case 'mine': {
      if (d.armed > 0) return;
      const t = nearestHostile(W, d, 1.6, false);
      if (!t) return;
      areaHit(W, d.owner, d.pos.x, d.pos.z, d.radius, { damage: d.damage, knock: 4, source: d.kind, move: d.move });
      W.effects.ring(d.pos.x, d.pos.z, d.radius, d.color);
      return true;
    }
    case 'minion': {
      const t = nearestHostile(W, d, 16, false);
      if (!t) return;
      const dx = t.pos.x - d.pos.x, dz = t.pos.z - d.pos.z, dist = Math.hypot(dx, dz);
      d.facing = Math.atan2(dx, dz);
      if (dist > 1.3) { d.pos.x += (dx / dist) * 5 * dt; d.pos.z += (dz / dist) * 5 * dt; }
      else if (d.cd <= 0) { dealHit(W, d.owner, t, { damage: d.damage, source: d.kind, move: d.move }); d.cd = 1; }
      resolveWalls(d.pos, 0, W.stage.boxes, 0.4);
      d.mesh.position.set(d.pos.x, 0, d.pos.z);
      d.mesh.rotation.y = d.facing;
      return;
    }
    case 'zone': {
      if (d.cd > 0) return;
      d.cd = 0.5;
      const z = d.zone ?? {};
      for (const t of hostilesOf(W, d.owner)) {
        if (!t.isFighter && !t.mobile) continue;
        const dist = Math.hypot(t.pos.x - d.pos.x, t.pos.z - d.pos.z);
        if (dist > d.radius + (t.radius ?? 0.5)) continue;
        if (z.slow && t.applySlow) t.applySlow(z.slow, 0.7);
        if (z.slip && t.isFighter) t.slipUntil = W.time + 0.7;
        if (z.grab && dist > 0.8) { t.pos.x += ((d.pos.x - t.pos.x) / dist) * z.grab; t.pos.z += ((d.pos.z - t.pos.z) / dist) * z.grab; }
        if (z.dps) dealHit(W, d.owner, t, { damage: z.dps * 0.5, knock: 0, source: d.kind, move: d.move });
      }
      return;
    }
    case 'web': {
      const t = nearestHostile(W, d, d.radius, false);
      if (!t) return;
      dealHit(W, d.owner, t, { damage: 0, stun: d.stun ?? 1.5, knock: 0, source: d.kind, move: d.move });
      W.effects.ring(d.pos.x, d.pos.z, d.radius, d.color, 0.4);
      return true;
    }
    case 'timebomb': {
      if (d.life > dt) { d.mesh.children[1] && (d.mesh.children[1].rotation.z -= dt * 6); return; }
      areaHit(W, d.owner, d.pos.x, d.pos.z, d.radius, { damage: d.damage, knock: 4, source: d.kind, move: d.move });
      W.effects.ring(d.pos.x, d.pos.z, d.radius, d.color, 0.6);
      return true;
    }
    case 'tornado': case 'procession': {
      d.pos.x += Math.sin(d.facing) * d.speed * dt; d.pos.z += Math.cos(d.facing) * d.speed * dt;
      clampToMap(d.pos, W.stage.halfW, W.stage.halfD);
      d.mesh.position.set(d.pos.x, d.pos.y, d.pos.z);
      if (d.kind === 'tornado') d.mesh.rotation.y += dt * 8;
      for (const t of hostilesOf(W, d.owner)) {
        if (d.seen.has(t) || Math.hypot(t.pos.x - d.pos.x, t.pos.z - d.pos.z) > d.radius + (t.radius ?? 0.5)) continue;
        d.seen.add(t);
        dealHit(W, d.owner, t, { damage: d.damage, knockup: d.knockup, stun: d.stun, knock: 1, source: d.kind, move: d.move });
      }
      return;
    }
  }
}

// 星座：同じ人の星どうしを光の線で結び、線を横切った相手に 0.5 秒ごとにダメージ
function updateStarLines(W) {
  const stars = W.combat.deployables.filter(d => d.kind === 'star');
  if (!W.combat.starLines) {
    W.combat.starLines = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xfff59d, transparent: true, opacity: 0.8 }));
    W.scene.add(W.combat.starLines);
  }
  const pts = [];
  const byOwner = new Map();
  for (const s of stars) { if (!byOwner.has(s.owner)) byOwner.set(s.owner, []); byOwner.get(s.owner).push(s); }
  for (const [owner, list] of byOwner) {
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const a = list[i], b = list[j];
      if (Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z) > 20) continue;
      pts.push(a.pos.x, 1.2, a.pos.z, b.pos.x, 1.2, b.pos.z);
      if (a.cd > 0) continue;
      for (const t of hostilesOf(W, owner)) {
        if (t.kind === 'wall' || t.isDecoy) continue;
        if (distToSegment(t.pos.x, t.pos.z, a.pos.x, a.pos.z, b.pos.x, b.pos.z) < 0.8 + (t.radius ?? 0.5)) dealHit(W, owner, t, { damage: a.damage, knock: 0 });
      }
    }
    for (const s of list) if (s.cd <= 0) s.cd = 0.5;
  }
  W.combat.starLines.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  W.combat.starLines.visible = pts.length > 0;
}

export function clearCombat(W) {
  for (const p of W.combat.projectiles) W.effects.remove(p.mesh);
  for (const d of W.combat.deployables) removeDeployable(W, d);
  W.combat.projectiles.length = 0; W.combat.deployables.length = 0; W.combat.scheduled.length = 0;
}
