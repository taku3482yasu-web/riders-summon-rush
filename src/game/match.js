// 1試合ぶんの世界（W）を作って動かす。バトル（最後の1人まで）・トレーニング・ソロ限定モード（ボスラッシュ・怪人サバイバル・チャレンジ）
import * as THREE from 'three';
import { buildStage, areaAt } from '../render/world.js';
import { createEffects } from '../render/effects.js';
import { makeRng } from '../core/rng.js';
import { createCombat, updateCombat } from './combat.js';
import { createItems } from './items.js';
import { createCitizens } from './citizens.js';
import { createEnemies } from './enemies.js';
import { createZone } from './zone.js';
import { createFighter } from './fighter.js';
import { createBot } from './bot.js';
import { createBosses } from './boss.js';
import { createGimmicks } from './gimmicks.js';
import { createWeather } from './weather.js';
import { createSupply } from './supply.js';
import { createAimMarker } from '../render/aimmarker.js';
import { inRect } from '../render/world.js';
import { insideAnyBox } from '../core/physics.js';
import { capsuleForms } from '../core/rules.js';
import { createEvents } from '../core/events.js';
import { isSoloMode, challengeChoice } from '../core/solo.js';
import { createSolo } from './solo.js';
import { isLowQuality } from '../render/quality.js';

const BOT_NAMES = ['アカツキ', 'シグレ', 'ハヤテ', 'カゲロウ', 'ツバメ', 'イブキ', 'コハク', 'ナギ', 'ソウマ', 'ヒビキ', 'ミナト', 'レン', 'アオイ', 'カイ', 'ユズ', 'トキ', 'ホクト', 'ライカ', 'セツナ'];
const CLOTHES = [0x3949ab, 0x00897b, 0x6d4c41, 0x5e35b1, 0x546e7a, 0xc0ca33, 0x00acc1, 0x8e24aa];

export function makeScene() {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x9fd3ff);
  scene.fog = new THREE.Fog(0x9fd3ff, 80, 220);
  const hemi = new THREE.HemisphereLight(0xffffff, 0x667788, 1.6);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffffff, 1.4);
  sun.position.set(60, 100, 40);
  scene.add(sun);
  scene.userData.lights = { hemi, sun, base: [1.6, 1.4], light: 1, dark: 1 };
  return scene;
}

// 天気を決める（weight の割合でランダム）。id を指定したらそれ（オンラインの参加者・テスト用）
export function pickWeather(balance, rng, id = null) {
  const list = balance.weather ?? [];
  if (id) return list.find(w => w.id === id) ?? null;
  let r = rng.next() * list.reduce((s, w) => s + (w.weight ?? 1), 0);
  for (const w of list) { r -= w.weight ?? 1; if (r <= 0) return w; }
  return list[0] ?? null;
}

// ステージの空・地面と天気の明るさ・霧・空の色を画面に反映する（ホストと参加者で同じ）
// keepFog：画質「低」でも霧を残す天気の ID（balance.lowQuality.keepFogWeather。夜・霧）
export function applyWeather(scene, stageData, weather, keepFog = []) {
  const sky = new THREE.Color(weather?.sky ?? stageData.sky ?? '#9fd3ff');
  scene.background = sky.clone();
  const fog = weather?.fog ?? [80, 220];
  scene.fog = isLowQuality() && !keepFog.includes(weather?.id) ? null : new THREE.Fog(sky.clone(), fog[0], fog[1]); // 画質「低」は霧なし（夜・霧の天気は残す）
  const L = scene.userData.lights;
  L.light = weather?.light ?? 1;
  updateLights(scene);
  scene.userData.sky = null; // ボスの赤い空はこの色に戻る
}
// 明るさ＝天気 ×（暗い場所の中なら弱く）
export function updateLights(scene, dark = null) {
  const L = scene.userData.lights;
  if (dark !== null) L.dark = dark;
  L.hemi.intensity = L.base[0] * L.light * L.dark;
  L.sun.intensity = L.base[1] * L.light * L.dark;
}

