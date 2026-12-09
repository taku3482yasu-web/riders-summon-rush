// ゲームの決まりごと（画面に関係しない計算）。Unity版でも同じ考え方で作り直せるように、Three.js を使わない。

// 変身に使えるか：カプセルとベルト（ドライバー）の riderId が同じかどうかだけで決める
export function canUseCapsule(driverId, capsule) {
  return !!capsule && capsule.riderId === driverId;
}

// カプセルにしてよいフォーム（grade：normal＝基本・別フォーム、rare＝強化。究極のカプセルは作らない）
export function capsuleForms(items, rider, grade) {
  const tiers = items.spawn.capsuleTiers?.[grade] ?? (grade === 'rare' ? ['enhanced'] : ['base', 'alt']);
  return rider.forms.filter(f => tiers.includes(f.tier));
}

// ジャンプ力とクールタイムの倍率（stats.jump / stats.cooldown。無いときは1）
export function statMult(rider, form, key) {
  return (rider?.stats?.[key] ?? 1) * (form?.stats?.[key] ?? 1);
}

// HUD に出すフォーム名（究極は「焔極」のように名前だけ）
export function formLabel(form) {
  return form.tier === 'ultimate' ? form.name : `${form.name}フォーム`;
}

// 装着武器か
export function isArmamentFor(driverId, weapon) {
  return !!weapon && weapon.type === 'armament' && weapon.riderId === driverId;
}

// 今のフォームで使う必殺技のID（強化・究極では finisherChange で変化）
export function finisherFor(rider, form, chosenId) {
  return form?.finisherChange?.[chosenId] ?? chosenId;
}

// 怪人の必殺技：完全体（4段階目）なら完全体版
export function kaijinFinisherFor(kaijin, step, chosenBase) {
  const f = kaijin.finishers.find(x => x.base === chosenBase) ?? kaijin.finishers[0];
  return step >= 4 ? f.perfect : f.base;
}

// 怪人の固有技（進化で増える）：Q＝幼体、E＝成体、C＝上位体
export function kaijinSkills(kaijin, step) {
  return kaijin.stages.filter(s => s.skill && s.step <= step).map(s => s.skill);
}

// 変身のHP（フォームの段階とHP倍率から）
export function riderArmorMax(balance, rider, form) {
  const base = balance.riderHp[form.tier] ?? balance.riderHp.base;
  return Math.round(base * rider.stats.hp * form.stats.hp);
}

export function kaijinHpMax(kaijin, stage) {
  return Math.round(stage.hp * kaijin.roleStats.hp);
}

// ダメージの受け方。ライダーは「変身のHP」→（0になったら変身解除）、生身はHP、怪人はHP。
// 戻り値：{ dealt, broke（変身が解けた）, died }
export function applyDamage(f, amount) {
  if (amount <= 0) return { dealt: 0, broke: false, died: false };
  if (f.shield > 0) {
    const s = Math.min(f.shield, amount);
    f.shield -= s; amount -= s;
    if (amount <= 0) return { dealt: s, broke: false, died: false };
  }
  if (f.mode === 'rider') {
    const dealt = Math.min(f.armor, amount);
    f.armor -= dealt;
    return { dealt, broke: f.armor <= 0, died: false }; // あふれた分は生身に通さない
  }
  const dealt = Math.min(f.hp, amount);
  f.hp -= dealt;
  return { dealt, broke: false, died: f.hp <= 0 };
}

// 必殺技ゲージ
export function addGauge(f, balance, amount) {
  f.gauge = Math.min(balance.finisherGauge.max, f.gauge + amount);
}

// 進化に必要な量（上位体→完全体はゲージではなれない）
export function evolveCost(balance, step) {
  return balance.evolveCost[step - 1] ?? Infinity;
}

// 能力の倍率を、かかっている効果からまとめる
// 遅くする効果（isSlow）は重ねても一番強いものだけ（指示書 4-2）
export function combinedMult(buffs, key, now, slowMin = 0) {
  let m = 1, slow = 1;
  for (const b of buffs) if (b.until > now && b.mult?.[key] !== undefined) {
    if (key === 'defense') m = Math.min(m, b.mult[key]);
    else if (b.isSlow) slow = Math.min(slow, b.mult[key]);
    else m *= b.mult[key];
  }
  return m * Math.max(slowMin, slow);
}

// かかっている効果のうち、key を持つものの値（いちばん大きいもの）
export function buffValue(buffs, key, now) {
  let v;
  for (const b of buffs) if (b.until > now && b[key] !== undefined && b[key] !== false) {
    const x = b[key] === true ? 1 : b[key];
    if (v === undefined || (typeof x === 'number' && x > v)) v = x;
  }
  return v;
}

// 攻撃した人が相手の背中側（向きの差が120度以上）にいるか
export function isBehind(attacker, target) {
  if (target.facing === undefined) return false;
  const toAttacker = Math.atan2(attacker.pos.x - target.pos.x, attacker.pos.z - target.pos.z);
  let d = toAttacker - target.facing;
  d = Math.atan2(Math.sin(d), Math.cos(d));
  return Math.abs(d) >= (120 * Math.PI) / 180;
}

// 点から線分までの距離（星座の線・氷の柱などの当たり判定）
export function distToSegment(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, len2 = dx * dx + dz * dz;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / len2)) : 0;
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

// 線分が円（煙など）を通るか
export function segmentHitsCircle(ax, az, bx, bz, cx, cz, r) {
  return distToSegment(cx, cz, ax, az, bx, bz) <= r;
}

// ── 怪人の種族の特性（kaijin.tribeTrait と balance.tribe。天気は W.weather＝balance.weather の1つ）──
// 天気がその特性を強める・発動させるか
export function weatherEffect(weather) { return weather?.effect ?? null; }
// 東：夜・霧のとき、他の人に見える距離の倍率（ふだんは 1）
export function tribeSightMult(kaijin, weather, balance) {
  if (kaijin?.tribeTrait !== 'nightFogStealth' || weatherEffect(weather) !== 'nightFogStealth') return 1;
  return 1 - (balance.tribe?.nightFogStealth ?? 0.3);
}
// 西：取り込んだときに回復する割合（雷雨で 15%）
export function tribeAbsorbHeal(kaijin, weather, balance) {
  if (kaijin?.tribeTrait !== 'absorbHeal') return 0;
  return weatherEffect(weather) === 'absorbHealBoost' ? 0.15 : (balance.tribe?.absorbHeal ?? 0.1);
}
// 北：当てた相手を遅くする（雪で 15%）
export function tribeChill(kaijin, weather, balance) {
  if (kaijin?.tribeTrait !== 'chill') return null;
  const c = balance.tribe?.chill ?? { slow: 0.1, time: 2 };
  return { slow: weatherEffect(weather) === 'chillBoost' ? 0.15 : c.slow, time: c.time };
}
// 南：昼・晴れか、砂地のエリアで攻撃力アップ
export function tribeSunMult(kaijin, weather, area, balance) {
  if (kaijin?.tribeTrait !== 'sunPower') return 1;
  return weatherEffect(weather) === 'sunPower' || area?.sand ? 1 + (balance.tribe?.sunPower ?? 0.1) : 1;
}
