// ボスの決まりごと（画面に関係しない計算。Three.js を使わない）
import { isBehind } from './rules.js';

// 出る時間（秒）。1回目は必ず、2回目からは secondChance の確率
export function bossTimes(bossCfg, rng) {
  const times = bossCfg?.times ?? [];
  return times.filter((t, i) => i === 0 || rng.next() < (bossCfg.secondChance ?? 1));
}

// HP：hp + hpPerPlayer ×（参加人数 − basePlayers）。頭のあるボスは頭も同じ。
// 少ない人数でも合計が minHp より下がらないように、全部を同じ倍率で上げる
export function bossHp(def, players, bossCfg) {
  const n = players - (bossCfg?.basePlayers ?? 12);
  const body = def.hp + (def.hpPerPlayer ?? 0) * n;
  const heads = (def.heads ?? []).map(h => h.hp + (h.hpPerPlayer ?? 0) * n);
  const total = body + heads.reduce((s, h) => s + h, 0);
  const k = Math.max(1, (bossCfg?.minHp ?? 1000) / Math.max(1, total));
  return { body: Math.round(body * k), heads: heads.map(h => Math.round(h * k)) };
}

// 怒り状態か（HPが rageAt を切った）
export function isRage(def, hp, maxHp, bossCfg) {
  return hp / Math.max(1, maxHp) < (def.rageAt ?? bossCfg?.rageAt ?? 0.5);
}

// 今使える技（rageOnly は怒り状態だけ）
export function bossAttacks(def, rage, enemyById) {
  return (def.attacks ?? []).map(a => resolveAttack(a, enemyById)).filter(a => a && (rage || !a.rageOnly));
}
// 合体ボスの「from」：ほかのボスの技をそのまま使う（上書きがあれば上書き）
export function resolveAttack(a, enemyById) {
  if (!a.from || a.shape) return a;
  const src = enemyById?.[a.from]?.attacks?.find(x => x.id === a.id);
  return src ? { ...src, ...a, rageOnly: false } : null;
}

// 技が届く距離（この距離に入ったら使う）
export function attackReach(a) {
  switch (a.shape) {
    case 'area': return (a.ahead ?? 0) + (a.radius ?? 3);
    case 'arc': return a.range ?? 5;
    case 'projectile': return a.range ?? 30;
    case 'dash': return (a.distance ?? 8) + 2;
    case 'burrow': return 40;
    case 'multiArea': return (a.spreadRadius ?? 10) + (a.radius ?? 3);
    default: return 6;
  }
}

// 弱点の倍率
//  backCore：背中側から当てた攻撃と、高い所（コアの高さの半分より上）から当てた攻撃
//  emerged：地面から飛び出した直後（window 秒）
export function weakMult(def, boss, attacker, now) {
  const w = def.weakPoint;
  if (!w || !attacker?.pos) return 1;
  if (w.part === 'backCore') {
    const high = attacker.pos.y >= (w.height ?? 9) / 2;
    return isBehind(attacker, boss) || high ? (w.mult ?? 2) : 1;
  }
  if (w.part === 'emerged') return now < (boss.emergedUntil ?? 0) ? (w.mult ?? 1.5) : 1;
  return 1;
}

// メガロゴーレムが壊せる建物か（低い建物だけ。一時的な壁や外周は壊さない）
export function breakable(box, bossCfg) {
  return !!box && !box.temp && !box.broken && box.breakIdx !== undefined && box.top <= (bossCfg?.breakHeight ?? 8);
}
// 円と箱が重なるか
export function circleHitsBox(x, z, r, b) {
  const cx = Math.max(b.minX, Math.min(x, b.maxX)), cz = Math.max(b.minZ, Math.min(z, b.maxZ));
  return Math.hypot(x - cx, z - cz) < r;
}
