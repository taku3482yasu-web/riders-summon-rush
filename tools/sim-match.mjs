// 試合を最後まで回すテスト（見た目なし・node）
// 使い方：リポジトリのいちばん上で  npm install（はじめの1回。three が入る）→  node tools/sim-match.mjs
//  1. NPC だけ（自分のキャラも NPC の頭脳）の12人バトルを3ステージで最後まで：ボスが出る・誰かが究極か完全体になる・最後の1人が決まる
//  2. ソロ限定モード（ボスラッシュ・怪人サバイバル・チャレンジ20個）が最後まで回る
//  3. チャレンジの判定：お題ごとに、プレイヤーの行動を直接起こして、数え方と星が合っているか
//  4. セーブ：記録と解放（customize.unlockRules）
// 問題がなければ「全部OK」、あれば一覧を出して終了コード1で終わる
import { loadData, createSim, runMatch } from './sim/harness.mjs';
import { dealHit, executeMove } from '../src/game/combat.js';
import { normalizeSave, recordSolo, totalStars, isUnlocked } from '../src/core/save.js';
import { survivalWave } from '../src/core/solo.js';

// NPC の頭脳は Math.random を使うので、毎回同じ結果になるように決まった乱数にする
let seed = 20261210;
Math.random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

const data = loadData();
const fails = [];
const ok = (cond, msg) => { if (!cond) fails.push(msg); return !!cond; };
const log = (...a) => console.log(...a);
const r0 = data.riders[0], k0 = data.kaijin[0];
const base = (side = 'rider', extra = {}) => ({
  side, riderId: r0.id, kaijinId: k0.id, skills: [...r0.defaultSkills], finisher: r0.defaultFinisher, kaijinFinisher: k0.defaultFinisher, seed: 4242, ...extra
});

// ── 1. NPC だけで12人バトル ──
// どの試合でも：ボスが出る・最後の1人が決まる。ボスが倒されずに試合が終わることもあるので、
// 究極・完全体は「ステージごとに、ボスが倒される試合が出るまで最大 TRIES 回」回して確かめる
log('■ NPC12人のバトル（3ステージ）');
const TRIES = 8;
for (const st of data.stages) {
  const runs = [];
  let ultSeen = false;
  for (let k = 1; k <= TRIES && !ultSeen; k++) {
    let boss = false, ult = false, killed = false;
    const sim = createSim(data, { ...base(), mode: 'battle', players: 12, difficulty: 'normal', short: false, stageId: st.id, seed: k * 977 });
    sim.W.on('kill', ({ target }) => { if (target.isBoss) killed = true; });
    sim.step(1500, (W) => { if (W.enemies.some(e => e.isBoss)) boss = true; if (W.fighters.some(f => f.timed)) ult = true; });
    const res = sim.result();
    const win = res?.list.find(x => x.place === 1);
    runs.push(`${Math.round(sim.time)}秒${killed ? '・ボス撃破' : ''}${ult ? '・究極/完全体' : ''}・優勝 ${win?.name ?? 'なし'}`);
    ok(res, `${st.id}（${k}回目）：試合が ${Math.round(sim.time)} 秒で終わらない`);
    ok(boss, `${st.id}（${k}回目）：ボスが出ない`);
    ok(win && sim.W.fighters.filter(f => f.alive).length === 1, `${st.id}（${k}回目）：最後の1人が決まらない`);
    if (killed) ok(ult, `${st.id}（${k}回目）：ボスが倒されたのに誰も究極・完全体にならない`);
    ultSeen = ult;
  }
  log(`  ${st.name}：${runs.join(' ／ ')}`);
  ok(ultSeen, `${st.id}：${TRIES}回回しても誰も究極・完全体にならない`);
}

