// ステージのギミック（優先度A＋岩）：爆発ドラム缶・ジャンプ台・毒の沼／川の流れ・封印装置・押せる岩と重機
// 置き場所は render/world.js が stage.props に決めてある（ホストと参加者で同じ）。動きの計算はホストだけ
import * as THREE from 'three';
import { toon } from '../render/toon.js';
import { inRect } from '../render/world.js';
import { groundHeightAt } from '../core/physics.js';
import { dealHit, schedule } from './combat.js';

let nextPropId = 200000; // 敵やボスの番号とぶつからないように

// 動くギミックの見た目（参加者の画面でも使う）
export function propMesh(kind, variant = 0) {
  if (kind === 'drum') {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 1.2, 12), toon(0xd32f2f));
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.52, 0.15, 12), toon(0xffeb3b));
    band.position.y = 0.2;
    m.add(band);
    m.userData.lift = 0.6;
    return m;
  }
  if (variant === 1) { // 重機
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(3, 2, 2.4), toon(0xfbc02d));
    body.position.y = 1.2;
    const cab = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.2, 1.6), toon(0x37474f));
    cab.position.set(-0.6, 2.7, 0);
    g.add(body, cab);
    g.userData.lift = 0;
    return g;
  }
  const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(1.3, 0), toon(0x8d7b6f)); // 岩
  rock.userData.lift = 1.3;
  return rock;
}

// 封印装置の案内（ホストと参加者で同じ）。readyAt：使えるようになる時刻
export function sealPrompt(props, f, now, readyAt) {
  if (!f?.alive) return '';
  for (const s of props?.seals ?? []) {
    if (Math.hypot(s.x - f.pos.x, s.z - f.pos.z) > 3) continue;
    const wait = (readyAt[s.id] ?? 0) - now;
    return wait > 0 ? `封印装置（あと${Math.ceil(wait)}秒で使える）` : 'G：封印装置を起動（まわりの怪人を弱らせる）';
  }
  return '';
}

