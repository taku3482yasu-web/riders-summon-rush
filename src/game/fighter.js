// 対戦に参加するキャラクター（プレイヤーもNPCも同じ仕組み）
// 操作は ctrl（プレイヤーのキー入力、またはNPCの判断）で受け取る。
//   ctrl = { moveX, moveZ, faceYaw, lockFace, dash, jump, attack, skill:[q,e,c], special,
//            finisher, transform, formChange, pickup, absorbHold, useSupport, cycleSupport,
//            weaponNext, capsuleSelect }
import * as THREE from 'three';
import { groundHeightAt, resolveWalls, clampToMap } from '../core/physics.js';
import { createCharacter, riderLook, kaijinLook } from '../render/character.js';
import { areaAt } from '../render/world.js';
import { createBar } from '../render/bars.js';
import * as R from '../core/rules.js';
import { executeMove, meleeSwing, fireProjectile, dealHit, hostilesOf, autoFireAt, inSmoke, addDeployable } from './combat.js';
import { isSuper } from '../core/rules.js';
import { randomLook } from '../core/save.js';

const ACTION_BLOCKS_MOVE = { transform: true, formChange: true, evolve: true, absorb: true };
const hex = (c) => (typeof c === 'string' ? parseInt(c.replace('#', ''), 16) : c);

