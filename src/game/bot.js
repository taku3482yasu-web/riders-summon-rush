// NPC（ボット）の頭脳：見る→決める→ctrl を作る。強さは balance.json の bot で変わる。
import { lineBlocked } from '../core/physics.js';
import { canUseCapsule, isArmamentFor, segmentHitsCircle, isSuper, canUseSuper } from '../core/rules.js';

const MELEE_SHAPES = { arc: 4, multi: 3.5, dash: 6, area: 5, leap: 12 };

function moveRange(m) {
  if (!m) return 0;
  if (m.shape === 'projectile') return Math.min(m.range ?? 25, 25);
  if (m.shape === 'beam') return m.range ?? 25;
  if (m.shape === 'leap') return (m.distance ?? 8) + 1;
  if (m.shape === 'area') return (m.ahead ?? 0) + (m.radius ?? 3);
  if (m.shape === 'buff' || m.shape === 'heal' || m.shape === 'deploy' || m.shape === 'jump' || m.shape === 'rewind') return 99;
  if (m.shape === 'blink_behind' || m.shape === 'blink_strike') return m.range ?? 10;
  if (m.shape === 'dive' || m.shape === 'blink') return (m.distance ?? 6) + (m.radius ?? 1);
  return MELEE_SHAPES[m.shape] ?? 4;
}

// 弾のない射撃武器
const empty = (w) => w?.kind === 'ranged' && !(w.ammo > 0);