// ── 2. ソロ限定モードを最後まで ──
log('■ ソロ限定モード（自分は NPC の頭脳）');
for (const [side, cfg] of [
  ['rider', { mode: 'bossrush', stageId: 'city', soloDifficulty: 'normal' }],
  ['rider', { mode: 'bossrush', stageId: 'quarry', soloDifficulty: 'hard' }],
  ['kaijin', { mode: 'bossrush', stageId: 'forest', soloDifficulty: 'normal' }],
  ...data.stages.map(s => ['rider', { mode: 'survival', stageId: s.id }]),
  ['kaijin', { mode: 'survival', stageId: 'city' }]
]) {
  const r = runMatch(data, { ...base(side), ...cfg }, { maxTime: 1800 });
  const s = r.result?.solo;
  log(`  ${cfg.mode} ${cfg.stageId} ${side}${cfg.soloDifficulty ? ' ' + cfg.soloDifficulty : ''}：${s ? (s.cleared ? 'クリア' : s.failed) : '終わらない'}　${s?.mode === 'survival' ? `第${s.wave}波` : `ボス${s?.defeated}/${s?.total}`}　${Math.round(s?.time ?? 0)}秒`);
  ok(s && s.mode === cfg.mode, `${cfg.mode} ${cfg.stageId}：結果がない`);
  if (cfg.mode === 'survival') ok(s?.wave >= 1, `survival ${cfg.stageId}：波が始まらない`);
  if (cfg.mode === 'bossrush') ok(s?.total === data.balance.solo.bossRush.order.length, 'bossrush：ボスの数が order と違う');
}
// ボスラッシュ：最初から変身・ボスの間の休憩・難しさの倍率
{
  const sim = createSim(data, { ...base(), mode: 'bossrush', stageId: 'city', soloDifficulty: 'hard' }, { player: 'idle' });
  const W = sim.W, p = W.player, B = data.balance.solo.bossRush;
  ok(p.mode === 'rider' && p.form?.tier === 'base', 'ボスラッシュ：ライダーが変身した状態で始まらない');
  ok(p.capsules.filter(c => c.type === 'capsule').length === B.riderStart.length - 1, 'ボスラッシュ：別フォームのカプセルを持っていない');
  sim.step(B.firstDelay + 0.5);
  const boss = W.enemies.find(e => e.isBoss);
  ok(boss?.def.id === B.order[0], 'ボスラッシュ：1体目が order の1つ目ではない');
  if (boss) {
    p.invulnUntil = 1e9; // 判定を見るあいだは倒されないように
    const hpHard = boss.maxHp;
    boss.takeHit({ damage: 1e6, from: p });
    sim.step(0.2);
    ok(W.solo.state.phase === 'rest', 'ボスラッシュ：ボスを倒しても休憩にならない');
    const drops = W.items.list.filter(gi => Math.hypot(gi.pos.x - p.pos.x, gi.pos.z - p.pos.z) < 5);
    ok(drops.some(gi => gi.item.type === 'armament') && drops.filter(gi => gi.item.type === 'support').length === B.restSupports.length, 'ボスラッシュ：休憩で回復アイテム2つと強化カプセルが落ちない');
    const n = createSim(data, { ...base(), mode: 'bossrush', stageId: 'city', soloDifficulty: 'normal' }, { player: 'idle' });
    n.step(B.firstDelay + 0.5);
    const bn = n.W.enemies.find(e => e.isBoss);
    ok(bn && Math.abs(hpHard / bn.maxHp - B.difficulty.hard.hp) < 0.01, `ボスラッシュ：「むずかしい」のHPの倍率が違う（${hpHard} / ${bn?.maxHp}）`);
    // 残りを全部倒すとクリア・タイムが記録される
    for (let i = 1; i < B.order.length; i++) {
      sim.step(B.restTime + 0.5);
      const b = W.enemies.find(e => e.isBoss && e.alive);
      ok(b?.def.id === B.order[i], `ボスラッシュ：${i + 1}体目が ${B.order[i]} ではない（${b?.def.id}）`);
      b?.takeHit({ damage: 1e7, from: p });
      if (b?.heads?.length) { for (const h of b.heads) h.takeHit?.({ damage: 1e7, from: p }); b.takeHit({ damage: 1e7, from: p }); }
      sim.step(0.2);
    }
    sim.step(4);
    const res = sim.result()?.solo;
    ok(res?.cleared && res.time > 0 && res.difficulty === 'hard', `ボスラッシュ：全部倒してもクリアにならない（${JSON.stringify(res)}）`);
  }
}
// サバイバル：波の中身・エリアから出られない
{
  const S = data.balance.solo.survival;
  const w1 = survivalWave(S, 1), w3 = survivalWave(S, S.knightFrom), w10 = survivalWave(S, S.bossEvery);
  ok(w1.gaton === S.baseCount && w1.knight === 0 && !w1.boss, '波1の中身が違う');
  ok(w3.knight === 1, `第${S.knightFrom}波にゲートナイトが混ざらない`);
  ok(w10.boss && survivalWave(S, S.bossEvery - 1).boss === false, `${S.bossEvery}波ごとのボスになっていない`);
  const sim = createSim(data, { ...base(), mode: 'survival', stageId: 'city' }, { player: 'idle' });
  const W = sim.W, p = W.player, r = W.solo.state.bounds;
  ok(r?.id === S.areas.city, 'サバイバル：エリアが areas の指定と違う');
  ok(p.mode === 'human', 'サバイバル：ライダーが生身で始まらない');
  p.pos.set(r.x1 + 30, 0, r.z1 + 30);
  sim.step(0.1);
  ok(p.pos.x <= r.x1 && p.pos.z <= r.z1, 'サバイバル：エリアの外に出られる');
  sim.step(S.firstDelay + 5);
  ok(W.solo.state.wave === 1 && W.enemies.some(e => e.mobile), 'サバイバル：第1波の敵が出ない');
  p.invulnUntil = 1e9;
  for (let i = 0; i < 40 && W.solo.state.wave === 1 && W.solo.state.phase === 'wave'; i++) {
    for (const e of W.enemies) if (e.mobile && e.alive) e.takeHit({ damage: 1e5, from: p });
    sim.step(1);
  }
  ok(W.solo.state.phase === 'break', 'サバイバル：敵を全部倒しても波が終わらない');
  sim.step(S.breakTime + 1);
  ok(W.solo.state.wave === 2, 'サバイバル：休けいのあと第2波が始まらない');
  p.invulnUntil = 0;
  p.kill(null);
  sim.step(4);
  ok(sim.result()?.solo?.wave === 2 && !sim.result().solo.cleared, 'サバイバル：生身で倒されても終わらない・到達した波が違う');
}
// チャレンジ20個を最後まで
for (const ch of data.challenges) {
  const r = runMatch(data, { ...base(ch.setup.side), mode: 'challenge', challengeId: ch.id }, { maxTime: ch.timeLimit + 20 });
  ok(r.result?.solo?.challengeId === ch.id, `${ch.id}：最後まで回らない`);
}
log(`  チャレンジ${data.challenges.length}個：最後まで回った`);

