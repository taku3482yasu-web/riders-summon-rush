// ソロ限定モード（ボスラッシュ・怪人サバイバル・チャレンジ）の試合の流れ
// 判定の計算は src/core/challenge.js・src/core/solo.js。ここは試合の世界（W）とのつなぎ
import { createChallengeJudge, progressText } from '../core/challenge.js';
import { survivalWave, survivalArea, bossRushMult, bossRushForms, SOLO_LABEL, timeText } from '../core/solo.js';
import { areaAt } from '../render/world.js';

// deps：{ enemies, bosses, safeSpawn, addBot(cfg) }
export function createSolo(W, config, deps) {
  const { data, balance } = W;
  const S = balance.solo ?? {};
  const mode = config.mode;
  const player = W.player;
  const isRider = player.kind === 'rider';
  const rect = (id) => W.stage.areaRects.find(a => a.id === id) ?? null;
  const names = Object.fromEntries([...data.enemies.map(e => [e.id, e.name]), ...W.stageData.areas.map(a => [a.id, a.name])]);

  const st = {
    clock: 0,        // モードの時間（始まってから）
    started: false, cleared: false, failed: null, done: false, endIn: -1,
    // ボスラッシュ
    queue: [], bossIdx: -1, boss: null, phase: 'wait', phaseUntil: 0, fightTime: 0,
    // サバイバル
    wave: 0, pending: [], waveMobs: [], spawnT: 0, bounds: null,
    // チャレンジ
    judge: null, ch: null, refills: 0, lastArea: null
  };

  // ── 共通 ──
  function placePlayer(r) {
    if (!r) return;
    const p = W.items.freeSpot(W.rng, r.x0 + 8, r.z0 + 8, r.x1 - 8, r.z1 - 8);
    player.pos.set(p.x, 0, p.z);
  }
  // プレイヤーの前 dist m（建物の中ならずらす）
  function aheadSpot(dist) {
    const x = player.pos.x + Math.sin(player.facing) * dist, z = player.pos.z + Math.cos(player.facing) * dist;
    const hw = W.stage.halfW - 12, hd = W.stage.halfD - 12;
    const cx = Math.max(-hw, Math.min(hw, x)), cz = Math.max(-hd, Math.min(hd, z));
    return W.items.freeSpot(W.rng, cx - 6, cz - 6, cx + 6, cz + 6);
  }
  function dropNear(item, x, z, i = 0, n = 1) {
    const a = (i / Math.max(1, n)) * Math.PI * 2;
    W.items.drop(item, x + Math.sin(a) * 2.5, z + Math.cos(a) * 2.5);
  }
  function end(cleared, why = null) {
    if (st.done) return;
    st.done = true;
    st.cleared = cleared;
    st.failed = cleared ? null : why;
    st.endIn = 2.5;
    W.announce(cleared ? 'クリア！' : `失敗… ${why ?? ''}`);
  }

  // ── できごと → 判定に使う形（fact）。数えるのはプレイヤーのしたことだけ ──
  function targetInfo(t) {
    if (!t) return null;
    if (t.isFighter) return { kind: 'fighter', id: t.id, mode: t.kind === 'kaijin' ? 'kaijin' : 'rider' };
    if (t.isBoss) return { kind: 'boss', id: t.def?.id };
    if (t.kind === 'gate') return { kind: 'gate', id: 'gate' };
    if (t.kind === 'dummy') return { kind: 'dummy', id: 'dummy' };
    if (t.kind === 'box') return { kind: 'box', id: 'box' };
    if (t.mobile) return { kind: 'mob', id: t.def?.id ?? t.kind };
    return { kind: 'other', id: t.kind };
  }
  function listen() {
    const J = (type, fact) => { if (st.started && st.judge) st.judge.event(type, fact); };
    W.on('kill', ({ by, target, hit }) => {
      if (by !== player) return;
      J('kill', {
        target: targetInfo(target), finisher: !!hit?.finisher, kick: !!hit?.kick, move: hit?.move ?? null, source: hit?.source ?? null,
        airborne: !player.onGround, distance: Math.hypot(target.pos.x - player.pos.x, target.pos.z - player.pos.z),
        stunned: (target.stunUntil ?? 0) > W.time, sealed: !!target.buffs?.some(b => b.sealed && b.until > W.time)
      });
    });
    W.on('damage', ({ from, to, amount }) => { if (from === player) J('damage', { amount, target: targetInfo(to) }); });
    W.on('status', ({ from, status }) => { if (from === player) J('status', { status }); });
    W.on('backstab', ({ from }) => { if (from === player) J('backstab'); });
    W.on('castHit', ({ from, cast, count }) => { if (from === player) J('castHit', { cast, count }); });
    for (const type of ['transform', 'formChange', 'detransform', 'perfect', 'rescue', 'absorb']) W.on(type, (e) => { if (e.f === player) J(type); });
    W.on('evolve', ({ f, step }) => { if (f === player) J('evolve', { step }); });
    // 必殺技ゲージを何回ぶんか持って始まるお題（gaugeFill）：使ったらまた満タン
    W.on('finisher', ({ f }) => {
      if (f === player && st.refills > 0) { st.refills--; player.gauge = balance.finisherGauge.max; W.tell(player, `必殺技ゲージ補充（あと${st.refills}回）`); }
    });
  }

  // ── ボスラッシュ ──
  function setupBossRush() {
    const cfg = S.bossRush ?? {};
    const m = bossRushMult(cfg, config.soloDifficulty);
    W.bossHpMult = m.hp; W.bossDamageMult = m.damage;
    if (isRider) {
      const forms = bossRushForms(cfg, player.rider);
      player.forceForm(forms[0]);
      for (const f of forms.slice(1)) player.give(W.items.makeCapsule(player.rider, f));
    } else player.setStep(cfg.kaijinStartStep ?? 2);
    st.queue = (cfg.order ?? []).map(id => data.enemyById[id]).filter(Boolean);
    st.phase = 'wait'; st.phaseUntil = cfg.firstDelay ?? 5;
    st.started = true;
    W.announce(`ボスラッシュ（${config.soloDifficulty === 'hard' ? 'むずかしい' : 'ふつう'}）：ボス${st.queue.length}体を連続で倒せ！`);
  }
  function nextBoss() {
    st.bossIdx++;
    const def = st.queue[st.bossIdx];
    const p = aheadSpot(S.bossRush?.spawnDistance ?? 28);
    st.boss = deps.bosses.spawn(def, p.x, p.z);
    st.phase = 'fight';
  }
  function rest() {
    const cfg = S.bossRush ?? {};
    st.phase = 'rest'; st.phaseUntil = st.clock + (cfg.restTime ?? 20);
    const items = (cfg.restSupports ?? []).map(id => data.items.supports.find(s => s.id === id)).filter(Boolean).map(s => W.items.makeSupport(s));
    if (isRider) items.push(W.items.makeArmament(player.rider)); // 強化カプセル（装着武器）
    else player.evolve += cfg.restKaijinEvolve ?? 0;
    items.forEach((it, i) => dropNear(it, player.pos.x, player.pos.z, i, items.length));
    W.announce(`休憩（${Math.round(cfg.restTime ?? 20)}秒）：回復アイテム${isRider ? 'と強化カプセル' : ''}を拾え！ 次は ${st.queue[st.bossIdx + 1].name}`);
  }
  function updateBossRush(dt) {
    if (st.phase === 'wait' || st.phase === 'rest') {
      if (st.clock >= st.phaseUntil) nextBoss();
      return;
    }
    st.fightTime += dt;
    if (st.boss && !st.boss.alive) {
      if (st.bossIdx >= st.queue.length - 1) end(true);
      else rest();
    }
  }

  // ── 怪人サバイバル ──
  function setupSurvival() {
    const cfg = S.survival ?? {};
    const area = survivalArea(cfg, W.stageData);
    const r = rect(area.id);
    st.bounds = r;
    placePlayer(r);
    W.citizens.spawn(W.rng, cfg.citizens ?? 3, r);
    const drops = [];
    if (isRider) drops.push(W.items.makeCapsule(player.rider, player.rider.forms[0]));
    for (let i = 0; i < (cfg.startDrops ?? 4); i++) drops.push(W.items.randomItem(W.rng));
    drops.forEach((it, i) => dropNear(it, player.pos.x, player.pos.z, i, drops.length));
    st.phase = 'break'; st.phaseUntil = cfg.firstDelay ?? 5;
    st.started = true;
    W.announce(`怪人サバイバル：${area.name}から出られない。${isRider ? '生身で倒されたら' : '倒されたら'}終わり！`);
  }
  function startWave() {
    const cfg = S.survival ?? {};
    st.wave++;
    const w = survivalWave(cfg, st.wave);
    st.pending = [...Array(w.gaton).fill('gaton'), ...Array(w.knight).fill('gate_knight')];
    for (let i = st.pending.length - 1; i > 0; i--) { const j = Math.floor(W.rng.next() * (i + 1)); [st.pending[i], st.pending[j]] = [st.pending[j], st.pending[i]]; }
    st.waveMobs = [];
    st.boss = null;
    if (w.boss && data.enemyById[W.stageData.boss]) {
      const p = edgeSpot();
      st.boss = deps.bosses.spawn(data.enemyById[W.stageData.boss], p.x, p.z);
    }
    st.phase = 'wave';
    W.announce(`第${st.wave}波！ 敵${w.gaton + w.knight}体${w.boss ? '＋ボス' : ''}`);
  }
  // エリアのふちのどこか（敵が出てくる所）
  function edgeSpot() {
    const r = st.bounds, m = 4;
    const side = Math.floor(W.rng.next() * 4), k = W.rng.next();
    const x = side < 2 ? r.x0 + m + k * (r.x1 - r.x0 - 2 * m) : (side === 2 ? r.x0 + m : r.x1 - m);
    const z = side < 2 ? (side === 0 ? r.z0 + m : r.z1 - m) : r.z0 + m + k * (r.z1 - r.z0 - 2 * m);
    return W.items.freeSpot(W.rng, x - 3, z - 3, x + 3, z + 3);
  }
  function updateSurvival(dt) {
    const cfg = S.survival ?? {};
    // エリアの外には出られない
    const r = st.bounds, m = 1;
    player.pos.x = Math.max(r.x0 + m, Math.min(r.x1 - m, player.pos.x));
    player.pos.z = Math.max(r.z0 + m, Math.min(r.z1 - m, player.pos.z));
    if (st.phase === 'break') {
      if (st.clock >= st.phaseUntil) startWave();
      return;
    }
    // 敵を少しずつ出す（同時に maxAlive 体まで。全体の上限 enemyCap も守る）
    st.spawnT -= dt;
    const alive = st.waveMobs.filter(e => e.alive).length;
    const cap = Math.min(cfg.maxAlive ?? 24, balance.enemyCap ?? 30);
    if (st.pending.length && st.spawnT <= 0 && alive < cap && W.enemies.length < (balance.enemyCap ?? 30) + 10) {
      st.spawnT = cfg.spawnInterval ?? 0.6;
      const def = data.enemyById[st.pending.shift()];
      const p = edgeSpot();
      // エリアのどこにいても見つけて追ってくる（ゲートナイトも持ち場を持たない）
      st.waveMobs.push(deps.enemies.spawnMob({ ...def, sight: 999, leash: 0 }, p.x, p.z));
    }
    if (!st.pending.length && !st.waveMobs.some(e => e.alive) && !(st.boss?.alive)) {
      st.phase = 'break'; st.phaseUntil = st.clock + (cfg.breakTime ?? 10);
      for (let i = 0; i < (cfg.drops ?? 3); i++) {
        const p = W.items.freeSpot(W.rng, r.x0 + 6, r.z0 + 6, r.x1 - 6, r.z1 - 6);
        W.items.drop(W.items.randomItem(W.rng, { better: st.wave % 5 === 0 }), p.x, p.z);
      }
      const missing = (cfg.citizens ?? 3) - W.citizens.list.length;
      if (missing > 0) W.citizens.spawn(W.rng, missing, r);
      W.announce(`第${st.wave}波 クリア！ ${Math.round(cfg.breakTime ?? 10)}秒後に次の波`);
    }
  }

  // ── チャレンジ ──
  function setupChallenge() {
    const ch = data.challengeById[config.challengeId];
    st.ch = ch;
    st.judge = createChallengeJudge(ch);
    const s = ch.setup ?? {};
    const C = S.challenge ?? {};
    W.gatonSpawning = true;
    W.items.spawnInitial(W.rng);
    W.citizens.spawn(W.rng, balance.citizens);
    deps.enemies.spawnGates();
    deps.enemies.spawnBoxes(W.rng, data.items.spawn.itemBoxes);
    if (s.area) placePlayer(rect(s.area));
    // 始め方
    if (isRider) {
      if (s.start === 'base') player.forceForm(player.rider.forms[0]);
      else if (s.start === 'human') dropNear(W.items.makeCapsule(player.rider, player.rider.forms[0]), player.pos.x + 3, player.pos.z); // 拾って変身
      for (const id of s.capsules ?? []) {
        const form = player.rider.forms.find(f => f.id === id);
        if (form && form !== player.form) player.give(W.items.makeCapsule(player.rider, form));
      }
      if (Array.isArray(s.skills) && s.skills.length === 3 && s.skills.every(id => player.rider.skills.includes(id))) player.loadout = { ...player.loadout, skills: [...s.skills] };
    } else {
      const m = /^step(\d)$/.exec(s.start ?? '');
      if (m) player.setStep(Number(m[1]));
    }
    for (const id of s.weapons ?? []) {
      const def = data.items.weapons.find(w => w.id === id);
      if (def) player.give(W.items.makeWeapon(def, def.grades?.at(-1) ?? 'rare'));
    }
    if (s.gaugeFill) { player.gauge = balance.finisherGauge.max; st.refills = s.gaugeFill - 1; }
    // ダミー
    const modes = C.dummyModes ?? ['still'];
    for (let i = 0; i < (s.dummies ?? 0); i++) {
      const a = player.facing + (i - (s.dummies - 1) / 2) * 0.45;
      const d = deps.enemies.spawnDummy(player.pos.x + Math.sin(a) * 9, player.pos.z + Math.cos(a) * 9, modes[i % modes.length], player.facing + Math.PI);
      d.hp = d.maxHp = C.dummyHp ?? 99999; // お題のダミーは倒れない（ダメージの量をきそう）
    }
    // ボス
    if (s.boss && data.enemyById[s.boss]) {
      const p = aheadSpot(C.bossDistance ?? 40);
      deps.bosses.spawn(data.enemyById[s.boss], p.x, p.z);
    }
    // 敵の怪人（NPC）
    for (let i = 0; i < (s.enemyKaijin ?? 0); i++) {
      const r = rect(s.area) ?? W.rng.pick(W.stage.areaRects);
      const p = W.items.freeSpot(W.rng, r.x0 + 6, r.z0 + 6, r.x1 - 6, r.z1 - 6);
      deps.addBot({ kind: 'kaijin', kaijinId: W.rng.pick(data.kaijin).id, spawn: p, difficulty: C.enemyKaijinDifficulty ?? 'normal' });
    }
    st.phase = 'ready'; st.phaseUntil = C.startDelay ?? 3;
    W.announce(`チャレンジ「${ch.name}」：${ch.desc}`);
  }
  function updateChallenge() {
    if (!st.started) {
      if (st.clock >= st.phaseUntil) { st.started = true; st.clock = 0; W.announce('スタート！'); }
      return;
    }
    // エリアが変わった（コースを回るお題）
    const a = areaAt(W.stage.areaRects, player.pos.x, player.pos.z);
    if (a && a.id !== st.lastArea) { st.lastArea = a.id; st.judge.event('area', { id: a.id }); }
    st.judge.tick(st.clock);
    const j = st.judge.state;
    if (j.done) end(j.cleared, j.failed);
  }

  // ── 外から呼ぶもの ──
  function setup() {
    listen();
    if (mode === 'bossrush') setupBossRush();
    else if (mode === 'survival') setupSurvival();
    else setupChallenge();
  }

  // true を返したら試合を終える
  function update(dt) {
    if (st.endIn > 0) { st.endIn -= dt; return st.endIn <= 0; }
    if (st.done) return false;
    st.clock += dt;
    if (mode === 'bossrush') updateBossRush(dt);
    else if (mode === 'survival') updateSurvival(dt);
    else updateChallenge();
    return false;
  }

  function playerDown() {
    if (mode === 'challenge') st.judge?.fail('やられた');
    if (mode === 'survival') end(false, `第${st.wave}波でやられた`);
    else end(false, 'やられた');
  }

  // HUD の2行（左上）
  function hud() {
    if (mode === 'bossrush') {
      const name = st.queue[Math.max(0, st.bossIdx)]?.name ?? '';
      const line1 = st.phase === 'rest' ? `休憩 あと${Math.ceil(st.phaseUntil - st.clock)}秒　次：${st.queue[st.bossIdx + 1]?.name ?? ''}`
        : st.phase === 'wait' ? `まもなく ${st.queue[0]?.name ?? ''}` : `ボス ${st.bossIdx + 1} / ${st.queue.length}　${name}`;
      return [line1, `タイム ${timeText(st.fightTime)}`];
    }
    if (mode === 'survival') {
      const left = st.pending.length + st.waveMobs.filter(e => e.alive).length + (st.boss?.alive ? 1 : 0);
      return [st.phase === 'break' ? `次の波まで ${Math.ceil(st.phaseUntil - st.clock)}秒` : `第${st.wave}波　残りの敵 ${left}`, `${st.bounds?.name ?? ''}から出られない`];
    }
    const ch = st.ch;
    if (!st.started) return [`「${ch.name}」まもなくスタート`, ch.desc];
    const left = ch.timeLimit ? Math.max(0, ch.timeLimit - st.clock) : null;
    return [progressText(ch, st.judge.state, names), left !== null ? `残り ${timeText(left)}` : ''];
  }

  function result() {
    const base = { mode, label: SOLO_LABEL[mode], cleared: st.cleared, failed: st.cleared ? null : (st.failed ?? '途中でやめた'), stageId: W.stageData.id };
    if (mode === 'bossrush') return { ...base, difficulty: config.soloDifficulty === 'hard' ? 'hard' : 'normal', time: st.fightTime, defeated: st.bossIdx + (st.boss && !st.boss.alive ? 1 : 0), total: st.queue.length };
    if (mode === 'survival') return { ...base, wave: st.wave, time: st.clock };
    const j = st.judge.state;
    return { ...base, challengeId: st.ch.id, name: st.ch.name, stars: st.judge.stars(), time: j.clearTime ?? st.clock, damage: Math.floor(j.damage), progress: progressText(st.ch, j, names) };
  }

  return { setup, update, playerDown, hud, result, state: st, get done() { return st.done; } };
}
