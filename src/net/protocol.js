// 通信で送る中身の形（画面に関係しない。Unity版でも同じ考え方で作り直せる）
// 送り方：クライアント → ホスト は操作（in）、ホスト → クライアント は状態（tick）とできごと（events）

export const MODE_CODE = { human: 0, rider: 1, kaijin: 2, dead: 3 };
export const MODE_NAME = ['human', 'rider', 'kaijin', 'dead'];
export const ENEMY_CODE = { gaton: 0, gate_knight: 1, gate: 2, box: 3, dummy: 4, boss: 5, boss_head: 6, drum: 7, pushable: 8 };
export const ENEMY_NAME = ['gaton', 'gate_knight', 'gate', 'box', 'dummy', 'boss', 'boss_head', 'drum', 'pushable'];
// ボスの状態のフラグ（ビット）。頭が生きているかは 16 から1本ずつ
export const BOSS_FLAG = { rage: 1, hidden: 2, vulnerable: 4, stunned: 8, head0: 16 };
export const DEPLOY_NAME = ['turret', 'mine', 'minion', 'wall', 'clone', 'smoke', 'zone', 'web', 'star', 'timebomb', 'tornado', 'procession'];
export const DEPLOY_CODE = Object.fromEntries(DEPLOY_NAME.map((n, i) => [n, i]));
// キャラクターの状態のフラグ（ビット）
export const FLAG = { stealth: 1, frozen: 2, flying: 4, smoke: 8 };

const r2 = (v) => Math.round(v * 100) / 100;
const r1 = (v) => Math.round(v * 10) / 10;

// ── 操作（ctrl） ──
// 押しっぱなしの入力は最新の値、1回押しの入力は「送るまでの間に1回でも押されたか」で送る
const HOLDS = ['lockFace', 'dash', 'attackHeld', 'absorbHold', 'jumpHeld'];
const EDGES = ['jump', 'attack', 's0', 's1', 's2', 'special', 'finisher', 'transform', 'formChange', 'pickup', 'useSupport', 'cycleSupport', 'weaponNext'];

export function emptyPacket() { return { mx: 0, mz: 0, y: 0, h: 0, e: 0, cs: -1 }; }

// クライアント側：今フレームの ctrl を、送る前の入れ物にまとめる
export function accumulate(pk, ctrl) {
  pk.mx = r2(ctrl.moveX); pk.mz = r2(ctrl.moveZ); pk.y = r2(ctrl.faceYaw);
  if (typeof ctrl.aimPitch === 'number') pk.p = r2(ctrl.aimPitch);
  const flat = { ...ctrl, attackHeld: ctrl.attackHeld ?? ctrl.attack, s0: ctrl.skill?.[0], s1: ctrl.skill?.[1], s2: ctrl.skill?.[2] };
  let h = 0;
  HOLDS.forEach((k, i) => { if (flat[k]) h |= 1 << i; });
  pk.h = h;
  EDGES.forEach((k, i) => { if (flat[k]) pk.e |= 1 << i; });
  if (ctrl.capsuleSelect >= 0) pk.cs = ctrl.capsuleSelect;
  return pk;
}

// ホスト側：届いた入れ物を、前に届いてまだ使っていない分と合わせる
export function mergePacket(into, pk) {
  into.mx = pk.mx; into.mz = pk.mz; into.y = pk.y; into.h = pk.h;
  if (typeof pk.p === 'number') into.p = pk.p;
  into.e |= pk.e;
  if (pk.cs >= 0) into.cs = pk.cs;
  return into;
}

// ホスト側：1フレーム分の ctrl に戻す（1回押しは使ったら消す）
export function consume(pk) {
  const bit = (n, k) => !!(n & (1 << k));
  const held = (k) => bit(pk.h, HOLDS.indexOf(k));
  const edge = (k) => bit(pk.e, EDGES.indexOf(k));
  const c = {
    moveX: pk.mx, moveZ: pk.mz, faceYaw: pk.y, aimPitch: pk.p, lockFace: held('lockFace'), dash: held('dash'), jumpHeld: held('jumpHeld'),
    attack: held('attackHeld') || edge('attack'), absorbHold: held('absorbHold'),
    jump: edge('jump'), skill: [edge('s0'), edge('s1'), edge('s2')], special: edge('special'), finisher: edge('finisher'),
    transform: edge('transform'), formChange: edge('formChange'), pickup: edge('pickup'), useSupport: edge('useSupport'),
    cycleSupport: edge('cycleSupport'), weaponNext: edge('weaponNext'), capsuleSelect: pk.cs
  };
  pk.e = 0; pk.cs = -1;
  return c;
}