// ボスが出る前から倒されるまで、空を赤くする（on=false で元に戻す）
export function setBossSky(scene, on, color) {
  const ud = scene.userData;
  if (!ud.sky) ud.sky = { bg: scene.background.clone(), fog: scene.fog?.color.clone() };
  const c = on ? new THREE.Color(color) : null;
  scene.background.copy(c ?? ud.sky.bg);
  if (scene.fog) scene.fog.color.copy(c ? c.clone().lerp(ud.sky.fog, 0.5) : ud.sky.fog);
}

function shuffle(rng, arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng.next() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// net（オンラインのホストのとき）：{ wrapEffects, attach(W), brainFor(human), afterStep(W, dt), onEnd(res) }
export function createMatch({ data, config, camera, hud, controller, onEnd, net = null }) {
  const balance = data.balance;
  const seed = config.seed ?? ((Date.now() & 0xffffff) ^ 0x5eed);
  const rng = makeRng(seed);
  const solo = isSoloMode(config.mode);
  // チャレンジはお題（setup）のステージ・陣営・キャラで
  const challenge = config.mode === 'challenge' ? data.challengeById[config.challengeId] : null;
  if (config.mode === 'challenge' && !challenge) throw new Error(`チャレンジ ${config.challengeId} がない`);
  if (challenge) config = { ...config, ...challengeChoice(challenge, config, data) };
  const stageData = (config.stageId === 'random' ? rng.pick(data.stages) : data.stages.find(s => s.id === config.stageId)) ?? data.stages[0];
  const scene = makeScene();
  const stage = buildStage(stageData);
  scene.add(stage.group);
  // 天気（トレーニングは晴れ）
  const fixedWeather = config.mode === 'training' ? balance.weather?.[0]?.id : config.mode === 'challenge' ? balance.solo?.challenge?.weather : null; // チャレンジは毎回同じ天気
  const weather = pickWeather(balance, rng, config.weatherId ?? fixedWeather);
  applyWeather(scene, stageData, weather, balance.lowQuality?.keepFogWeather);

  const W = {
    scene, stage, stageData, data, balance, camera, hud, mode: config.mode, bossWarn: null,
    time: 0, elapsed: 0, fighters: [], enemies: [], rng,
    effects: net ? net.wrapEffects(createEffects(scene, data)) : createEffects(scene, data), combat: createCombat(), ridersInMatch: [], zone: null, player: null, weather,
    ended: false, trainingKills: 0
  };
  // できごと（撃破・ダメージ・状態異常・進化など）。W.emit で知らせ、W.on で受け取る（src/core/events.js）
  const events = createEvents();
  W.on = events.on;
  W.emit = events.emit;
  // お知らせの宛先（オンラインでは net が各プレイヤーへ送る）
  W.tell = (f, text) => { if (f === W.player) hud.notice(text); W.netTell?.(f, text); };
  W.announce = (text) => { hud.notice(text); W.netAnnounce?.(text); };
  W.feedAll = (text) => { hud.feed(text); W.netFeed?.(text); };
  net?.attach(W);
  W.items = createItems(W);
  W.citizens = createCitizens(W);
  const enemies = createEnemies(W);
  W.spawner = enemies; // 敵を出す（ソロ限定モード・テスト用）
  const bosses = createBosses(W);
  W.bosses = bosses;
  const gimmicks = createGimmicks(W);
  W.gimmicks = gimmicks;
  const weatherFx = createWeather(W);
  const supply = createSupply(W);
  const aimMarker = createAimMarker(scene, data.balance);
  W.supply = supply;
  W.setSky = (on) => { setBossSky(scene, on, balance.boss?.skyColor ?? '#b71c1c'); W.netSky?.(on); };
  hud.setStage(stage);

  // ── 参加者 ──
  const spawnSpots = shuffle(W.rng, stage.areaRects).flatMap(a => [a, a]);
  const used = [];
  const spotFor = (i) => {
    if (config.mode === 'training') return safeSpawn();
    const a = spawnSpots[i % spawnSpots.length];
    let best = null, bestD = -1;
    for (let k = 0; k < 12; k++) { // ほかの参加者からなるべく離す
      const p = W.items.freeSpot(W.rng, a.x0 + 8, a.z0 + 8, a.x1 - 8, a.z1 - 8);
      const d = Math.min(99, ...used.map(u => Math.hypot(u.x - p.x, u.z - p.z)));
      if (d > bestD) { bestD = d; best = p; }
    }
    used.push(best);
    return best;
  };

  // 建物や地形の中に生まれないように（採石場の砂利山など）
  function safeSpawn() {
    const { x, z } = stageData.spawn;
    if (!insideAnyBox(x, z, stage.boxes, 0.8)) return { x, z };
    for (let r = 3; r < 60; r += 3) for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2, px = x + Math.sin(a) * r, pz = z + Math.cos(a) * r;
      if (Math.abs(px) < stage.halfW - 2 && Math.abs(pz) < stage.halfD - 2 && !insideAnyBox(px, pz, stage.boxes, 0.8)) return { x: px, z: pz };
    }
    return { x, z };
  }

  // 人間のプレイヤー（オフラインは自分だけ。オンラインは config.humans の全員、0番がホスト）
  const humans = config.humans ?? [{ id: 'p0', name: config.name, side: config.side, riderId: config.riderId, kaijinId: config.kaijinId, skills: config.skills, finisher: config.finisher, kaijinFinisher: config.kaijinFinisher, kaijinPattern: config.kaijinPattern, look: config.look }];
  const HUMAN_CLOTHES = [0xe53935, 0x1e88e5, 0x43a047, 0xfb8c00, 0x8e24aa, 0x00897b, 0xfdd835, 0x6d4c41, 0xd81b60, 0x3949ab, 0x7cb342, 0x546e7a];
  humans.forEach((h, i) => {
    // 技がそのライダーのものでないとき（チャレンジでライダーが決まっているときなど）は、そのライダーの初期の技
    const hr = data.riderById[h.riderId];
    if (h.side === 'rider' && hr && !(Array.isArray(h.skills) && h.skills.length === 3 && h.skills.every(id => hr.skills.includes(id)) && hr.finishers.includes(h.finisher))) {
      h = { ...h, skills: [...hr.defaultSkills], finisher: hr.defaultFinisher };
    }
    const f = createFighter(W, {
      id: h.id, name: h.name || (i === 0 ? 'あなた' : `プレイヤー${i + 1}`), isPlayer: i === 0, kind: h.side,
      riderId: h.riderId, kaijinId: h.kaijinId,
      loadout: h.side === 'rider' ? { skills: h.skills, finisher: h.finisher } : { skills: [], finisher: h.kaijinFinisher, pattern: h.kaijinPattern ?? 'none' },
      spawn: spotFor(i), facing: Math.PI, clothes: HUMAN_CLOTHES[i % HUMAN_CLOTHES.length], look: h.look
    });
    f.human = true;
    if (h.side === 'rider') W.ridersInMatch.push(h.riderId);
    if (i > 0) f.brain = net.brainFor(h, f);
    W.fighters.push(f);
  });
  const player = W.fighters[0];
  W.player = player;
  controller.reset(Math.PI);

  if (config.mode === 'battle') {
    const total = config.players;
    const names = shuffle(W.rng, BOT_NAMES);
    const botCfgs = [];
    for (let i = humans.length; i < total; i++) {
      const kaijin = W.rng.next() < 0.3;
      const rider = W.rng.pick(data.riders);
      const k = W.rng.pick(data.kaijin);
      botCfgs.push({
        id: 'b' + i, name: names[(i - 1) % names.length], kind: kaijin ? 'kaijin' : 'rider',
        riderId: rider.id, kaijinId: k.id, difficulty: config.difficulty,
        loadout: kaijin
          ? { skills: [], finisher: W.rng.pick(k.finishers).base, pattern: W.rng.pick(data.customize.kaijin.patterns.filter(p => !p.unlock)).id }
          : { skills: shuffle(W.rng, rider.skills).slice(0, 3), finisher: W.rng.pick(rider.finishers) },
        spawn: spotFor(i), facing: W.rng.range(0, Math.PI * 2), clothes: W.rng.pick(CLOTHES)
      });
      if (!kaijin) W.ridersInMatch.push(rider.id);
    }
    W.ridersInMatch = [...new Set(W.ridersInMatch)];
    for (const c of botCfgs) {
      const f = createFighter(W, c);
      f.brain = createBot(W, f);
      W.fighters.push(f);
    }
    W.items.spawnInitial(W.rng);
    gimmicks.spawnAll();
    supply.setup();
    W.citizens.spawn(W.rng, balance.citizens);
    enemies.spawnGates();
    enemies.spawnBoxes(W.rng, data.items.spawn.itemBoxes);
    W.zone = createZone(W, { short: config.short });
    bosses.setup(stageData);
    W.announce('最後の1人になるまで戦え！');
  } else if (solo) {
    gimmicks.spawnAll();
    W.solo = createSolo(W, config, { enemies, bosses, safeSpawn, addBot });
    W.solo.setup();
  } else {
    setupTraining();
    gimmicks.spawnAll();
    hud.notice('トレーニング：T ダミー / Y アイテム補充 / U 補給投下 / H ゲージ満タン / J スーパーアイテム / B ボス');
  }

  // NPC を1人足す（チャレンジの敵の怪人）
  function addBot(c) {
    const k = data.kaijinById[c.kaijinId] ?? W.rng.pick(data.kaijin);
    const r = data.riderById[c.riderId] ?? W.rng.pick(data.riders);
    const i = W.fighters.length;
    const f = createFighter(W, {
      id: 'b' + i, name: shuffle(W.rng, BOT_NAMES)[0], kind: c.kind, riderId: r.id, kaijinId: k.id, difficulty: c.difficulty ?? 'normal',
      loadout: c.kind === 'kaijin'
        ? { skills: [], finisher: W.rng.pick(k.finishers).base, pattern: W.rng.pick(data.customize.kaijin.patterns.filter(p => !p.unlock)).id }
        : { skills: shuffle(W.rng, r.skills).slice(0, 3), finisher: W.rng.pick(r.finishers) },
      spawn: c.spawn, facing: W.rng.range(0, Math.PI * 2), clothes: W.rng.pick(CLOTHES)
    });
    f.brain = createBot(W, f);
    W.fighters.push(f);
    return f;
  }

  // ── トレーニングの準備 ──
  function trainingItems() {
    const sx = stageData.spawn.x, sz = stageData.spawn.z - 6;
    const items = [];
    if (config.side === 'rider') {
      const r = data.riderById[config.riderId];
      for (const form of [...capsuleForms(data.items, r, 'normal'), ...capsuleForms(data.items, r, 'rare')]) items.push(W.items.makeCapsule(r, form));
      items.push(W.items.makeArmament(r));
      const other = data.riders.find(x => x.id !== r.id);
      items.push(W.items.makeCapsule(other, other.forms[0]));
    }
    // 武器12種（出る中でいちばん上のグレード。エピックは属性つき）、属性3つ、サポート9種、弾の箱
    for (const w of data.items.weapons) items.push(W.items.makeWeapon(w, w.grades?.at(-1) ?? 'rare', 'fire'));
    for (const el of Object.keys(data.items.elements ?? {})) items.push(W.items.makeWeapon(data.items.weapons[0], 'epic', el));
    for (const s of data.items.supports) items.push(W.items.makeSupport(s, s.grades?.at(-1) ?? s.grade));
    items.push(W.items.makeAmmo());
    // 2重の輪に並べる
    const inner = Math.ceil(items.length / 2);
    items.forEach((it, i) => {
      const ring = i < inner ? 0 : 1, k = ring ? i - inner : i, n = ring ? items.length - inner : inner;
      const a = (k / n) * Math.PI * 2 + ring * 0.2, r = 7 + ring * 3.5;
      W.items.drop(it, sx + Math.sin(a) * r, sz + Math.cos(a) * r);
    });
  }
  function setupTraining() {
    trainingItems();
    enemies.spawnDummy(stageData.spawn.x - 4, stageData.spawn.z - 18, 'still', 0);
    enemies.spawnDummy(stageData.spawn.x, stageData.spawn.z - 18, 'walk', 0);
    enemies.spawnDummy(stageData.spawn.x + 4, stageData.spawn.z - 18, 'attack', 0);
    W.citizens.spawn(W.rng, 6);
    enemies.spawnGates();
  }

  // ── 倒れたとき ──
  let spectate = null, endTimer = -1, respawnTimer = 0;
  const aliveCount = () => W.fighters.filter(f => f.alive).length;

  W.onFighterDown = (f, killer) => {
    if (config.mode === 'training') {
      if (f === player) { respawnTimer = balance.respawnSeconds; hud.notice('やられた… まもなく復活'); }
      return;
    }
    if (solo) { // ソロ限定モード：プレイヤーがやられたら終わり（NPC の怪人はそのまま消える）
      if (killer?.isFighter) killer.stats.kills++;
      if (f === player) W.solo.playerDown();
      else W.feedAll(`${killer?.name ?? '誰か'} が ${f.name} を倒した`);
      return;
    }
    f.stats.place = aliveCount() + 1;
    f.stats.survived = W.elapsed;
    if (killer?.isFighter) {
      killer.stats.kills++;
      if (killer.kind === 'kaijin') killer.evolve += 50;
    }
    W.feedAll(killer ? `${killer.name} が ${f.name} を倒した` : `${f.name} が脱落した`);
    if (f === player) spectate = killer?.isFighter && killer.alive ? killer : W.fighters.find(x => x.alive) ?? null;
    if (f.human) W.tell(f, `${f.stats.place}位で脱落…`);
    if (aliveCount() <= 1 && endTimer < 0) endTimer = 2.5;
  };
  W.onEnemyDown = (e, by) => {
    if (by?.isFighter && by.kind === 'kaijin') by.evolve += e.kind === 'gate' ? 60 : (e.def?.evolveValue ?? 0);
  };
  W.onDetransform = () => {};
  // スーパーアイテムを直接渡す（ボスの最後の一撃の人。持てないときは足元に落とす）。4-6 のボスもこれを使う
  W.giveSuper = (f, at = null) => {
    const it = W.items.makeSuper();
    if (f?.alive && f.give(it)) return;
    const p = at ?? f?.pos ?? { x: 0, z: 0 };
    W.items.drop(it, p.x, p.z);
  };

  function results() {
    const list = W.fighters.map(f => ({
      id: f.id, name: f.name, isPlayer: f.isPlayer, human: !!f.human, alive: f.alive,
      kind: f.kind === 'rider' ? f.rider.name : f.kaijin.name,
      place: f.alive ? (aliveCount() === 1 ? 1 : 0) : f.stats.place,
      kills: f.stats.kills, damage: Math.round(f.stats.damage), rescued: f.stats.rescued, absorbed: f.stats.absorbed,
      survived: f.alive ? W.elapsed : f.stats.survived
    }));
    list.sort((a, b) => (a.place || 0.5) - (b.place || 0.5));
    return { list, player: list.find(x => x.isPlayer), time: W.elapsed, mode: config.mode, solo: W.solo?.result() ?? null };
  }

  function finish() {
    if (W.ended) return;
    W.ended = true;
    const res = results();
    net?.onEnd(res);
    onEnd(res);
  }

  // 体どうしが重ならないように少し押し合う
  function separate() {
    const fs = W.fighters;
    for (let i = 0; i < fs.length; i++) for (let j = i + 1; j < fs.length; j++) {
      const a = fs[i], b = fs[j];
      if (!a.alive || !b.alive) continue;
      const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z, d = Math.hypot(dx, dz), min = a.radius + b.radius;
      if (d > 0.001 && d < min && Math.abs(a.pos.y - b.pos.y) < 1.5) {
        const push = (min - d) / 2;
        a.pos.x -= (dx / d) * push; a.pos.z -= (dz / d) * push;
        b.pos.x += (dx / d) * push; b.pos.z += (dz / d) * push;
      }
    }
  }

  let lastArea = null;
  // ── 1フレーム ──
  function step(dt, input) {
    W.time += dt;
    W.elapsed += dt;
    const playing = input.state.active;

    if (config.mode === 'training' && playing) {
      if (input.wasPressed('KeyT')) {
        const p = player.pos, fa = player.facing;
        ['still', 'walk', 'attack'].forEach((m, i) => {
          const a = fa + (i - 1) * 0.5;
          enemies.spawnDummy(p.x + Math.sin(a) * 8, p.z + Math.cos(a) * 8, m, fa + Math.PI);
        });
      }
      if (input.wasPressed('KeyY')) { trainingItems(); hud.notice('アイテムを補充した'); }
      if (input.wasPressed('KeyU')) { supply.dropNow(player.pos.x + Math.sin(player.facing) * 6, player.pos.z + Math.cos(player.facing) * 6); }
      if (input.wasPressed('KeyH')) {
        player.gauge = balance.finisherGauge.max;
        if (player.kind === 'kaijin') player.evolve += 100;
        player.cd.transform = 0;
        hud.notice('必殺技ゲージ満タン！');
      }
      if (input.wasPressed('KeyJ')) { // スーパーアイテムをもらう（究極・完全体のお試し）
        if (!player.alive) { /* やられている間はもらえない */ }
        else if (player.kind === 'rider' ? player.capsules.some(c => c.type === 'super') : player.heldSuper) hud.notice('スーパーアイテムはもう持っている');
        else W.giveSuper(player);
      }
      if (input.wasPressed('KeyB')) { // このステージのボスを目の前に呼ぶ
        const def = data.enemyById[stageData.boss];
        if (!def) hud.notice('このステージにはボスがいない');
        else if (bosses.current()?.alive) hud.notice('ボスはもう出ている');
        else bosses.spawn(def, player.pos.x + Math.sin(player.facing) * 25, player.pos.z + Math.cos(player.facing) * 25);
      }
      if (!player.alive) {
        respawnTimer -= dt;
        if (respawnTimer <= 0) { const p = safeSpawn(); player.respawn(p.x, p.z); }
      }
    }

    // 操作
    const idle = { moveX: 0, moveZ: 0, faceYaw: player.facing, skill: [], capsuleSelect: -1 };
    for (const f of W.fighters) {
      if (!f.alive) continue;
      const c = f === player ? (playing ? controller.control(dt, f) : idle) : f.brain(dt);
      f.update(dt, c);
      if (f === player) aimMarker.update(f, c, stage.boxes);
    }
    separate();
    updateCombat(W, dt);
    bosses.update(dt);
    gimmicks.update(dt);
    weatherFx.update(dt);
    supply.update(dt);
    enemies.update(dt);
    W.citizens.update(dt);
    W.items.update(dt);
    W.zone?.update(dt, W.elapsed);
    W.effects.update(dt);
    for (const g of stage.gates) g.ring.rotation.z += dt * 0.8;

    if (W.solo?.update(dt)) finish();

    // カメラ
    if (player.alive || config.mode === 'training' || solo) {
      controller.updateCamera(dt, player, true);
    } else {
      if (playing) {
        controller.look();
        if (input.wasPressed('Space') || !spectate?.alive) {
          const alive = W.fighters.filter(f => f.alive);
          if (alive.length) spectate = alive[(alive.indexOf(spectate) + 1) % alive.length];
        }
        if (input.wasPressed('Enter')) finish();
      }
      if (spectate) controller.updateCamera(dt, spectate, false);
    }

    // 洞窟・地下通路の中は暗い
    const viewer = player.alive ? player : (spectate ?? player);
    const dark = stage.darkRects.some(r => inRect(r, viewer.pos.x, viewer.pos.z)) ? 0.35 : 1;
    if (dark !== scene.userData.lights.dark) updateLights(scene, dark);
    const area = areaAt(stage.areaRects, player.pos.x, player.pos.z);
    if (area && area.id !== lastArea && player.alive) { lastArea = area.id; hud.notice(area.name); }
    hud.update(dt, W, player.alive ? player : (spectate ?? player), { area: area?.name, spectating: !player.alive && config.mode === 'battle', alive: aliveCount(), firstPerson: !!controller.state?.firstPerson, solo: W.solo?.hud() });

    net?.afterStep(W, dt);
    if (endTimer > 0) { endTimer -= dt; if (endTimer <= 0) finish(); }
  }

  function dispose() {
    scene.traverse?.((o) => {
      o.geometry?.dispose?.();
      const m = o.material;
      if (Array.isArray(m)) m.forEach(x => x?.dispose?.()); else m?.dispose?.();
    });
  }

  // 通信が切れたプレイヤーはNPCが引き継ぐ
  W.replaceWithBot = (id) => {
    const f = W.fighters.find(x => x.id === id);
    if (!f || f === player) return;
    f.brain = createBot(W, f);
    f.human = false;
    W.feedAll(`${f.name} の通信が切れた（NPCが引き継ぎ）`);
  };

  return { W, scene, step, dispose, results, finish };
}