// ── 3. チャレンジの判定 ──
log('■ チャレンジの判定');
const C = data.challengeById;
// お題を始めて、スタートの合図まで進める。自分のキャラは何もしない（テストで直接動かす）
function startCh(id) {
  const ch = C[id];
  const sim = createSim(data, { ...base(ch.setup.side), mode: 'challenge', challengeId: id }, { player: 'idle' });
  sim.W.player.invulnUntil = 1e9; // 判定を見るあいだは倒されないように
  sim.step((data.balance.solo.challenge.startDelay ?? 3) + 0.2);
  return { sim, W: sim.W, p: sim.W.player, j: sim.W.solo.state.judge.state };
}
// 敵をプレイヤーから (dx, dz) の所に出す。still：動かない
function mob(W, id, dx = 3, dz = 0, hp = 1, still = false) {
  const p = W.player;
  const e = W.spawner.spawnMob(data.enemyById[id], p.pos.x + dx, p.pos.z + dz);
  e.hp = hp;
  if (still) e.update = () => {};
  return e;
}
const finishCh = (sim, sec = 3) => { sim.step(sec); return sim.result()?.solo; };
// 建物にじゃまされないように、しばらく当たり判定の箱をなくす（技の当たり方を見るときだけ）
const openGround = (W, fn) => { const saved = W.stage.boxes.splice(0); try { fn(); } finally { W.stage.boxes.push(...saved); } };
const check = (id, fn) => { try { fn(); } catch (e) { fails.push(`${id}：テスト中にエラー ${e.stack}`); } };