// ── みんなに送る状態 ──
export function packShared(W) {
  const z = W.zone?.state;
  return {
    t: r1(W.elapsed),
    f: W.fighters.map(f => {
      const ratio = f.mode === 'rider' ? f.armor / Math.max(1, f.armorMax) : f.hp / Math.max(1, f.maxHp);
      const formIdx = f.form ? f.rider.forms.indexOf(f.form) : -1;
      let flags = 0;
      if (f.hasBuff?.('stealth')) flags |= FLAG.stealth;
      if (f.isFrozen?.()) flags |= FLAG.frozen;
      if (f.isFlying?.()) flags |= FLAG.flying;
      if (f.alive && f.hiddenFrom && W.combat.deployables.some(d => d.kind === 'smoke' && Math.hypot(d.pos.x - f.pos.x, d.pos.z - f.pos.z) < d.size)) flags |= FLAG.smoke;
      return [r2(f.pos.x), r2(f.pos.y), r2(f.pos.z), r2(f.facing), MODE_CODE[f.mode] ?? 0, formIdx, f.step, r2(ratio), r1(f.speedNow), f.onGround ? 1 : 0, f.stats.kills, flags];
    }),
    e: W.enemies.filter(e => e.alive).map(e => {
      const a = [e.id, ENEMY_CODE[e.kind] ?? 0, r2(e.pos.x), r2(e.pos.y), r2(e.pos.z), r2(e.facing ?? 0), r2(e.hp / e.maxHp)];
      if (e.kind === 'boss') a.push(W.data.enemies.indexOf(e.def), bossFlags(e, W.time));
      if (e.kind === 'boss_head') a.push(e.headIdx, e.boss.id);
      if (e.kind === 'pushable') a.push(e.variant);
      return a;
    }),
    c: W.citizens.list.map(c => [c.id, r2(c.pos.x), r2(c.pos.z), r2(c.facing), c.danger ? 1 : 0]),
    p: W.combat.projectiles.map(p => [p.id, r2(p.x), r2(p.y), r2(p.z), r1(p.vx), r1(p.vy), r1(p.vz), p.gravity && !p.rest && !p.stuck ? 1 : 0, p.color, p.size]),
    d: W.combat.deployables.map(d => [d.id, DEPLOY_CODE[d.kind] ?? 0, r2(d.pos.x), r2(d.pos.y), r2(d.pos.z), r2(d.facing), d.color, r1(d.size ?? 1)]),
    z: z ? [r2(z.center.x), r2(z.center.z), r1(z.radius), z.next ? z.next.radius : -1, z.next ? z.next.at : -1] : null,
    a: W.fighters.filter(f => f.alive).length
  };
}

export function bossFlags(e, now) {
  let fl = 0;
  if (e.rage) fl |= BOSS_FLAG.rage;
  if (e.hidden) fl |= BOSS_FLAG.hidden;
  if (e.vulnerable) fl |= BOSS_FLAG.vulnerable;
  if (now < e.stunUntil) fl |= BOSS_FLAG.stunned;
  (e.heads ?? []).forEach((h, i) => { if (h.alive) fl |= BOSS_FLAG.head0 << i; });
  return fl;
}

// ── その人だけに送る状態（自分のHP・技の待ち時間・持ち物） ──
export function packPrivate(f, W) {
  const a = f.action;
  return {
    hp: r1(f.hp), mh: f.maxHp, ar: r1(f.armor), am: f.armorMax, sh: r1(f.shield), g: r1(f.gauge), ev: r1(f.evolve),
    ac: a ? [a.type, r2(a.t), a.dur] : 0,
    cd: [f.cd.s0, f.cd.s1, f.cd.s2, f.cd.special, f.cd.transform, f.cd.formChange].map(r1),
    as: f.absorbSkill, rv: f.hasBuff('reveal') ? 1 : 0,
    bl: r1(Math.max(0, f.blindUntil - W.time)), // 目くらましの残り秒数
    tl: r1(f.timedLeft?.() ?? 0), hs: f.heldSuper ? 1 : 0,
    ch: r2(f.chargeRatio?.() ?? 0), rd: f.radarRange?.() ?? 0, // ロングボウのため・レーダーの範囲 // 究極・完全体の残り秒数、怪人がスーパーアイテムを持っているか
    st: [f.stats.kills, f.stats.rescued, f.stats.absorbed]
  };
}

// 持ち物は変わったときだけ送る
export function packInventory(f) {
  const slim = (it) => it && { ...it };
  return { w: f.weapons.map(slim), wi: f.wIdx, c: f.capsules.map(slim), ci: f.cIdx, s: f.supports.map(slim), si: f.sIdx };
}
