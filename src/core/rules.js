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
  const base = (form.tier === 'ultimate' ? balance.ultimate?.hp : null) ?? balance.riderHp[form.tier] ?? balance.riderHp.base;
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
// 究極・完全体の間はたまる速さが gaugeRate 倍（f.gaugeRate）
export function addGauge(f, balance, amount) {
  f.gauge = Math.min(balance.finisherGauge.max, f.gauge + amount * (f.gaugeRate?.() ?? 1));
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

// ── スーパーアイテム・究極形態・完全体（指示書 4-5）──
export const isSuper = (item) => item?.type === 'super';

// スーパーアイテムを今使えるか。ライダーは生身か変身中（究極の間は使えない）、怪人は上位体（3段階目）だけ
export function canUseSuper(f) {
  if (f.kind === 'rider') return f.mode === 'human' || (f.mode === 'rider' && f.form?.tier !== 'ultimate');
  return f.mode === 'kaijin' && f.step === 3;
}

// カプセル・装着武器・スーパーアイテムから、なるフォーム
export function formFromSource(rider, source) {
  if (isSuper(source)) return rider.forms.find(x => x.tier === 'ultimate');
  if (source?.type === 'armament') return rider.forms.find(x => x.tier === 'enhanced');
  return rider.forms.find(x => x.id === source?.formId);
}

// 究極・完全体の時間（秒）と、終わったときに戻る先
export function ultimateDuration(balance, form) { return form.duration ?? balance.ultimate?.duration ?? 90; }
export function ultimateRevertForm(balance, rider, form) {
  const tier = form.revertTo ?? balance.ultimate?.revertTo ?? 'enhanced';
  return rider.forms.find(x => x.tier === tier);
}
export function perfectDuration(balance, kaijin) { return kaijin.perfectDuration ?? balance.perfect?.duration ?? 90; }
export function perfectRevertStep(balance) { return balance.perfect?.revertTo ?? 3; }

// 究極のとくせい（trait）で技を変える：射程1.5倍（maxRange）、隠れる時間2倍（stealthLong）
export function traitMove(move, trait, traits) {
  if (trait === 'maxRange' && move.range) return { ...move, range: move.range * (traits?.maxRange?.rangeMult ?? 1.5) };
  if (trait === 'stealthLong' && move.stealth) {
    const k = traits?.stealthLong?.stealthMult ?? 2;
    return { ...move, stealth: typeof move.stealth === 'number' ? move.stealth * k : move.stealth, duration: move.duration && move.duration * k };
  }
  return move;
}
// 技のクールタイムの倍率（cooldownHalf）
export function traitCooldownMult(trait, traits) {
  return trait === 'cooldownHalf' ? (traits?.cooldownHalf?.cooldownMult ?? 0.5) : 1;
}
// 完全体の吸収技は perfectMult 倍（威力・回復量・効果の時間）
export function perfectMove(move, step) {
  const k = step >= 4 ? move.perfectMult : 0;
  if (!k) return { move, bonus: 1 };
  return { move: { ...move, heal: move.heal && move.heal * k, duration: move.duration && move.duration * k, life: move.life && move.life * k }, bonus: k };
}

// 山なりの投げる武器の飛ぶ距離（カメラの上下の向き pitch から。下を向くほど近く）
export function throwDistance(pitch, range, cfg = {}) {
  const near = cfg.pitchNear ?? 1, far = cfg.pitchFar ?? -0.2, min = cfg.minDistance ?? 2;
  const t = Math.max(0, Math.min(1, (near - pitch) / (near - far)));
  return min + (range - min) * t;
}