check('ch_01', () => { // ゲートンを3体（生身から。拾うカプセルがある）
  const { sim, W, p, j } = startCh('ch_01');
  ok(p.mode === 'human' && W.items.list.some(gi => gi.item.type === 'capsule' && gi.item.riderId === p.rider.id), 'ch_01：生身＋拾うカプセルで始まらない');
  const st = W.stage.areaRects.find(a => a.id === 'station');
  ok(p.pos.x >= st.x0 && p.pos.x <= st.x1 && p.pos.z >= st.z0 && p.pos.z <= st.z1, 'ch_01：駅前（setup.area）から始まらない');
  for (let i = 0; i < 3; i++) dealHit(W, p, mob(W, 'gaton', 3 + i), { damage: 999 });
  dealHit(W, p, mob(W, 'gate_knight', -3), { damage: 999 }); // ゲートナイトは数えない
  ok(j.count === 3, `ch_01：ゲートンの数え方（${j.count}）`);
  const s = finishCh(sim);
  ok(s?.cleared && s.stars === 3, `ch_01：すぐ倒したのに星3つにならない（${s?.stars}）`);
});
check('ch_02', () => { // フォームチェンジ3回 ＋ 敵10体
  const { W, p, j } = startCh('ch_02');
  ok(p.rider.id === 'homura' && p.form?.tier === 'base' && p.capsules.length === 2, `ch_02：焔の基本フォーム＋カプセルで始まらない（${p.capsules.length}）`);
  for (let i = 0; i < 10; i++) dealHit(W, p, mob(W, 'gaton', 3, i * 0.3), { damage: 999 });
  ok(j.count === 10 && !j.done, 'ch_02：フォームチェンジの前にクリアになった');
  for (let i = 0; i < 3; i++) W.emit('formChange', { f: p, form: p.form });
  ok(j.cleared, 'ch_02：フォームチェンジ3回＋10体でクリアにならない');
});
check('ch_03', () => { // キックの必殺技だけでゲートナイト
  const { sim, W, p, j } = startCh('ch_03');
  const max = data.balance.finisherGauge.max;
  ok(p.gauge >= max, 'ch_03：ゲージ満タンで始まらない');
  const fin = (kick) => data.moveById[p.rider.finishers.find(id => !!data.moveById[id].kick === kick)];
  const kick = fin(true), other = fin(false);
  openGround(W, () => {
    p.facing = 0;
    mob(W, 'gate_knight', 0, 2, 1, true);
    executeMove(W, p, other, { finisher: true });
    sim.step(1.5);
    ok(j.count === 0, `ch_03：キックでない必殺技（${other.id}）で倒したのを数えた`);
    for (let i = 0; i < 3; i++) {
      const d = kick.shape === 'leap' ? kick.distance : 2;
      const k = mob(W, 'gate_knight', 0, d, 1, true);
      p.facing = 0; p.onGround = true;
      executeMove(W, p, kick, { finisher: true });
      sim.step(1.5);
      if (k.alive) fails.push(`ch_03：キックの必殺技（${kick.shape}）が置いたゲートナイトに当たらない`);
    }
  });
  ok(j.count === 3, `ch_03：キックの必殺技で倒したのに数えない（${j.count}）`);
  // gaugeFill：必殺技を使うとゲージがまた満タン（setup.gaugeFill − 1 回まで）
  const refills = W.solo.state.refills;
  p.gauge = 0; W.emit('finisher', { f: p, move: kick });
  ok(refills === C.ch_03.setup.gaugeFill - 1 && p.gauge === max, 'ch_03：必殺技のあとゲージが満タンに戻らない');
});
check('ch_04', () => { // 2分以内に上位体
  const { sim, W, p, j } = startCh('ch_04');
  ok(p.kind === 'kaijin' && p.step === 1, 'ch_04：怪人の1段階目で始まらない');
  sim.step(70);
  W.emit('evolve', { f: p, step: 2 });
  ok(!j.done, 'ch_04：2段階でクリアになった');
  W.emit('evolve', { f: p, step: 3 });
  const s = finishCh(sim);
  ok(s?.cleared && s.stars === 2, `ch_04：70秒で上位体なら星2つ（${s?.stars}）`);
});
check('ch_05', () => { // ボスを倒して完全体
  const { W, p, j } = startCh('ch_05');
  const boss = W.enemies.find(e => e.isBoss);
  ok(p.step === 3 && boss?.def.id === 'megalo_golem', 'ch_05：上位体＋メガロゴーレムで始まらない');
  boss.takeHit({ damage: 1e7, from: p });
  ok(p.heldSuper, 'ch_05：ボスを倒してもスーパーアイテムを持っていない');
  // G 長押しで取り込む（自分で fighter を動かす）
  for (let n = 0; n < 200 && !j.done; n++) p.update(0.05, { moveX: 0, moveZ: 0, faceYaw: p.facing, skill: [], capsuleSelect: -1, absorbHold: true });
  ok(p.step === 4 && j.cleared, 'ch_05：スーパーアイテムを取り込んで完全体になってもクリアにならない');
});
check('ch_06', () => { // 爆発ドラム缶だけで
  const { W, p, j } = startCh('ch_06');
  const drum = W.enemies.find(e => e.kind === 'drum');
  ok(drum, 'ch_06：ドラム缶がない');
  if (!drum) return;
  dealHit(W, p, mob(W, 'gaton', 3), { damage: 999 }); // ふつうに倒した：数えない
  const g = W.spawner.spawnMob(data.enemyById.gaton, drum.pos.x + 1, drum.pos.z);
  g.hp = 1;
  drum.takeHit({ damage: 1, from: p });
  ok(!g.alive && j.count === 1, `ch_06：ドラム缶で倒したのに数えない／ふつうに倒したのを数えた（${j.count}）`);
});
check('ch_07', () => { // 変身しないでゲート2つ
  const { W, p, j } = startCh('ch_07');
  ok(p.weapons.some(w => w?.id === 'hammer'), 'ch_07：大槌を持っていない');
  W.enemies.find(e => e.kind === 'gate').takeHit({ damage: 1e5, from: p });
  ok(j.count === 1, 'ch_07：ゲートを壊したのに数えない');
  W.emit('transform', { f: p, form: p.rider.forms[0] });
  ok(j.failed === '変身してしまった', 'ch_07：変身したのに失敗にならない');
});
check('ch_08', () => { // 一般人を8人
  const { W, p, j } = startCh('ch_08');
  for (let i = 0; i < 8; i++) { const c = W.citizens.list[0]; if (c) W.citizens.rescue(c, p); }
  ok(j.count === 8 && j.cleared, `ch_08：救助8人でクリアにならない（${j.count}）`);
});
check('ch_09', () => { // 30秒でダミーへ300ダメージ（星はダメージの量）
  const { sim, W, p, j } = startCh('ch_09');
  const dummies = W.enemies.filter(e => e.kind === 'dummy');
  ok(p.rider.id === 'raiden' && dummies.length === 3, 'ch_09：雷電＋ダミー3体で始まらない');
  dealHit(W, p, mob(W, 'gaton', -3, 0, 999), { damage: 200 }); // ダミーではない：数えない
  for (let i = 0; i < 9; i++) dealHit(W, p, dummies[i % 3], { damage: 50 });
  ok(Math.abs(j.damage - 450) < 1e-6 && !j.done, `ch_09：ダミーへのダメージの数え方（${j.damage}）`);
  const s = finishCh(sim, 40);
  ok(s?.cleared && s.stars === 2 && s.damage === 450, `ch_09：時間いっぱいで450ダメージなら星2つ（${JSON.stringify(s)}）`);
});
check('ch_10', () => { // タレットだけで
  const { sim, W, p, j } = startCh('ch_10');
  ok(p.loadout.skills.join() === C.ch_10.setup.skills.join(), 'ch_10：固有技が setup.skills になっていない');
  let g;
  openGround(W, () => {
    p.facing = 0;
    executeMove(W, p, data.moveById.tekki_turret);
    g = mob(W, 'gaton', 0, 8, 1, true);
    sim.step(3);
  });
  dealHit(W, p, mob(W, 'gaton', -3), { damage: 999 }); // ふつうに倒した：数えない
  ok(!g.alive && j.count === 1, `ch_10：タレットで倒したのに数えない／ふつうに倒したのを数えた（${j.count}・${g.alive ? '生きている' : '倒れた'}）`);
});
check('ch_11', () => { // 凍らせた回数
  const { W, p, j } = startCh('ch_11');
  const g = mob(W, 'gaton', 3, 0, 999);
  dealHit(W, p, g, { damage: 1, freeze: 1 });
  dealHit(W, p, g, { damage: 1, stun: 1 });
  ok(j.count === 1, `ch_11：凍らせた回数の数え方（${j.count}）`);
});
check('ch_12', () => { // 空中で
  const { W, p, j } = startCh('ch_12');
  dealHit(W, p, mob(W, 'gaton'), { damage: 999 });
  p.onGround = false; p.pos.y = 3;
  dealHit(W, p, mob(W, 'gaton'), { damage: 999 });
  ok(j.count === 1, `ch_12：空中で倒した数（${j.count}）`);
});
check('ch_13', () => { // 背後から（連打する技は1回）
  const { W, p, j } = startCh('ch_13');
  const g = mob(W, 'gaton', 0, 2, 9999, true);
  p.facing = 0; g.facing = 0; // 同じ向き＝背中を見せている
  dealHit(W, p, g, { damage: 1 });
  g.facing = Math.PI; // こちらを向いている
  dealHit(W, p, g, { damage: 1 });
  ok(j.count === 1, `ch_13：背後からの数え方（${j.count}）`);
  g.facing = 0;
  const cast = { targets: new Set() };
  for (let i = 0; i < 4; i++) dealHit(W, p, g, { damage: 1, cast });
  ok(j.count === 2, `ch_13：連打する技を何回も数えた（${j.count}）`);
});
check('ch_14', () => { // 範囲技で一度に3体以上（3回）
  const { sim, W, p, j } = startCh('ch_14');
  const area = data.moveById.soumei_fukyouwaon;
  openGround(W, () => {
    for (let n = 0; n < 3; n++) {
      for (let i = 0; i < 3; i++) mob(W, 'gaton', Math.sin(i * 2.1) * 2, Math.cos(i * 2.1) * 2, 9999, true);
      p.facing = 0;
      executeMove(W, p, area);
      sim.step((area.delay ?? 0) + 0.1);
    }
  });
  ok(j.count === 3 && j.cleared, `ch_14：3体以上に当てた回数（${j.count}）`);
});
check('ch_15', () => { // 生身にならずにゲートナイト2体
  const { W, p, j } = startCh('ch_15');
  dealHit(W, p, mob(W, 'gate_knight'), { damage: 9999 });
  ok(j.count === 1, 'ch_15：ゲートナイトを数えない');
  W.emit('detransform', { f: p });
  ok(j.failed === '変身が解けてしまった', 'ch_15：変身が解けても失敗にならない');
});
check('ch_16', () => { // 30m以上離れて
  const { W, p, j } = startCh('ch_16');
  dealHit(W, p, mob(W, 'gaton', 5), { damage: 999 });
  dealHit(W, p, mob(W, 'gaton', 35), { damage: 999 });
  ok(j.count === 1, `ch_16：遠くの敵の数え方（${j.count}）`);
});
check('ch_17', () => { // 止めている相手
  const { W, p, j } = startCh('ch_17');
  dealHit(W, p, mob(W, 'gaton'), { damage: 999 });
  const g = mob(W, 'gaton', 3, 0, 50);
  dealHit(W, p, g, { damage: 1, stun: 2.5 });
  dealHit(W, p, g, { damage: 999 });
  ok(j.count === 1, `ch_17：止めている相手の数え方（${j.count}）`);
});
check('ch_18', () => { // 採石場を一周（決まった順）
  const { sim, W, p, j } = startCh('ch_18');
  const go = (id) => { const a = W.stage.areaRects.find(r => r.id === id); p.pos.set((a.x0 + a.x1) / 2, 0, (a.z0 + a.z1) / 2); sim.step(0.1); };
  const cps = C.ch_18.goal.checkpoints;
  go(cps[2]); // 順番ちがい
  ok(j.route === 0, 'ch_18：順番ちがいを数えた');
  for (const id of cps) go(id);
  ok(j.cleared, `ch_18：順に回ってもクリアにならない（${j.route}）`);
});
check('ch_19', () => { // 封印装置で弱らせた怪人
  const { W, p, j } = startCh('ch_19');
  const bots = W.fighters.filter(f => !f.isPlayer);
  ok(bots.length === 3 && bots.every(b => b.kind === 'kaijin'), `ch_19：敵の怪人が3体いない（${bots.length}）`);
  const seal = W.stage.props.seals?.[0];
  ok(seal, 'ch_19：封印装置がない');
  if (!seal || bots.length < 2) return;
  dealHit(W, p, bots[0], { damage: 1e5 }); // 弱らせていない：数えない
  p.pos.set(seal.x, 0, seal.z);
  bots[1].pos.set(seal.x + 2, 0, seal.z);
  W.gimmicks.use(p);
  ok(bots[1].buffs.some(b => b.sealed), 'ch_19：封印装置で弱らない');
  dealHit(W, p, bots[1], { damage: 1e5 });
  ok(j.count === 1, `ch_19：封印した怪人の数え方（${j.count}）`);
});
check('ch_20', () => { // 吸収15回
  const { W, p, j } = startCh('ch_20');
  for (let i = 0; i < 15; i++) W.emit('absorb', { f: p, what: 'npc' });
  ok(j.cleared, 'ch_20：吸収15回でクリアにならない');
});
check('失敗', () => { // やられたら失敗・時間切れ
  const a = startCh('ch_01');
  a.p.invulnUntil = 0; a.p.kill(null);
  ok(finishCh(a.sim)?.failed === 'やられた', 'やられても失敗にならない');
  const b = startCh('ch_08');
  ok(finishCh(b.sim, C.ch_08.timeLimit + 4)?.failed === '時間切れ', '時間切れにならない');
});
log('  20個のお題の判定を確かめた');