export function createBot(W, f) {
  const cfg = W.balance.bot[f.difficulty] ?? W.balance.bot.normal;
  const b = {
    think: Math.random() * cfg.reaction, target: null, goal: null,
    stuckT: 0, lastX: f.pos.x, lastZ: f.pos.z, detour: 0, detourA: 0,
    strafe: Math.random() < 0.5 ? 1 : -1, strafeT: 0, wander: null, wantSkill: -1, wantSpecial: false, wantFinisher: false,
    calmUntil: 0, chaseTarget: null, chaseT: 0, giveUp: new Map() // 逃げたあと休む時間・同じ相手を追っている時間・あきらめた相手
  };
  const pace = W.balance.botPace ?? {};
  // 戦う相手を探す距離：最初は狭く、時間がたつと広がる（試合が早く終わりすぎないように）
  function sightNow() {
    const prep = pace.prepTime ?? 30;
    if (W.elapsed < prep) return pace.sightEarly ?? 9;
    const k = Math.min(1, (W.elapsed - prep) / (pace.rampTime ?? 1));
    return (pace.sight ?? 18) + ((pace.sightLate ?? 18) - (pace.sight ?? 18)) * k;
  }
  // 見つけた相手と戦うか（相手ごとに1回だけ決める。時間がたつほど戦いやすい）
  function willEngage(o) {
    if (pace.engageEarly === undefined) return true;
    const k = Math.min(1, Math.max(0, (W.elapsed - (pace.prepTime ?? 0)) / (pace.rampTime ?? 1)));
    const p = pace.engageEarly + (pace.engageLate - pace.engageEarly) * k;
    if (Math.random() < p) return true;
    b.giveUp.set(o, W.time + (pace.ignoreTime ?? 20));
    return false;
  }
  const dist = (a) => Math.hypot(a.pos.x - f.pos.x, a.pos.z - f.pos.z);
  // 建物と煙は視線をさえぎる
  const sees = (a) => !lineBlocked(f.pos.x, f.pos.z, a.pos.x, a.pos.z, W.stage.boxes, f.pos.y + 1.5)
    && !W.combat.deployables.some(s => s.kind === 'smoke' && segmentHitsCircle(f.pos.x, f.pos.z, a.pos.x, a.pos.z, s.pos.x, s.pos.z, s.size));

  function chooseTarget() {
    let best = null, score = Infinity;
    // 最初の30秒は準備（近くの相手としか戦わない）。攻撃されたらやり返す
    const revenge = f.lastHitBy?.isFighter && W.time - f.lastHitAt < 4 ? f.lastHitBy : null;
    const sight = sightNow();
    // 逃げたあとは少し休む（すぐそばの相手と、攻撃してきた相手だけ）
    if (W.time < b.calmUntil) {
      if (revenge && dist(revenge) < 6) return revenge;
      return null;
    }
    // 挑発している相手が近くにいれば、その人をねらう
    for (const o of W.fighters) {
      if (o.alive && o !== f && o.hasBuff?.('taunt') && dist(o) < 14) return o;
    }
    const cands = [...W.fighters, ...W.combat.deployables.filter(d => d.isDecoy && d.alive && d.team !== f.team)];
    for (const o of cands) {
      if (!o.alive || o === f) continue;
      if (o.hiddenFrom?.(f)) continue; // 姿を消している・煙の中
      if ((b.giveUp.get(o) ?? 0) > W.time && o !== revenge) continue; // 追うのをあきらめた相手
      const d = dist(o);
      if (o !== revenge && (d > sight || (d > 8 && !sees(o)))) continue;
      if (o === revenge && d > 30) continue;
      const s = d - (o.mode === 'human' ? 6 : 0);
      if (s < score && (o === revenge || o === b.target || willEngage(o))) { score = s; best = o; }
    }
    if (best) return best;
    for (const e of W.enemies) {
      if (!e.alive || e.kind === 'box' || e.kind === 'dummy' || e.hidden || e.isProp) continue;
      const isBoss = e.kind === 'boss' || e.kind === 'boss_head';
      if (e.kind === 'boss' && e.heads?.some(h => h.alive)) continue; // 頭が残っている間は頭をねらう
      const d = dist(e) - (isBoss ? (e.radius ?? 0) : 0);
      const limit = isBoss ? bossLimit() : e.kind === 'gate' ? (f.transformed() && healthRatio() > 0.5 ? 22 : 0) : 12;
      if (d < limit && d < score) { score = d; best = e; }
    }
    return best;
  }
  // ボスとどこまで戦うか：つよい＝ねらいに行く、ふつう＝近づかれたら戦う、よわい＝戦わない（逃げる）
  function bossLimit() {
    if (f.difficulty === 'hard') return f.transformed() && healthRatio() > 0.35 ? 70 : 10;
    if (f.difficulty === 'normal') return 9;
    return 0;
  }
  // よわいNPCが逃げるボス
  function bossToFlee() {
    if (f.difficulty !== 'easy') return null;
    return W.enemies.find(e => e.kind === 'boss' && e.alive && !e.hidden && dist(e) < 16 + (e.radius ?? 0)) ?? null;
  }
  function healthRatio() {
    if (f.mode === 'rider') return f.armor / f.armorMax;
    return f.hp / f.maxHp;
  }
  function wantsItem(it) {
    if (isSuper(it)) return f.kind === 'kaijin' ? !f.heldSuper : f.capsules.length < 3 || !f.capsules.some(isSuper); // スーパーアイテムは最優先
    if (f.kind === 'kaijin') return f.step < 3 || !f.absorbSkill;
    if (it.type === 'capsule') return it.riderId === f.rider.id && f.capsules.length < 3;
    if (it.type === 'armament') return it.riderId === f.rider.id;
    if (it.type === 'weapon') return f.weapons.includes(null) || (it.kind === 'throw' && f.weapons.some(w => w?.id === it.id && w.grade === it.grade));
    if (it.type === 'ammo') return f.weapons.some(w => w?.kind === 'ranged' && w.ammo < (w.ammoMax ?? 0));
    if (it.type === 'support') return f.supports.length < 3;
    return false;
  }
  function chooseGoal() {
    const zone = W.zone;
    if (zone && !zone.inside(f.pos.x, f.pos.z, 4)) return { x: zone.state.center.x, z: zone.state.center.z, kind: 'zone' };
    if (zone?.state.next && W.elapsed > zone.state.next.at - 20) {
      const d = Math.hypot(f.pos.x - zone.state.center.x, f.pos.z - zone.state.center.z);
      if (d > zone.state.next.radius - 5) return { x: zone.state.center.x, z: zone.state.center.z, kind: 'zone' };
    }
    let best = null, bd = 32;
    for (const gi of W.items.list) {
      if (!wantsItem(gi.item)) continue;
      const d = dist(gi) - (isSuper(gi.item) ? 25 : 0); // スーパーアイテムは遠くても取りに行く
      if (d < bd) { bd = d; best = { x: gi.pos.x, z: gi.pos.z, kind: 'item', ref: gi }; }
    }
    for (const c of W.citizens.list) {
      if (f.kind === 'kaijin' && f.step >= 3 && f.absorbSkill) break;
      const d = dist(c) - 4; // 一般人は少し優先
      if (d < bd) { bd = d; best = { x: c.pos.x, z: c.pos.z, kind: 'citizen', ref: c }; }
    }
    for (const e of W.enemies) {
      if (e.kind !== 'box' || !e.alive) continue;
      const d = dist(e);
      if (d < bd && f.transformed()) { bd = d; best = { x: e.pos.x, z: e.pos.z, kind: 'box', ref: e }; }
    }
    if (best) return best;
    if (!b.wander || Math.hypot(b.wander.x - f.pos.x, b.wander.z - f.pos.z) < 3) {
      const c = zone ? zone.state.center : { x: 0, z: 0 };
      const r = zone ? Math.max(8, zone.state.radius * 0.6) : 60;
      const a = Math.random() * Math.PI * 2;
      b.wander = { x: c.x + Math.sin(a) * Math.random() * r, z: c.z + Math.cos(a) * Math.random() * r, kind: 'wander' };
    }
    return b.wander;
  }

  return function control(dt) {
    const c = { moveX: 0, moveZ: 0, faceYaw: f.facing, lockFace: false, dash: false, jump: false, attack: false, skill: [false, false, false], special: false, finisher: false, transform: false, formChange: false, pickup: false, absorbHold: false, useSupport: false, cycleSupport: false, weaponNext: false, capsuleSelect: -1 };
    if (!f.alive) return c;

    b.think -= dt;
    if (b.think <= 0) {
      b.think = cfg.reaction * (0.7 + Math.random() * 0.6);
      if (f.stats.kills > (b.kills ?? 0)) { b.kills = f.stats.kills; b.calmUntil = Math.max(b.calmUntil, W.time + (pace.afterKillCalm ?? 0)); } // 倒したらひと休み
      b.target = chooseTarget();
      // 同じ相手をずっと追っても倒せないときは、しばらくあきらめる
      if (b.target?.isFighter && b.target === b.chaseTarget) {
        b.chaseT += b.think;
        if (b.chaseT > (pace.chaseLimit ?? 99)) { b.giveUp.set(b.target, W.time + (pace.chaseCooldown ?? 20)); b.target = null; b.chaseT = 0; }
      } else { b.chaseTarget = b.target; b.chaseT = 0; }
      b.goal = b.target ? null : chooseGoal();
      // 技を使うかどうか
      b.wantSkill = -1; b.wantSpecial = false; b.wantFinisher = false;
      if (b.target && f.transformed()) {
        const d = dist(b.target);
        const skills = f.skillIds();
        const ready = skills.map((id, i) => ({ i, m: W.data.moveById[id] })).filter(s => f.cd['s' + s.i] <= 0 && d <= moveRange(s.m));
        if (ready.length && Math.random() < cfg.skillChance) b.wantSkill = ready[Math.floor(Math.random() * ready.length)].i;
        const sp = W.data.moveById[f.specialId()];
        if (sp && f.cd.special <= 0 && d <= moveRange(sp) && Math.random() < cfg.skillChance) b.wantSpecial = true;
        const fin = W.data.moveById[f.finisherId()];
        if (fin && f.gauge >= W.balance.finisherGauge.max && d <= moveRange(fin) && Math.random() < cfg.finisher) b.wantFinisher = true;
      }
      // 持ち物の整理
      if (f.kind === 'rider') {
        const sup = f.capsules.findIndex(isSuper);
        const own = f.capsules.findIndex(x => canUseCapsule(f.rider.id, x));
        if (sup >= 0 && canUseSuper(f)) { if (sup !== f.cIdx) c.capsuleSelect = sup; } // スーパーアイテムを使う準備
        else if (own >= 0 && !canUseCapsule(f.rider.id, f.capsules[f.cIdx])) c.capsuleSelect = own;
        const arm = f.weapons.findIndex(w => isArmamentFor(f.rider.id, w));
        if (arm >= 0 && arm !== f.wIdx) c.weaponNext = true;
        else if ((!f.weapon() || empty(f.weapon())) && f.weapons.some(w => w && !empty(w))) c.weaponNext = true; // 弾切れなら持ち替える
      }
      const healIdx = f.supports.findIndex(s => s.heal || s.shield);
      if (healthRatio() < 0.45 && healIdx >= 0) { if (healIdx !== f.sIdx) c.cycleSupport = true; else c.useSupport = true; }
    }

    // 変身できるならする（敵が近すぎるときは距離をとってから）
    if (f.kind === 'rider' && f.mode === 'human' && !f.action && f.cd.transform <= 0) {
      const canArm = isArmamentFor(f.rider.id, f.weapon());
      const canCap = canUseCapsule(f.rider.id, f.capsules[f.cIdx]) || isSuper(f.capsules[f.cIdx]);
      if ((canArm || canCap) && (!b.target || dist(b.target) > 6)) c.transform = true;
    }
    // 変身中にスーパーアイテムを選んでいたら究極へ
    if (f.kind === 'rider' && f.mode === 'rider' && !f.action && isSuper(f.capsules[f.cIdx]) && canUseSuper(f)) c.formChange = true;
    // 上位体の怪人：持っているスーパーアイテムを取り込む（敵が近すぎないとき）
    if (f.kind === 'kaijin' && f.heldSuper && canUseSuper(f) && (!b.target || dist(b.target) > 5)) c.absorbHold = true;
    if (f.kind === 'rider' && f.mode === 'rider' && (f.form.tier === 'base' || f.form.tier === 'alt') && isArmamentFor(f.rider.id, f.weapon()) && f.cd.formChange <= 0) c.formChange = true;

    let mx = 0, mz = 0;
    const t = b.target;
    const flee = bossToFlee();
    if (flee) { mx = f.pos.x - flee.pos.x; mz = f.pos.z - flee.pos.z; c.dash = true; }
    else if (t && t.alive) {
      const dx = t.pos.x - f.pos.x, dz = t.pos.z - f.pos.z, d = Math.hypot(dx, dz);
      const yaw = Math.atan2(dx, dz);
      const aimErr = cfg.aimError + (f.isBlind?.() ? (W.balance.status?.blindAimError ?? 0.8) : 0); // 目くらましで狙いがずれる
      c.faceYaw = yaw + (Math.random() - 0.5) * aimErr;
      c.lockFace = d < 16;
      const ranged = (f.weapon()?.kind === 'ranged' || f.weapon()?.kind === 'throw') && !empty(f.weapon());
      const want = ranged ? 9 : 1.6 + (t.radius ?? 0.5);
      const weak = f.mode === 'human' && t.isFighter && t.transformed?.() && !f.capsules.some(x => canUseCapsule(f.rider?.id, x));
      const low = t.isFighter && healthRatio() < (f.mode === 'kaijin' ? pace.retreatHealthKaijin ?? 0 : pace.retreatHealth ?? 0.25);
      if (low) b.calmUntil = W.time + (pace.calmTime ?? 0); // 逃げて、しばらく戦わない
      if (weak || low) { mx = -dx; mz = -dz; c.dash = true; c.lockFace = false; }       // 生身で勝てないときは逃げる
      else if (d > want) { mx = dx; mz = dz; c.dash = d > 10; }
      else {
        b.strafeT -= dt;
        if (b.strafeT <= 0) { b.strafeT = 0.8 + Math.random(); b.strafe *= -1; }
        mx = dz * b.strafe * 0.6; mz = -dx * b.strafe * 0.6;
      }
      const reach = f.weapon()?.kind === 'throw' ? Math.min(18, f.weapon().range) : 24;
      if (!weak && !low && d < (ranged ? reach : want + 1.2) && (d < 6 || sees(t))) c.attack = true;
      const w = f.weapon(); // ロングボウはためきったら離す
      if (c.attack && w?.charge && (f.chargeT ?? 0) >= w.charge) c.attack = false;
      if (b.wantSkill >= 0) { c.skill[b.wantSkill] = true; b.wantSkill = -1; }
      if (b.wantSpecial) { c.special = true; b.wantSpecial = false; }
      if (b.wantFinisher) { c.finisher = true; b.wantFinisher = false; }
    } else if (b.goal) {
      const g = b.goal;
      if (g.ref && (g.ref.gone || g.ref.alive === false)) { b.goal = null; b.think = 0; }
      else {
        const dx = g.x - f.pos.x, dz = g.z - f.pos.z, d = Math.hypot(dx, dz);
        if (g.ref?.pos) { g.x = g.ref.pos.x; g.z = g.ref.pos.z; }
        if (d > 1.4) { mx = dx; mz = dz; c.dash = g.kind === 'zone' || d > 15; }
        if (d < 2.2) {
          if (g.kind === 'item' || g.kind === 'citizen') {
            if (f.kind === 'kaijin') c.absorbHold = true; else c.pickup = true;
            if (f.kind === 'rider') b.think = Math.min(b.think, 0.3);
          } else if (g.kind === 'box') { c.faceYaw = Math.atan2(dx, dz); c.attack = true; }
        }
      }
    }

    // 引っかかったら少し回り道
    if (b.detour > 0) {
      b.detour -= dt;
      mx = Math.sin(b.detourA); mz = Math.cos(b.detourA); c.jump = Math.random() < 0.05;
    } else if (mx || mz) {
      b.stuckT += dt;
      if (b.stuckT > 1) {
        if (Math.hypot(f.pos.x - b.lastX, f.pos.z - b.lastZ) < 0.6 && !f.action) {
          b.detour = 0.8 + Math.random() * 0.6;
          b.detourA = Math.atan2(mx, mz) + (Math.random() < 0.5 ? 1 : -1) * (Math.PI / 2 + Math.random() * 0.6);
          b.goal = null; b.wander = null;
        }
        b.stuckT = 0; b.lastX = f.pos.x; b.lastZ = f.pos.z;
      }
    }
    const len = Math.hypot(mx, mz);
    if (len > 0) { c.moveX = mx / len; c.moveZ = mz / len; }
    return c;
  };
}