export function createGimmicks(W) {
  const P = W.stage.props ?? { drums: [], pushables: [], pads: [], seals: [], zones: [] };
  const props = [];
  const sealReady = {}; // 封印装置ごとの、使えるようになる時刻
  let zoneTick = 0;

  // ── 爆発ドラム缶 ──
  function spawnDrum(d) {
    const mesh = propMesh('drum');
    mesh.position.set(d.x, 0.6, d.z);
    W.scene.add(mesh);
    const box = { minX: d.x - 0.5, maxX: d.x + 0.5, minZ: d.z - 0.5, maxZ: d.z + 0.5, top: 1.2, temp: true };
    W.stage.boxes.push(box);
    const e = {
      id: nextPropId++, kind: 'drum', team: 'prop', isProp: true, name: 'ドラム缶', pos: new THREE.Vector3(d.x, 0, d.z),
      radius: 0.5, height: 1.2, alive: true, hp: 1, maxHp: 1, bar: null, mesh, def: d
    };
    e.takeHit = (hit) => { if (!e.alive || !(hit.damage > 0)) return 0; explode(e, hit.from); return 0; };
    e.update = () => {};
    e.box = box;
    W.enemies.push(e);
    props.push(e);
  }
  function explode(e, by) {
    if (!e.alive) return;
    e.alive = false;
    W.scene.remove(e.mesh);
    const i = W.stage.boxes.indexOf(e.box);
    if (i >= 0) W.stage.boxes.splice(i, 1);
    const { damage, radius } = e.def;
    W.effects.ring(e.pos.x, e.pos.z, radius, 0xff6d00, 0.6);
    W.effects.pillar(e.pos.x, 0, e.pos.z, 0xff9100);
    const owner = by?.isFighter ? by : e; // 倒したら火をつけた人の手柄
    const targets = [...W.fighters, ...W.enemies.filter(x => !x.isProp && !x.hidden)];
    for (const t of targets) {
      if (!t.alive || Math.hypot(t.pos.x - e.pos.x, t.pos.z - e.pos.z) > radius + (t.radius ?? 0.5)) continue;
      dealHit(W, owner, t, { damage, knock: 5, source: 'explosive_drum' });
    }
    // 周りのドラム缶も連鎖して爆発
    for (const o of props) {
      if (o.kind === 'drum' && o.alive && Math.hypot(o.pos.x - e.pos.x, o.pos.z - e.pos.z) <= radius * 1.2) schedule(W, 0.15, () => explode(o, by));
    }
  }

  // ── 押せる岩・重機（攻撃すると転がる・進む。当たると damage、ボスはひるむ） ──
  function spawnPushable(d) {
    const variant = d.kind === 'machine' ? 1 : 0;
    const mesh = propMesh('pushable', variant);
    W.scene.add(mesh);
    const e = {
      id: nextPropId++, kind: 'pushable', variant, team: 'prop', isProp: true, name: variant ? '重機' : '岩',
      pos: new THREE.Vector3(d.x, d.y ?? 0, d.z), radius: d.radius, height: 2.4, alive: true, hp: 1, maxHp: 1, bar: null,
      mesh, def: d, vx: 0, vz: 0, vy: 0, rollT: 0, pusher: null, hitSet: new Set(), facing: 0
    };
    e.takeHit = (hit) => {
      if (!(hit.damage > 0) || !hit.from?.pos || e.rollT > 0) return 0;
      const dx = e.pos.x - hit.from.pos.x, dz = e.pos.z - hit.from.pos.z, len = Math.hypot(dx, dz) || 1;
      const speed = variant ? 8 : 12;
      e.vx = (dx / len) * speed; e.vz = (dz / len) * speed;
      e.rollT = variant ? 2 : 3;
      e.pusher = hit.from.isFighter ? hit.from : null;
      e.hitSet.clear();
      e.facing = Math.atan2(dx, dz);
      return 0;
    };
    e.update = (dt) => {
      const boxes = W.stage.boxes;
      const ground = groundHeightAt(e.pos.x, e.pos.z, e.pos.y + 0.3, boxes, e.radius * 0.6);
      if (e.pos.y > ground + 0.01) { e.vy -= W.balance.gravity * dt; e.pos.y = Math.max(ground, e.pos.y + e.vy * dt); }
      else { e.pos.y = ground; e.vy = 0; }
      if (e.rollT > 0) {
        e.rollT -= dt;
        const nx = e.pos.x + e.vx * dt, nz = e.pos.z + e.vz * dt;
        // 自分より高い壁に当たったら止まる
        const wall = boxes.some(b => b.top > e.pos.y + 0.6 && nx > b.minX - e.radius && nx < b.maxX + e.radius && nz > b.minZ - e.radius && nz < b.maxZ + e.radius);
        if (wall) e.rollT = 0;
        else { e.pos.x = nx; e.pos.z = nz; if (!variant) e.mesh.rotation.x += dt * 8; }
        const hx = Math.max(-W.stage.halfW + e.radius, Math.min(W.stage.halfW - e.radius, e.pos.x));
        const hz = Math.max(-W.stage.halfD + e.radius, Math.min(W.stage.halfD - e.radius, e.pos.z));
        if (hx !== e.pos.x || hz !== e.pos.z) { e.pos.x = hx; e.pos.z = hz; e.rollT = 0; }
        // ぶつかった相手
        const owner = e.pusher ?? e;
        for (const t of [...W.fighters, ...W.enemies]) {
          if (!t.alive || t === e || t.isProp || t.hidden || t === e.pusher || e.hitSet.has(t)) continue;
          if (Math.abs(t.pos.y - e.pos.y) > 3 || Math.hypot(t.pos.x - e.pos.x, t.pos.z - e.pos.z) > e.radius + (t.radius ?? 0.5)) continue;
          e.hitSet.add(t);
          dealHit(W, owner, t, { damage: e.def.damage, knock: 6, knockup: 0.4, source: e.variant ? 'heavy_machine' : 'boulder' });
          if (t.isBoss && e.def.stunsBoss) { t.stun(e.def.stunsBoss); W.announce(`${e.name}が ${t.name} に直撃！ ひるんだ！`); }
        }
      }
      e.mesh.position.set(e.pos.x, e.pos.y + (e.mesh.userData.lift ?? 0), e.pos.z);
      if (variant) e.mesh.rotation.y = e.facing;
    };
    W.enemies.push(e);
    props.push(e);
  }

  function spawnAll() {
    for (const d of P.drums ?? []) spawnDrum(d);
    for (const d of P.pushables ?? []) spawnPushable(d);
  }

  // ── 封印装置（G で起動） ──
  function use(f) {
    for (const s of P.seals ?? []) {
      if (Math.hypot(s.x - f.pos.x, s.z - f.pos.z) > 3) continue;
      const wait = (sealReady[s.id] ?? 0) - W.time;
      if (wait > 0) { W.tell(f, `封印装置はあと${Math.ceil(wait)}秒で使える`); return true; }
      sealReady[s.id] = W.time + s.cooldown;
      W.netSeal?.(s.id, s.cooldown);
      W.effects.ring(s.x, s.z, s.radius, 0x80deea, 1);
      W.effects.pillar(s.x, 0, s.z, 0x80deea);
      let n = 0;
      for (const o of W.fighters) { // 怪人（プレイヤー・NPC）を弱らせる
        if (!o.alive || o === f || o.mode !== 'kaijin' || Math.hypot(o.pos.x - s.x, o.pos.z - s.z) > s.radius) continue;
        o.buffs.push({ until: W.time + s.time, mult: { attack: s.weaken.attack ?? 0.7, speed: s.weaken.speed ?? 0.8 }, keepOnDetransform: true, sealed: true });
        W.tell(o, '封印装置で弱らされた！');
        n++;
      }
      for (const e of W.enemies) { // 敵の怪人（ゲートンなど）は止まる。ボスは stopsBoss 秒止まる
        if (!e.alive || Math.hypot(e.pos.x - s.x, e.pos.z - s.z) > s.radius + (e.radius ?? 0)) continue;
        if (e.isBoss) { if (s.stopsBoss) { e.stun(s.stopsBoss); W.announce(`封印装置で ${e.name} が止まった！（${s.stopsBoss}秒）`); } }
        else if (e.mobile) { e.stunUntil = Math.max(e.stunUntil ?? 0, W.time + s.time); n++; }
      }
      W.tell(f, `封印装置を起動！（${n}体を弱らせた）`);
      return true;
    }
    return false;
  }

  // ── 毎フレーム：ジャンプ台・ゾーン・封印装置の光 ──
  function update(dt) {
    for (const f of W.fighters) {
      if (!f.alive) continue;
      for (const p of P.pads ?? []) {
        if (f.pos.y < 0.6 && f.velY <= 0 && Math.hypot(p.x - f.pos.x, p.z - f.pos.z) < p.radius) {
          f.velY = p.power; f.onGround = false; f.pos.y += 0.05;
          W.effects.ring(p.x, p.z, 2, 0x00e5ff, 0.4);
        }
      }
      for (const z of P.zones ?? []) { // 川の流れで押される
        if (z.kind === 'current' && f.pos.y < 0.3 && inRect(z, f.pos.x, f.pos.z)) { f.pos.x += z.push.x * dt; f.pos.z += z.push.z * dt; }
      }
    }
    zoneTick -= dt;
    if (zoneTick <= 0) { // 毒の沼（浮き島の上は大丈夫）
      zoneTick = 0.5;
      for (const z of P.zones ?? []) {
        if (z.kind !== 'poison') continue;
        for (const f of W.fighters) {
          if (!f.alive || f.pos.y > 0.3 || !inRect(z, f.pos.x, f.pos.z)) continue;
          f.takeHit({ damage: z.dps * 0.5, from: null, zone: true });
          if (z.slow) f.applySlow(z.slow, 0.7);
        }
      }
    }
    for (const s of P.seals ?? []) if (s.orb) s.orb.material.color.setHex((sealReady[s.id] ?? 0) > W.time ? 0x546e7a : 0x80deea);
    // ドラム缶・岩の動きは敵の一覧（enemies.update）から呼ばれる
  }

  return { spawnAll, update, use, prompt: (f) => sealPrompt(P, f, W.time, sealReady), props };
}