// ── 4. セーブ（記録と解放） ──
log('■ セーブ');
{
  const save = normalizeSave({ records: { bossRushBest: 300 } }, data); // 前の形（数字1つ）
  ok(save.records.bossRushBest.normal === 300 && save.unlocks.includes('bossrush_clear'), '前の形のボスラッシュの記録を引きつがない');
  const s = normalizeSave(null, data);
  const titleLocked = data.customize.titles.find(t => t.unlock === 'challenge_10stars');
  ok(!isUnlocked(titleLocked, s), '解放していないのに使える');
  let got = recordSolo(s, data, { mode: 'challenge', challengeId: 'ch_01', cleared: true, stars: 3, time: 40 });
  ok(got.unlocks.some(u => u.key === 'challenge_3stars') && s.records.challengeStars.ch_01 === 3, '星3つで challenge_3stars が解放されない');
  got = recordSolo(s, data, { mode: 'challenge', challengeId: 'ch_01', cleared: true, stars: 1, time: 100 });
  ok(s.records.challengeStars.ch_01 === 3 && s.records.challengeBest.ch_01 === 40 && !got.best, '悪い記録で上書きした');
  for (const id of ['ch_02', 'ch_03', 'ch_04']) recordSolo(s, data, { mode: 'challenge', challengeId: id, cleared: true, stars: 3, time: 50 });
  ok(totalStars(s) === 12 && s.unlocks.includes('challenge_10stars') && s.titles.includes('challenger'), '星12個で challenge_10stars と称号が解放されない');
  ok(!s.unlocks.includes('challenge_kaijin_3'), '怪人のお題1つで challenge_kaijin_3 が解放された');
  for (const id of ['ch_05', 'ch_20']) recordSolo(s, data, { mode: 'challenge', challengeId: id, cleared: true, stars: 1, time: 50 });
  ok(s.unlocks.includes('challenge_kaijin_3'), '怪人のお題3つで challenge_kaijin_3 が解放されない');
  recordSolo(s, data, { mode: 'survival', wave: 12, stageId: 'city', cleared: false });
  ok(s.records.survivalBestWave === 12 && s.unlocks.includes('survival_wave10') && !s.unlocks.includes('survival_wave20'), 'サバイバルの記録・解放が違う');
  recordSolo(s, data, { mode: 'bossrush', difficulty: 'hard', cleared: true, time: 412.5 });
  ok(s.records.bossRushBest.hard === 412.5 && s.unlocks.includes('bossrush_hard') && s.unlocks.includes('bossrush_clear'), 'ボスラッシュ（むずかしい）の記録・解放が違う');
  recordSolo(s, data, { mode: 'bossrush', difficulty: 'normal', cleared: false, time: 10 });
  ok(!s.records.bossRushBest.normal, 'クリアしていないボスラッシュのタイムを記録した');
  const again = normalizeSave(JSON.parse(JSON.stringify(s)), data);
  ok(JSON.stringify(again.records) === JSON.stringify(s.records) && again.unlocks.length === s.unlocks.length, '保存して読み直すと記録が変わる');
  const bad = normalizeSave({ records: { challengeStars: { ch_01: 9, nope: 3 }, bossRushBest: { normal: -5 } } }, data);
  ok(!bad.records.challengeStars.ch_01 && !bad.records.challengeStars.nope && bad.records.bossRushBest.normal === null, '変な記録を直さない');
}

if (fails.filter(Boolean).length) {
  console.log(`\n問題 ${fails.filter(Boolean).length} 件：`);
  for (const f of fails.filter(Boolean)) console.log(' - ' + f);
  process.exit(1);
}
console.log('\n全部OK');