export function createFighter(W, cfg) {
  const { data, balance } = W;
  const isRider = cfg.kind === 'rider';
  const rider = isRider ? data.riderById[cfg.riderId] : null;
  const kaijin = isRider ? null : data.kaijinById[cfg.kaijinId];

  const model = createCharacter({
    body: isRider ? (cfg.clothes ?? 0x3949ab) : hex(kaijin.color),
    accent: hex(isRider ? rider.color : kaijin.accent),
    hair: cfg.hair ?? 0x3e2723
  });
  // キャラクリの見た目と演出の設定（なければ試合の乱数で作る）
  const look0 = cfg.look ?? randomLook(data, () => W.rng?.next() ?? Math.random(), cfg.riderId, cfg.kaijinId);
  const look = { character: look0.character, rider: isRider ? look0.rider : null, kaijin: isRider ? null : look0.kaijin }; // 使う側だけ
  if (isRider) model.setHuman(look.character, data.customize.character);
  W.scene.add(model.root);
  const bar = cfg.isPlayer ? null : createBar(1.1, cfg.name);
  if (bar) W.scene.add(bar.group);

  // アニメーション（オンラインではクライアントにも知らせる）
  const anim = (k, a) => { model[k](a); W.netAnim?.(f, k, a); };

  const firstStage = kaijin?.stages[0];
  const f = {
    isFighter: true,
    id: cfg.id, name: cfg.name, isPlayer: !!cfg.isPlayer, kind: cfg.kind, rider, kaijin,
    team: cfg.id, clothes: cfg.clothes, difficulty: cfg.difficulty ?? 'normal',
    pos: new THREE.Vector3(cfg.spawn.x, 0, cfg.spawn.z), velY: 0, onGround: true,
    facing: cfg.facing ?? 0, radius: 0.5, height: 2,
    mode: isRider ? 'human' : 'kaijin', alive: true,
    hp: isRider ? balance.humanHp : R.kaijinHpMax(kaijin, firstStage),
    maxHp: isRider ? balance.humanHp : R.kaijinHpMax(kaijin, firstStage),
    armor: 0, armorMax: 0, shield: 0, gauge: 0,
    step: 1, evolve: 0,
    form: null, belt: null,          // 今のフォームと、ベルトに入れているもの
    loadout: cfg.loadout,
    weapons: [null, null], wIdx: 0, capsules: [], cIdx: 0, supports: [], sIdx: 0,
    buffs: [], stunUntil: 0, burnUntil: 0, burnTick: 0, invulnUntil: 0,
    frozenUntil: 0, blindUntil: 0, healBlockUntil: 0, invertUntil: 0, slipUntil: 0, slipVel: { x: 0, z: 0 },
    history: [], historyTimer: 0, regenTimer: 0,
    forced: null, action: null,
    cd: { attack: 0, s0: 0, s1: 0, s2: 0, special: 0, transform: 0, formChange: 0 },
    combo: 0, comboTimer: 0,
    absorbSkill: null, absorbProgress: 0, absorbTarget: null,
    lastHitBy: null, lastHitAt: -99, deathTime: 0,
    stats: { kills: 0, damage: 0, rescued: 0, absorbed: 0, place: 0, survived: 0 },
    speedNow: 0, model, bar, lookKey: '', look,
    timed: null,      // 究極形態・完全体の残り時間 { kind: 'ultimate'|'perfect', until }
    heldSuper: null,  // 怪人が持っているスーパーアイテム（上位体になるまで使えない）
    traitTimer: 0, auraTimer: 0
  };

  // ── 能力の計算 ──
  f.attackMult = () => {
    let m = 1;
    if (f.mode === 'rider' && f.form) m = rider.stats.attack * f.form.stats.attack;
    else if (!isRider) m = kaijin.roleStats.attack * (1 + 0.08 * (f.step - 1));
    if (f.mode === 'kaijin') m *= R.tribeSunMult(kaijin, W.weather, areaAt(W.stage.areaRects ?? [], f.pos.x, f.pos.z), balance);
    const berserk = R.buffValue(f.buffs, 'berserk', W.time); // HPが減るほど強くなる
    if (berserk) m *= 1 + (berserk - 1) * (1 - f.healthRatio());
    return m * R.combinedMult(f.buffs, 'attack', W.time);
  };
  f.healthRatio = () => (f.mode === 'rider' ? f.armor / Math.max(1, f.armorMax) : f.hp / Math.max(1, f.maxHp));
  f.speed = () => {
    let s = balance.moveSpeed;
    if (f.mode === 'rider' && f.form) s += balance.riderSpeedBonus + rider.stats.speed + f.form.stats.speed;
    if (!isRider) s = kaijin.stages[f.step - 1].speed + kaijin.roleStats.speed;
    return Math.max(2, s) * R.combinedMult(f.buffs, 'speed', W.time, balance.status?.slowMin ?? 0.3);
  };
  f.stage = () => kaijin?.stages[f.step - 1];
  f.skillIds = () => {
    if (f.mode === 'rider') return f.loadout.skills;
    if (!isRider) return R.kaijinSkills(kaijin, f.step);
    return [];
  };
  f.specialId = () => (f.mode === 'rider' ? f.form.special : (!isRider ? f.absorbSkill : null));
  f.finisherId = () => {
    if (f.mode === 'rider') return R.finisherFor(rider, f.form, f.loadout.finisher);
    if (!isRider) return R.kaijinFinisherFor(kaijin, f.step, f.loadout.finisher);
    return null;
  };
  f.transformed = () => f.mode === 'rider' || f.mode === 'kaijin';
  // 究極形態のとくせい（glide・flight・superArmor などは効果と同じ名前なので hasBuff でも見える）
  f.trait = () => (f.mode === 'rider' && f.form?.tier === 'ultimate' ? f.form.trait ?? null : null);
  // 必殺技ゲージのたまる速さ（究極・完全体で×2）
  f.gaugeRate = () => {
    if (f.mode === 'rider' && f.form?.tier === 'ultimate') return balance.ultimate?.gaugeRate ?? 2;
    if (f.mode === 'kaijin' && f.step >= 4) return balance.perfect?.gaugeRate ?? 2;
    return 1;
  };
  f.timedLeft = () => (f.timed ? Math.max(0, f.timed.until - W.time) : 0);
  f.weapon = () => f.weapons[f.wIdx];
  f.hasBuff = (key) => f.trait() === key || f.buffs.some(b => b.until > W.time && b[key]);
  f.isBlind = () => W.time < f.blindUntil;
  f.isFrozen = () => W.time < f.frozenUntil;
  f.isFlying = () => f.hasBuff('flight') || f.hasBuff('hover');
  // 遅くする（重ねても一番強いものだけ。変身が解けても残る）
  f.applySlow = (slow, time) => {
    if (!slow) return;
    f.buffs.push({ until: W.time + time, mult: { speed: 1 - slow }, isSlow: true, keepOnDetransform: true });
  };
  // viewer から見えないか（姿を消している・煙の中）
  f.hiddenFrom = (viewer) => {
    if (!viewer || viewer === f) return false;
    const d = Math.hypot(viewer.pos.x - f.pos.x, viewer.pos.z - f.pos.z);
    if (f.hasBuff('stealth') && d > (balance.stealth?.visibleDistance ?? 4)) return true;
    if (f.mode === 'kaijin' && W.weather?.fog && d > W.weather.fog[1] * R.tribeSightMult(kaijin, W.weather, balance)) return true; // 夜・霧の妖族
    return d > 4 && inSmoke(W, f.pos.x, f.pos.z);
  };
  // ミニマップに出る距離の倍率
  f.radarMult = () => (f.mode === 'kaijin' ? R.tribeSightMult(kaijin, W.weather, balance) : 1);

  // ── 持ち物 ──
  f.give = (item) => {
    if (!isRider) { // 怪人はスーパーアイテムだけ持てる（上位体で G 長押しすると取り込む）
      if (!isSuper(item) || f.heldSuper) return false;
      f.heldSuper = item;
      W.tell(f, f.step === 3 ? `${item.name}！ G長押しで取り込むと完全体` : `${item.name}を手に入れた（上位体になったら G長押しで取り込める）`);
      return true;
    }
    const dropOld = (old) => old && W.items.drop(old, f.pos.x + Math.sin(f.facing + 2) * 1.2, f.pos.z + Math.cos(f.facing + 2) * 1.2);
    if (item.type === 'ammo') { // 弾の箱：持っている射撃武器を満タンに
      const guns = f.weapons.filter(w => w?.kind === 'ranged' && w.ammo < (w.ammoMax ?? w.ammo));
      if (!guns.length) { W.tell(f, '弾を足せる射撃武器を持っていない'); return false; }
      for (const w of guns) w.ammo = w.ammoMax;
      W.tell(f, `弾を補充した（${guns.map(w => w.name).join('・')}）`);
      return true;
    }
    const same = item.kind === 'throw' && f.weapons.find(w => w?.kind === 'throw' && w.id === item.id && w.grade === item.grade);
    if (same) { same.count += item.count; W.tell(f, `${item.name} ×${same.count}`); return true; } // 同じ投げる武器はまとめる
    if (item.type === 'weapon' || item.type === 'armament') {
      const empty = f.weapons.indexOf(null);
      if (empty >= 0) { f.weapons[empty] = item; f.wIdx = empty; }
      else { dropOld(f.weapons[f.wIdx]); f.weapons[f.wIdx] = item; }
    } else if (item.type === 'capsule' || isSuper(item)) { // スーパーアイテムはカプセル枠
      if (f.capsules.length < 3) { f.capsules.push(item); f.cIdx = f.capsules.length - 1; }
      else { dropOld(f.capsules[f.cIdx]); f.capsules[f.cIdx] = item; }
    } else if (item.type === 'support') {
      if (f.supports.length < 3) { f.supports.push(item); f.sIdx = f.supports.length - 1; }
      else { dropOld(f.supports[f.sIdx]); f.supports[f.sIdx] = item; }
    } else return false;
    W.tell(f, isSuper(item) ? `${item.name}！ 選んで ${f.mode === 'rider' ? 'R' : 'F'} で究極形態` : `${item.name} を手に入れた`);
    return true;
  };
  f.dropAll = () => {
    const all = [...f.weapons.filter(Boolean), ...f.capsules, ...f.supports, ...(f.heldSuper ? [f.heldSuper] : [])];
    all.forEach((it, i) => {
      const a = (i / Math.max(1, all.length)) * Math.PI * 2;
      W.items.drop(it, f.pos.x + Math.sin(a) * 1.5, f.pos.z + Math.cos(a) * 1.5);
    });
    f.weapons = [null, null]; f.capsules = []; f.supports = []; f.heldSuper = null;
  };
  f.heal = (amount) => {
    if (W.time < f.healBlockUntil) return; // 回復できない
    if (f.mode === 'rider') f.armor = Math.min(f.armorMax, f.armor + amount);
    else f.hp = Math.min(f.maxHp, f.hp + amount);
  };

  // ── ダメージを受ける ──
  f.takeHit = (hit) => {
    if (!f.alive || W.time < f.invulnUntil) return 0;
    const a = f.action;
    if (a?.type === 'transform') {
      if (a.t < 0.5 || a.t > a.dur - 0.3) return 0; // 変身の始めと終わりは無敵
      f.action = null;                               // 途中で攻撃されると中断（カプセルは残る）
      f.cd.transform = 1.5;
      W.tell(f, '変身を中断された！');
    }
    if (a?.type === 'evolve') return 0;
    if (f.hasBuff('invulnerable')) return 0;
    // 次の攻撃を何回まで無効にする（星屑の盾・残像）
    const guard = hit.damage > 0 && f.buffs.find(b => b.until > W.time && b.hitsLeft > 0);
    if (guard) {
      guard.hitsLeft--;
      if (guard.hitsLeft <= 0) guard.until = 0;
      W.effects.ring(f.pos.x, f.pos.z, 1.4, hex(guard.color ?? '#ffffff'), 0.3);
      return 0;
    }

    let amount = hit.damage * R.combinedMult(f.buffs, 'defense', W.time);
    if (hit.projectile) amount *= R.buffValue(f.buffs, 'projDefense', W.time) ?? 1;
    // 避雷などのカウンター
    const counter = f.buffs.find(b => b.until > W.time && b.counter);
    if (counter && hit.from && !hit.counter && hit.from.alive) {
      dealHit(W, f, hit.from, { damage: counter.counter, counter: true });
      W.effects.ring(f.pos.x, f.pos.z, 2.5, hex(counter.color));
    }
    const res = R.applyDamage(f, amount);
    if (hit.from) { f.lastHitBy = hit.from; f.lastHitAt = W.time; }
    R.addGauge(f, balance, res.dealt * balance.finisherGauge.taken);
    applyStatus(hit);
    if (a?.type === 'absorb') { f.action = null; f.absorbProgress = 0; }
    anim('playHurt');
    if (res.broke) detransform();
    if (res.died) die(hit.from, hit);
    return res.dealt;
  };

  // 当たったときの効果（指示書 4-2）。ひるまない（superArmor）ときは止める・飛ばす効果を受けない
  function applyStatus(hit) {
    const now = W.time, st = balance.status ?? {};
    const armored = f.hasBuff('superArmor');
    // できごと：かかった状態異常（ひるまないときは止める・飛ばすものはかからない）
    for (const k of ['freeze', 'stun', 'knockup', 'burn', 'slow', 'blind', 'healBlock', 'invert', 'weaken']) {
      if (hit[k] && !(armored && (k === 'freeze' || k === 'stun' || k === 'knockup'))) W.emit?.('status', { from: hit.from, to: f, status: k });
    }
    if (!armored) {
      if (hit.stun) f.stunUntil = Math.max(f.stunUntil, now + hit.stun);
      if (hit.freeze) {
        const t = Math.min(hit.freeze, st.freezeMax ?? 3);
        f.stunUntil = Math.max(f.stunUntil, now + t);
        f.frozenUntil = Math.max(f.frozenUntil, now + t);
      }
      if (hit.knockup) {
        f.velY = Math.max(f.velY, (balance.gravity * (st.knockupGravity ?? 1) * hit.knockup) / 2);
        f.onGround = false;
        f.stunUntil = Math.max(f.stunUntil, now + hit.knockup);
      }
      if (hit.knock && hit.from) {
        const dx = f.pos.x - hit.from.pos.x, dz = f.pos.z - hit.from.pos.z, d = Math.hypot(dx, dz) || 1;
        f.pos.x += (dx / d) * hit.knock * 0.3; f.pos.z += (dz / d) * hit.knock * 0.3;
      }
      if (hit.pull) {
        const c = hit.pullFrom ?? hit.from?.pos;
        if (c) {
          const dx = c.x - f.pos.x, dz = c.z - f.pos.z, d = Math.hypot(dx, dz);
          const m = Math.min(hit.pull, Math.max(0, d - 1));
          if (d > 0.01) { f.pos.x += (dx / d) * m; f.pos.z += (dz / d) * m; resolveWalls(f.pos, f.pos.y, W.stage.boxes); }
        }
      }
    }
    if (hit.burn) f.burnUntil = Math.max(f.burnUntil, now + hit.burn);
    if (hit.slow) f.applySlow(hit.slow, hit.slowTime ?? 2);
    if (hit.blind) f.blindUntil = Math.max(f.blindUntil, now + hit.blind);
    if (hit.healBlock) f.healBlockUntil = Math.max(f.healBlockUntil, now + hit.healBlock);
    if (hit.invert) f.invertUntil = Math.max(f.invertUntil, now + hit.invert);
    if (hit.weaken) f.buffs.push({ until: now + (hit.weaken.time ?? 5), mult: { attack: hit.weaken.attack ?? 0.75 }, keepOnDetransform: true });
    if (hit.cdUp) for (const k of ['s0', 's1', 's2', 'special']) f.cd[k] += hit.cdUp;
  }

  function detransform() {
    f.mode = 'human';
    f.timed = null;
    f.form = null;
    f.belt = null; // カプセルはこわれる。装着武器は武器枠に残る
    f.armor = 0; f.armorMax = 0;
    f.cd.transform = balance.retransformCooldown;
    f.buffs = f.buffs.filter(b => b.keepOnDetransform);
    W.effects.ring(f.pos.x, f.pos.z, 2.5, 0xffffff);
    W.tell(f, '変身が解けた！ 生身だと危ないぞ');
    W.onDetransform?.(f);
    W.emit?.('detransform', { f });
  }

  function die(by, hit = null) {
    // 復活の御守り：生身で倒されたとき1回だけ起き上がる
    const charm = f.mode === 'human' ? f.supports.find(s => s.passive && s.reviveHp) : null;
    if (charm) {
      f.supports.splice(f.supports.indexOf(charm), 1);
      f.sIdx = Math.min(f.sIdx, Math.max(0, f.supports.length - 1));
      f.hp = charm.reviveHp;
      f.invulnUntil = W.time + 1.5;
      f.burnUntil = 0;
      W.effects.pillar(f.pos.x, f.pos.y, f.pos.z, 0xffd54f);
      W.effects.ring(f.pos.x, f.pos.z, 2.5, 0xffd54f);
      W.tell(f, `${charm.name}が身代わりになった！ HP${charm.reviveHp}で復活`);
      return;
    }
    f.alive = false;
    f.mode = 'dead';
    f.timed = null;
    f.action = null; f.forced = null;
    f.deathTime = W.time;
    model.root.visible = false;
    if (bar) bar.group.visible = false;
    W.effects.pillar(f.pos.x, f.pos.y, f.pos.z, 0x888888);
    f.dropAll();
    const killer = by ?? (W.time - f.lastHitAt < 10 ? f.lastHitBy : null);
    W.emit?.('kill', { by: killer, target: f, hit });
    W.onFighterDown?.(f, killer);
  }
  f.kill = (by) => { if (f.alive) die(by); };

  // ── 変身・フォームチェンジ・進化 ──
  function startTransform(source) {
    const form = R.formFromSource(rider, source);
    if (!form) return false;
    f.action = { type: 'transform', t: 0, dur: balance.transformTime, source, form };
    W.effects.henshin(f, { kind: 'transform', formId: form.id, dur: balance.transformTime }); // ポーズも演出の中で
    W.tell(f, `変身！ ${form.name}`);
    return true;
  }
  // 使ったカプセル（スーパーアイテムも）を持ち物から消す
  function useUpCapsule(source) {
    if (source.type !== 'capsule' && !isSuper(source)) return;
    const i = f.capsules.indexOf(source);
    if (i >= 0) f.capsules.splice(i, 1);
    f.cIdx = Math.min(f.cIdx, Math.max(0, f.capsules.length - 1));
  }
  function finishTransform(a) {
    useUpCapsule(a.source);
    f.belt = a.source;
    f.form = a.form;
    f.mode = 'rider';
    f.armorMax = R.riderArmorMax(balance, rider, a.form);
    f.armor = f.armorMax;
    f.invulnUntil = W.time + 0.3;
    W.effects.pillar(f.pos.x, f.pos.y, f.pos.z, hex(a.form.look.color));
    W.emit?.('transform', { f, form: a.form });
    if (a.form.tier === 'ultimate') startUltimate(a.form);
  }
  function startFormChange(source) {
    const form = R.formFromSource(rider, source);
    if (!form || form === f.form) return false;
    f.action = { type: 'formChange', t: 0, dur: balance.formChangeTime, source, form };
    // 強化フォーム（装着武器）は武器が飛んできて合体、究極は召喚獣の全身が重なる
    W.effects.henshin(f, { kind: form.tier === 'ultimate' ? 'ultimate' : 'formChange', formId: form.id, dur: balance.formChangeTime, armament: source.type === 'armament' });
    return true;
  }
  function finishFormChange(a) {
    const ratio = f.armorMax > 0 ? f.armor / f.armorMax : 1;
    useUpCapsule(a.source);
    f.belt = a.source; // 前に入れていたカプセルは使い切り
    f.form = a.form;
    f.armorMax = R.riderArmorMax(balance, rider, a.form);
    f.armor = Math.max(1, Math.round(f.armorMax * ratio));
    f.cd.formChange = balance.formChangeCooldown;
    W.effects.pillar(f.pos.x, f.pos.y, f.pos.z, hex(a.form.look.color));
    W.tell(f, `フォームチェンジ！ ${a.form.name}`);
    W.emit?.('formChange', { f, form: a.form });
    if (a.form.tier === 'ultimate') startUltimate(a.form);
  }

  // ── 究極形態（ライダー）・完全体（怪人）。90秒たつと強化フォーム・上位体に戻る ──
  function startUltimate(form) {
    f.timed = { kind: 'ultimate', until: W.time + R.ultimateDuration(balance, form) };
    f.traitTimer = 0; f.auraTimer = 0;
    W.effects.beast(f, hex(form.look.accent), 1.6); // 召喚獣の全身が現れて体に重なる
    W.tell(f, `究極形態！ ${form.name}（${Math.round(R.ultimateDuration(balance, form))}秒）`);
    W.feedAll?.(`${f.name} が ${form.name} になった！`);
    W.emit?.('ultimate', { f, form });
  }
  function startPerfect() {
    const oldMax = f.maxHp;
    f.step = 4;
    f.maxHp = R.kaijinHpMax(kaijin, f.stage());
    f.hp = Math.min(f.maxHp, f.hp + (f.maxHp - oldMax));
    f.timed = { kind: 'perfect', until: W.time + R.perfectDuration(balance, kaijin) };
    W.effects.pillar(f.pos.x, f.pos.y, f.pos.z, hex(kaijin.accent));
    W.effects.beast(f, hex(kaijin.color), 1.6);
    W.effects.henshin(f, { kind: 'perfect', dur: 1.6 });
    W.tell(f, `完全体！ ${f.stage().name}（${Math.round(R.perfectDuration(balance, kaijin))}秒）`);
    W.feedAll?.(`${f.name} が完全体 ${f.stage().name} になった！`);
    W.emit?.('perfect', { f });
  }
  function endTimed() {
    const t = f.timed;
    f.timed = null;
    if (t.kind === 'ultimate' && f.mode === 'rider') {
      const back = R.ultimateRevertForm(balance, rider, f.form);
      const ratio = f.armorMax > 0 ? f.armor / f.armorMax : 1; // 変身のHPは比率を保つ
      f.form = back;
      f.belt = W.items.makeCapsule(rider, back);
      f.armorMax = R.riderArmorMax(balance, rider, back);
      f.armor = Math.max(1, Math.round(f.armorMax * ratio));
      if (f.action?.type === 'formChange') f.action = null;
      W.effects.pillar(f.pos.x, f.pos.y, f.pos.z, hex(back.look.color));
      W.tell(f, `究極の時間が終わった… ${R.formLabel(back)}に戻った`);
    } else if (t.kind === 'perfect' && f.mode === 'kaijin') {
      const ratio = f.hp / Math.max(1, f.maxHp);
      f.step = R.perfectRevertStep(balance);
      f.maxHp = R.kaijinHpMax(kaijin, f.stage());
      f.hp = Math.max(1, Math.round(f.maxHp * ratio));
      W.effects.pillar(f.pos.x, f.pos.y, f.pos.z, hex(kaijin.color));
      W.tell(f, `完全体の時間が終わった… ${f.stage().name}に戻った`);
    }
  }
  // 究極のとくせいのうち、毎フレーム動くもの（regen・autoFire・slowAura）
  function updateTrait(dt) {
    const tr = f.trait();
    if (!tr) return;
    const ut = balance.ultimateTraits ?? {};
    if (tr === 'regen') f.heal((ut.regen?.perSecond ?? 3) * dt);
    if (tr === 'autoFire') {
      f.traitTimer -= dt;
      if (f.traitTimer <= 0) { f.traitTimer = ut.autoFire?.interval ?? 0.4; autoFireAt(W, f, ut.autoFire ?? {}); }
    }
    if (tr === 'slowAura') {
      f.traitTimer -= dt;
      const r = ut.slowAura?.radius ?? 6;
      if (f.traitTimer <= 0) {
        f.traitTimer = 0.25;
        for (const t of hostilesOf(W, f)) {
          if (t.applySlow && Math.hypot(t.pos.x - f.pos.x, t.pos.z - f.pos.z) <= r + (t.radius ?? 0.5)) t.applySlow(ut.slowAura?.slow ?? 0.2, 0.5);
        }
      }
      f.auraTimer -= dt;
      if (f.auraTimer <= 0) { f.auraTimer = 1.5; W.effects.ring(f.pos.x, f.pos.z, r, hex(f.form.look.accent), 0.8); }
    }
  }
  function finishEvolve() {
    const oldMax = f.maxHp;
    f.evolve -= R.evolveCost(balance, f.step);
    f.step++;
    f.maxHp = R.kaijinHpMax(kaijin, f.stage());
    f.hp = Math.min(f.maxHp, f.hp + (f.maxHp - oldMax));
    W.effects.pillar(f.pos.x, f.pos.y, f.pos.z, hex(kaijin.color));
    W.tell(f, `進化！ ${f.stage().name}`);
    W.emit?.('evolve', { f, step: f.step });
  }

  // ── 吸収（怪人）・救助と拾う（ライダー） ──
  function absorbValue(target) {
    if (target.isCitizen) return balance.evolveValue.citizen;
    const it = target.item;
    if (it.type === 'capsule' && it.grade === 'normal') return balance.evolveValue.capsule;
    return balance.evolveValue[it.grade] ?? balance.evolveValue.normal;
  }
  function absorbKind(target) {
    if (target.isCitizen) return 'npc';
    const it = target.item;
    if (it.type === 'weapon' || it.type === 'armament') return 'weapon';
    if (it.type === 'capsule') return 'capsule';
    return it.heal ? 'heal' : 'support';
  }
  function updateAbsorb(dt, hold) {
    if (!hold) { if (f.action?.type === 'absorb') f.action = null; f.absorbProgress = 0; f.absorbTarget = null; return; }
    // 上位体でスーパーアイテムを持っていたら、まずそれを取り込む（完全体）
    if (f.heldSuper && R.canUseSuper(f) && !f.absorbTarget?.heldSuper) { f.absorbTarget = { heldSuper: true, pos: f.pos }; f.absorbProgress = 0; }
    if (!f.absorbTarget || f.absorbTarget.gone || Math.hypot(f.absorbTarget.pos.x - f.pos.x, f.absorbTarget.pos.z - f.pos.z) > 2.6) {
      f.absorbTarget = W.citizens.nearest(f.pos.x, f.pos.z, 2.4) ?? W.items.nearest(f.pos.x, f.pos.z, 2.4, it => !isSuper(it) || !f.heldSuper);
      f.absorbProgress = 0;
      if (!f.absorbTarget) { if (f.action?.type === 'absorb') f.action = null; return; }
    }
    const need = f.absorbTarget.isCitizen ? balance.absorbTime.citizen : balance.absorbTime.item;
    if (f.absorbTarget.heldSuper && f.absorbProgress === 0) W.effects.crest(f, hex(kaijin.accent), need);
    f.action = { type: 'absorb', t: f.absorbProgress, dur: need };
    if (f.absorbTarget.isCitizen) f.absorbTarget.hold = W.time + 0.2; // 吸収中は逃げられない
    f.absorbProgress += dt;
    if (f.absorbProgress >= need) {
      const t = f.absorbTarget;
      f.absorbTarget = null; f.absorbProgress = 0; f.action = null;
      // スーパーアイテム：上位体なら完全体、まだなら持っておく
      if (t.heldSuper) { f.heldSuper = null; startPerfect(); return; }
      if (isSuper(t.item)) {
        W.items.take(t);
        if (R.canUseSuper(f)) startPerfect(); else f.give(t.item);
        return;
      }
      f.evolve += absorbValue(t);
      f.absorbSkill = kaijin.absorbMoves[absorbKind(t)];
      f.cd.special = 0;
      f.stats.absorbed++;
      W.emit?.('absorb', { f, what: absorbKind(t) });
      const heal = R.tribeAbsorbHeal(kaijin, W.weather, balance); // 西：取り込むたびに回復
      if (heal) f.hp = Math.min(f.maxHp, f.hp + f.maxHp * heal);
      if (t.isCitizen) W.citizens.remove(t); else W.items.take(t);
      W.effects.ring(f.pos.x, f.pos.z, 2.2, 0xe040fb);
      W.tell(f, `吸収！ 新しい技：${data.moveById[f.absorbSkill].name}（X）`);
    }
  }
  function pickupOrRescue() {
    const it = W.items.nearest(f.pos.x, f.pos.z, 2.4);
    const cz = W.citizens.nearest(f.pos.x, f.pos.z, 2.4);
    const dIt = it ? Math.hypot(it.pos.x - f.pos.x, it.pos.z - f.pos.z) : 99;
    const dCz = cz ? Math.hypot(cz.pos.x - f.pos.x, cz.pos.z - f.pos.z) : 99;
    if (cz && dCz <= dIt) { W.citizens.rescue(cz, f); return; }
    if (it && f.give(it.item)) W.items.take(it);
  }

  // ── 攻撃 ──
  // 攻撃すると解ける隠れ身
  function breakStealth() {
    if (f.buffs.some(b => b.stealth && b.breakOnAttack)) f.buffs = f.buffs.filter(b => !(b.stealth && b.breakOnAttack));
  }

  function basicAttack() {
    breakStealth();
    basicAttackInner();
    const atk = R.buffValue(f.buffs, 'atkSpeed', W.time); // 左クリックの間隔を短く
    if (atk) f.cd.attack /= atk;
  }
  function basicAttackInner() {
    const w = f.weapon();
    if (!isRider) { // 怪人の爪
      const st = f.stage();
      meleeSwing(W, f, { damage: 14 * f.attackMult(), range: 2.2 * st.scale, angle: 110, knock: 1.5, color: hex(kaijin.color) });
      anim('playAttack', 'swing');
      f.cd.attack = 0.5;
      return;
    }
    if (w && (w.kind === 'melee' || w.type === 'armament')) {
      const g = data.items.grades[w.grade]?.mult ?? 1;
      meleeSwing(W, f, { ...elementHit(w), damage: w.damage * g * f.attackMult(), range: w.range, angle: w.angle, knock: w.knock ?? 2, color: hex(w.color ?? '#ffffff') });
      anim('playAttack', w.id === 'dual_blades' ? (f.combo++ % 2 ? 'punchL' : 'swing') : 'swing'); // 双剣は左右の連撃
      f.cd.attack = w.cooldown;
      return;
    }
    if (w && w.kind === 'ranged' && w.ammo > 0) { fireWeapon(w, 1); return; }
    if (w && w.kind === 'throw' && w.count > 0) { throwWeapon(w); return; }
    if (f.mode === 'rider') { // フォームの武器
      meleeSwing(W, f, { damage: balance.riderWeaponDamage * f.attackMult(), range: 2.8, angle: 110, knock: 2, color: hex(f.form.look.accent) });
      anim('playAttack', 'swing');
      f.cd.attack = 0.4;
      return;
    }
    // 生身：パンチ→パンチ→キック
    const kinds = ['punchR', 'punchL', 'kick'];
    const kind = kinds[f.combo % 3];
    meleeSwing(W, f, { damage: kind === 'kick' ? balance.comboFinisherDamage : balance.punchDamage, range: balance.punchRange, angle: 90, knock: kind === 'kick' ? 4 : 1.2, color: 0xffffff, quiet: true });
    anim('playAttack', kind);
    f.combo++; f.comboTimer = 0.8;
    f.cd.attack = balance.punchCooldown;
  }

  // ── 武器（4-8）──
  // エピックの属性：炎＝やけど、雷＝ときどきしびれ、氷＝遅く
  function elementHit(w) {
    const el = w?.element && data.items.elements?.[w.element];
    if (!el) return {};
    if (el.burn) return { burn: el.burn };
    if (el.stunChance) return W.rng.next() < el.stunChance ? { stun: el.stun } : {};
    if (el.slow) return { slow: el.slow, slowTime: el.slowTime };
    return {};
  }
  const ELEMENT_COLOR = { fire: 0xff7043, thunder: 0xffee58, ice: 0x81d4fa };
  // 射撃武器を撃つ。power：ため撃ちの割合（0〜1、ロングボウ）
  function fireWeapon(w, power) {
    const g = data.items.grades[w.grade]?.mult ?? 1;
    const pellets = w.pellets ?? 1;
    let dmg = (w.charge ? (w.minDamage ?? 0) + ((w.damage - (w.minDamage ?? 0)) * power) : w.damage) * g * f.attackMult();
    if (w.maxDamage) dmg = Math.min(dmg, w.maxDamage / pellets); // 散弾は全部当たっても maxDamage まで
    const color = ELEMENT_COLOR[w.element] ?? (w.explode ? 0xff8a65 : 0xfff59d);
    for (let i = 0; i < pellets; i++) {
      const off = pellets > 1 ? ((i / (pellets - 1)) - 0.5) * (w.spread * Math.PI / 180) : 0;
      fireProjectile(W, f, { ...elementHit(w), damage: dmg, speed: w.speed, range: w.range, angleOffset: off, color, size: w.explode ? 0.35 : w.charge ? 0.12 + 0.1 * power : 0.15, explode: w.explode, falloff: w.falloff });
    }
    anim('playAttack', 'punchR');
    f.cd.attack = w.cooldown;
    w.ammo--;
    if (w.ammo <= 0) W.tell(f, w.ammoRegen ? `${w.name} の弾切れ（少しずつ戻る）` : `${w.name} の弾切れ（弾の箱で補充）`);
  }
  // 投げる武器：count 個の消耗品。なくなったら手から消える
  // 山なりに投げる物：プレイヤーはカメラの上下の向きで距離が決まる（下を向くほど近く）。
  // NPC（aimPitch なし）は前（25度以内）にいる相手の所に落とす。いなければ range いっぱいまで
  function throwRange(w) {
    if (!w.gravity) return w.range;
    if (typeof f.aimPitch === 'number') return R.throwDistance(f.aimPitch, w.range, balance.throwAim);
    let best = w.range;
    for (const t of hostilesOf(W, f)) {
      if (!t.isFighter && !t.mobile && !t.isBoss) continue;
      const dx = t.pos.x - f.pos.x, dz = t.pos.z - f.pos.z, d = Math.hypot(dx, dz);
      if (d < 2 || d > best) continue;
      if ((dx * Math.sin(f.facing) + dz * Math.cos(f.facing)) / d > Math.cos(25 * Math.PI / 180)) best = d;
    }
    return best;
  }
  function throwWeapon(w) {
    const g = data.items.grades[w.grade]?.mult ?? 1;
    fireProjectile(W, f, {
      ...elementHit(w), damage: w.damage * g * f.attackMult(), speed: w.speed, range: throwRange(w), gravity: w.gravity, fuse: w.fuse,
      explode: w.explode, sticky: w.sticky, blindRadius: w.blindRadius, blind: w.blind,
      color: w.id === 'flashbang' ? 0xffffff : w.id === 'throwing_knife' ? 0xcfd8dc : 0x558b2f, size: w.id === 'throwing_knife' ? 0.14 : 0.25
    });
    anim('playAttack', 'punchR');
    f.cd.attack = w.cooldown;
    w.count--;
    if (w.count <= 0) { f.weapons[f.weapons.indexOf(w)] = null; W.tell(f, `${w.name} を使い切った`); }
  }
  // 射撃武器の弾が少しずつ戻る（ammoRegen 発／秒）
  function regenAmmo(dt) {
    for (const w of f.weapons) {
      if (!w?.ammoRegen || w.ammo >= (w.ammoMax ?? w.ammo)) continue;
      w.regenT = (w.regenT ?? 0) + dt * w.ammoRegen;
      if (w.regenT >= 1) { w.regenT -= 1; w.ammo++; }
    }
  }
  f.chargeRatio = () => { const w = f.weapon(); return w?.charge && f.chargeT > 0 ? Math.min(1, f.chargeT / w.charge) : 0; };
  f.radarRange = () => f.buffs.reduce((m, b) => (b.until > W.time && b.radar ? Math.max(m, b.radar) : m), 0);

  function useMove(id, cdKey, opts = {}) {
    const base = data.moveById[id];
    if (!base) return false;
    if (base.damage) breakStealth();
    const ut = balance.ultimateTraits;
    const pm = f.mode === 'kaijin' ? R.perfectMove(base, f.step) : { move: base, bonus: 1 }; // 完全体の吸収技は×1.5
    const move = R.traitMove(pm.move, f.trait(), ut);
    executeMove(W, f, move, pm.bonus !== 1 ? { ...opts, bonus: (opts.bonus ?? 1) * pm.bonus } : opts);
    if (cdKey) f.cd[cdKey] = (move.cooldown ?? 10) * (f.mode === 'rider' ? R.statMult(rider, f.form, 'cooldown') : 1) * R.traitCooldownMult(f.trait(), ut);
    anim('playAttack', move.kick ? 'kick' : (move.shape === 'projectile' || move.shape === 'beam' ? 'punchR' : 'swing'));
    return true;
  }

  // ── 毎フレームの更新 ──
  f.update = (dt, ctrlIn) => {
    if (!f.alive) return;
    for (const k in f.cd) f.cd[k] = Math.max(0, f.cd[k] - dt);
    if (f.buffs.length) f.buffs = f.buffs.filter(b => b.until > W.time);
    const ctrl = f.human && W.time < f.invertUntil ? invertCtrl(ctrlIn) : ctrlIn;
    f.aimPitch = ctrl.aimPitch; // 投げる距離（プレイヤーだけ）

    // 位置の履歴（時間を戻る技のため。0.1秒ごとに3.5秒分）
    f.historyTimer -= dt;
    if (f.historyTimer <= 0) {
      f.historyTimer = 0.1;
      f.history.push({ x: f.pos.x, y: f.pos.y, z: f.pos.z, t: W.time });
      if (f.history.length > 35) f.history.shift();
    }
    // 少しずつ回復・自動で撃つ
    for (const b of f.buffs) {
      if (b.regen) f.heal(b.regen * dt);
      if (b.autoFire) {
        b.fireTimer = (b.fireTimer ?? 0) - dt;
        if (b.fireTimer <= 0) { b.fireTimer = b.autoFire.interval ?? 0.3; autoFireAt(W, f, b.autoFire); }
      }
    }
    R.addGauge(f, balance, balance.finisherGauge.perSecond * dt);
    updateTrait(dt);
    regenAmmo(dt);
    if (f.timed && W.time >= f.timed.until) endTimed();
    f.comboTimer -= dt; if (f.comboTimer <= 0) f.combo = 0;

    // やけど
    if (W.time < f.burnUntil) {
      f.burnTick -= dt;
      if (f.burnTick <= 0) { f.burnTick = 0.5; f.takeHit({ damage: 2.5, from: f.lastHitBy }); if (!f.alive) return; }
    }

    // 行動中（変身・進化・アイテム使用など）
    const a = f.action;
    if (a && a.type !== 'absorb') {
      a.t += dt;
      if (a.t >= a.dur) {
        f.action = null;
        if (a.type === 'transform') finishTransform(a);
        else if (a.type === 'formChange') finishFormChange(a);
        else if (a.type === 'evolve') finishEvolve();
        else if (a.type === 'support') useSupportNow(a.item);
      }
    }

    const stunned = W.time < f.stunUntil;
    const blocked = stunned || (f.action && ACTION_BLOCKS_MOVE[f.action.type]);
    let moving = false;

    if (f.forced) {
      // ダッシュ技・飛びかかり技で動かされている
      const fo = f.forced;
      fo.t -= dt;
      f.pos.x += fo.vx * dt; f.pos.z += fo.vz * dt;
      if (fo.onTick) fo.onTick(f);
      if (fo.t <= 0) { f.forced = null; fo.onEnd?.(f); }
    } else if (!blocked) {
      const len = Math.hypot(ctrl.moveX, ctrl.moveZ);
      moving = len > 0.05 && !f.hasBuff('root'); // 石化中は動けない
      const slow = f.action?.type === 'support' ? 0.5 : 1;
      const speed = f.speed() * (ctrl.dash && f.action?.type !== 'support' ? balance.dashMultiplier : 1) * slow;
      const nx = moving ? ctrl.moveX / Math.max(1, len) : 0, nz = moving ? ctrl.moveZ / Math.max(1, len) : 0;
      const snow = W.weather?.slip && f.onGround; // 雪：足が少し滑る
      if (W.time < f.slipUntil || snow) { // 滑る床：動きに慣性
        const k = Math.min(1, dt * (W.time < f.slipUntil ? 2.5 : 1 / W.weather.slip));
        f.slipVel.x += (nx * speed - f.slipVel.x) * k; f.slipVel.z += (nz * speed - f.slipVel.z) * k;
      } else { f.slipVel.x = nx * speed; f.slipVel.z = nz * speed; }
      f.pos.x += f.slipVel.x * dt; f.pos.z += f.slipVel.z * dt;
      if (moving) {
        if (!ctrl.lockFace) {
          let diff = Math.atan2(nx, nz) - f.facing;
          diff = Math.atan2(Math.sin(diff), Math.cos(diff));
          f.facing += diff * Math.min(1, dt * 14);
        }
      }
      if (ctrl.lockFace) f.facing = ctrl.faceYaw;
      f.speedNow = moving ? speed : 0;
      if (f.onGround && ctrl.jump) { f.velY = balance.jumpSpeed * (f.mode === 'rider' ? R.statMult(rider, f.form, 'jump') : 1); f.onGround = false; }

      const aim = () => { f.facing = ctrl.faceYaw; };
      const busy = !!f.action;

      // 左クリック
      const bow = isRider && f.weapon()?.charge && f.weapon().ammo > 0 ? f.weapon() : null;
      if (bow) { // ロングボウ：押している間ためて、離すと撃つ
        if (ctrl.attack && f.cd.attack <= 0 && !busy) { aim(); f.chargeT = (f.chargeT ?? 0) + dt; }
        else if (f.chargeT > 0) { aim(); breakStealth(); fireWeapon(bow, Math.min(1, f.chargeT / bow.charge)); f.chargeT = 0; }
      } else {
        f.chargeT = 0;
        if (ctrl.attack && f.cd.attack <= 0 && !busy) { aim(); basicAttack(); }
      }

      if (!busy && f.transformed()) {
        const skills = f.skillIds();
        for (let i = 0; i < 3; i++) {
          if (ctrl.skill?.[i] && skills[i] && f.cd['s' + i] <= 0) { aim(); useMove(skills[i], 's' + i); break; }
        }
        const sp = f.specialId();
        if (ctrl.special && sp && f.cd.special <= 0) { aim(); useMove(sp, 'special'); }
        if (ctrl.finisher && f.gauge >= balance.finisherGauge.max) {
          aim();
          f.gauge = 0;
          f.invulnUntil = W.time + 0.4;
          useMove(f.finisherId(), null, { finisher: true, bonus: f.form?.tier === 'alt' ? 1.15 : 1 });
          W.emit?.('finisher', { f, move: data.moveById[f.finisherId()] });
          W.effects.henshin(f, { kind: 'finisher', dur: 1.8 }); // 必殺技時の決め台詞
          W.tell(f, `必殺技！ ${data.moveById[f.finisherId()]?.name ?? ''}`);
        }
      }

      // F：変身（生身のとき）
      if (isRider && ctrl.transform && f.mode === 'human' && !busy) {
        if (f.cd.transform > 0) { W.tell(f, `変身できるまで あと${Math.ceil(f.cd.transform)}秒`); }
        else {
          const w = f.weapon();
          const cap = f.capsules[f.cIdx];
          if (isSuper(cap)) startTransform(cap); // 生身からそのまま究極へ
          else if (R.isArmamentFor(rider.id, w)) startTransform(w);
          else if (R.canUseCapsule(rider.id, cap)) startTransform(cap);
          else W.tell(f, f.capsules.length ? 'このカプセルは自分のベルトに合わない' : 'カプセルを持っていない');
        }
      }
      // R：フォームチェンジ
      if (isRider && ctrl.formChange && f.mode === 'rider' && !busy) {
        const cap0 = f.capsules[f.cIdx];
        if (f.form.tier === 'ultimate') W.tell(f, `究極の間はフォームチェンジできない（あと${Math.ceil(f.timedLeft())}秒）`);
        else if (isSuper(cap0)) startFormChange(cap0); // スーパーアイテムはクールタイムなしで究極へ
        else if (f.cd.formChange > 0) { W.tell(f, `フォームチェンジまで あと${Math.ceil(f.cd.formChange)}秒`); }
        else {
          const w = f.weapon(), cap = f.capsules[f.cIdx];
          const ok = (R.isArmamentFor(rider.id, w) && (f.form.tier === 'base' || f.form.tier === 'alt') && startFormChange(w))
            || (R.canUseCapsule(rider.id, cap) && startFormChange(cap));
          if (!ok) W.tell(f, 'チェンジに使えるカプセルがない');
        }
      }
      // G：拾う・救助（ライダー） / 長押しで吸収（怪人）
      // G：近くに封印装置があれば起動（だれでも）
      if (ctrl.pickup && !busy && W.gimmicks?.use(f)) { /* 起動した */ }
      else if (isRider && ctrl.pickup && !busy) pickupOrRescue();
      if (ctrl.useSupport && !busy && f.supports.length) {
        const it = f.supports[f.sIdx];
        if (it.passive) W.tell(f, `${it.name}は持っているだけで効く`);
        else f.action = { type: 'support', t: 0, dur: it.useTime ?? 0.5, item: it };
      }
    }
    if (!isRider && !stunned && !f.forced && (!f.action || f.action.type === 'absorb')) updateAbsorb(dt, ctrl.absorbHold);

    // 持ち物の切り替え
    if (ctrl.cycleSupport && f.supports.length) f.sIdx = (f.sIdx + 1) % f.supports.length;
    if (ctrl.weaponNext) f.wIdx = (f.wIdx + 1) % 2;
    if (ctrl.capsuleSelect >= 0 && ctrl.capsuleSelect < f.capsules.length) f.cIdx = ctrl.capsuleSelect;

    // 進化（怪人）
    if (!isRider && f.step < 3 && !f.action && f.evolve >= R.evolveCost(balance, f.step)) {
      f.action = { type: 'evolve', t: 0, dur: balance.evolveTime };
      W.effects.henshin(f, { kind: 'evolve', dur: balance.evolveTime, step: f.step + 1 });
    }

    // 壁・地面・重力
    resolveWalls(f.pos, f.pos.y, W.stage.boxes);
    clampToMap(f.pos, W.stage.halfW, W.stage.halfD);
    const ground = groundHeightAt(f.pos.x, f.pos.z, f.pos.y, W.stage.boxes);
    let g = balance.gravity;
    const ut = balance.ultimateTraits ?? {};
    if (f.hasBuff('flight')) { // 自由に飛ぶ：Space で上昇、Shift で下降
      g = 0;
      const lift = ut.flight?.lift ?? 6;
      f.velY = ctrl.jumpHeld ? lift : ctrl.dash && !f.onGround ? -lift : 0;
      if (f.pos.y >= (ut.flight?.maxHeight ?? 20) && f.velY > 0) f.velY = 0;
    } else if (f.hasBuff('hover') && !f.onGround) { g = 0; f.velY = 0; } // 空中にとどまる
    else if (f.hasBuff('glide') && f.velY < 0) g *= ut.glide?.gravity ?? 0.35; // ゆっくり落ちる
    const push = R.buffValue(f.buffs, 'push', W.time);
    if (push && !f.onGround) { f.pos.x += Math.sin(f.facing) * push * dt; f.pos.z += Math.cos(f.facing) * push * dt; }
    f.velY -= g * dt;
    f.pos.y += f.velY * dt;
    if (f.pos.y <= ground) { f.pos.y = ground; f.velY = 0; f.onGround = true; }
    else if (f.pos.y > ground + 0.05) f.onGround = false;

    syncModel(dt);
  };

  // 操作の左右が逆になる（相手の妨害技）
  function invertCtrl(c) {
    const fx = Math.sin(c.faceYaw), fz = Math.cos(c.faceYaw);
    const fwd = c.moveX * fx + c.moveZ * fz;
    const rx = c.moveX - fwd * fx, rz = c.moveZ - fwd * fz;
    return { ...c, moveX: fwd * fx - rx, moveZ: fwd * fz - rz };
  }

  function useSupportNow(it) {
    const i = f.supports.indexOf(it);
    if (i < 0) return;
    f.supports.splice(i, 1);
    f.sIdx = Math.min(f.sIdx, Math.max(0, f.supports.length - 1));
    if (it.heal) f.heal(it.heal);
    if (it.shield) f.shield = Math.min(100, f.shield + it.shield);
    if (it.speedMult) f.buffs.push({ until: W.time + it.duration, mult: { speed: it.speedMult }, keepOnDetransform: true });
    if (it.gauge) R.addGauge(f, balance, it.gauge);
    if (it.smoke) addDeployable(W, f, { deploy: 'smoke', radius: it.smoke.radius, life: it.smoke.life }, f.pos.x, f.pos.z, 0, 0xb0bec5);
    if (it.reveal) { f.buffs.push({ until: W.time + it.reveal, radar: it.radius ?? 40, keepOnDetransform: true }); W.tell(f, `${it.radius ?? 40}m以内の相手がミニマップに出る（${it.reveal}秒）`); }
    if (it.resetCooldowns) { for (const k of ['s0', 's1', 's2', 'special']) f.cd[k] = 0; W.tell(f, '技がすぐ使えるようになった！'); }
    W.effects.ring(f.pos.x, f.pos.z, 1.6, 0x69f0ae);
  }

  function syncModel(dt) {
    const key = `${f.mode}|${f.form?.id ?? ''}|${f.step}`;
    if (key !== f.lookKey) {
      f.lookKey = key;
      if (f.mode === 'rider') model.setLook(riderLook(rider, f.form, look.rider));
      else if (f.mode === 'kaijin') model.setLook(kaijinLook(kaijin, f.stage(), { ...look.kaijin, pattern: f.loadout?.pattern ?? look.kaijin?.pattern }, data.customize));
      else if (f.mode === 'human') model.setLook({ mode: 'human', accentColor: hex(rider.color) });
      f.radius = 0.5 * (f.mode === 'kaijin' ? f.stage().scale : 1);
      f.height = 2 * (f.mode === 'kaijin' ? f.stage().scale : 1);
    }
    model.root.position.copy(f.pos);
    model.root.rotation.y = f.facing;
    model.update(dt, f.speedNow, f.onGround);
    model.setTint?.(f.isFrozen() ? 0x2a5d7a : 0x000000);
    const hidden = !f.isPlayer && f.hiddenFrom(W.player);
    if (!f.isPlayer) model.root.visible = !hidden;
    if (bar) bar.group.visible = !hidden;
    if (bar && W.camera && !hidden) {
      const ratio = f.mode === 'rider' ? f.armor / f.armorMax : f.hp / f.maxHp;
      const color = f.mode === 'rider' ? 0x4fc3f7 : (f.mode === 'kaijin' ? 0xef5350 : 0x66bb6a);
      bar.set(ratio, color, f.pos.x, f.pos.y + f.height + 0.45, f.pos.z, W.camera);
    }
  }

  // 生まれたときのカプセル（ライダーは自分の基本フォームを1つ持って始まる）
  if (isRider && cfg.startCapsule !== false) f.give(W.items.makeCapsule(rider, rider.forms[0]));

  f.respawn = (x, z) => {
    Object.assign(f, {
      alive: true, mode: isRider ? 'human' : 'kaijin', step: 1, evolve: 0, form: null, belt: null,
      armor: 0, armorMax: 0, shield: 0, action: null, forced: null, buffs: [], stunUntil: 0, burnUntil: 0,
      frozenUntil: 0, blindUntil: 0, healBlockUntil: 0, invertUntil: 0, slipUntil: 0, history: [],
      absorbSkill: null, lookKey: '', timed: null, heldSuper: null
    });
    f.maxHp = isRider ? balance.humanHp : R.kaijinHpMax(kaijin, firstStage);
    f.hp = f.maxHp;
    f.pos.set(x, 0, z); f.velY = 0;
    model.root.visible = true;
    if (bar) bar.group.visible = true;
    if (isRider) f.give(W.items.makeCapsule(rider, rider.forms[0]));
  };

  // ソロ限定モードの始め方：すぐに変身した状態にする（演出なし・できごとの transform も出さない）
  f.forceForm = (form) => {
    if (!isRider || !form) return;
    f.action = null;
    // 持っている同じフォームのカプセル（始めに持っている基本のカプセルなど）はベルトに入れたことにする
    const same = f.capsules.findIndex(c => c.type === 'capsule' && c.formId === form.id);
    if (same >= 0) { f.capsules.splice(same, 1); f.cIdx = Math.min(f.cIdx, Math.max(0, f.capsules.length - 1)); }
    f.belt = W.items.makeCapsule(rider, form);
    f.form = form;
    f.mode = 'rider';
    f.armorMax = R.riderArmorMax(balance, rider, form);
    f.armor = f.armorMax;
  };
  // 怪人の段階を決める（1〜3。完全体はスーパーアイテムで）
  f.setStep = (step) => {
    if (isRider) return;
    f.step = Math.max(1, Math.min(3, step));
    f.maxHp = R.kaijinHpMax(kaijin, f.stage());
    f.hp = f.maxHp;
  };

  f.dispose = () => { W.scene.remove(model.root); if (bar) W.scene.remove(bar.group); };
  f.hostiles = () => hostilesOf(W, f);
  return f;
}
