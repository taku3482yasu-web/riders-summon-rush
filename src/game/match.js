// 1試合ぶんの世界（W）を作って動かす。バトル（最後の1人まで）とトレーニングの2つ。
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

const BOT_NAMES = ['アカツキ', 'シグレ', 'ハヤテ', 'カゲロウ', 'ツバメ', 'イブキ', 'コハク', 'ナギ', 'ソウマ', 'ヒビキ', 'ミナト', 'レン', 'アオイ', 'カイ', 'ユズ', 'トキ', 'ホクト', 'ライカ', 'セツナ'];
const CLOTHES = [0x3949ab, 0x00897b, 0x6d4c41, 0x5e35b1, 0x546e7a, 0xc0ca33, 0x00acc1, 0x8e24aa];

function makeScene() {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x9fd3ff);
  scene.fog = new THREE.Fog(0x9fd3ff, 80, 220);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x667788, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 1.4);
  sun.position.set(60, 100, 40);
  scene.add(sun);
  return scene;
}

function shuffle(rng, arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng.next() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

export function createMatch({ data, config, camera, hud, controller, onEnd }) {
  const balance = data.balance;
  const stageData = data.stages[0];
  const scene = makeScene();
  const stage = buildStage(stageData);
  scene.add(stage.group);
  const seed = (Date.now() & 0xffffff) ^ 0x5eed;

  const W = {
    scene, stage, data, balance, camera, hud, mode: config.mode,
    time: 0, elapsed: 0, fighters: [], enemies: [], rng: makeRng(seed),
    effects: createEffects(scene), combat: createCombat(), ridersInMatch: [], zone: null, player: null,
    ended: false, trainingKills: 0
  };
  W.items = createItems(W);
  W.citizens = createCitizens(W);
  const enemies = createEnemies(W);
  hud.setStage(stage);

  // ── 参加者 ──
  const spawnSpots = shuffle(W.rng, stage.areaRects).flatMap(a => [a, a]);
  const used = [];
  const spotFor = (i) => {
    if (config.mode === 'training') return { x: stageData.spawn.x, z: stageData.spawn.z };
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

  const playerCfg = {
    id: 'p0', name: config.name || 'あなた', isPlayer: true, kind: config.side,
    riderId: config.riderId, kaijinId: config.kaijinId,
    loadout: config.side === 'rider' ? { skills: config.skills, finisher: config.finisher } : { skills: [], finisher: config.kaijinFinisher },
    spawn: spotFor(0), facing: Math.PI, clothes: 0xe53935
  };
  W.ridersInMatch.push(...(config.side === 'rider' ? [config.riderId] : []));
  const player = createFighter(W, playerCfg);
  W.player = player;
  W.fighters.push(player);
  controller.reset(Math.PI);

  if (config.mode === 'battle') {
    const total = config.players;
    const names = shuffle(W.rng, BOT_NAMES);
    const botCfgs = [];
    for (let i = 1; i < total; i++) {
      const kaijin = W.rng.next() < 0.3;
      const rider = W.rng.pick(data.riders);
      const k = data.kaijin[0];
      botCfgs.push({
        id: 'b' + i, name: names[(i - 1) % names.length], kind: kaijin ? 'kaijin' : 'rider',
        riderId: rider.id, kaijinId: k.id, difficulty: config.difficulty,
        loadout: kaijin
          ? { skills: [], finisher: W.rng.pick(k.finishers).base }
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
    W.citizens.spawn(W.rng, balance.citizens);
    enemies.spawnGates();
    enemies.spawnBoxes(W.rng, data.items.spawn.itemBoxes);
    W.zone = createZone(W, { short: config.short });
    hud.notice('最後の1人になるまで戦え！');
  } else {
    setupTraining();
    hud.notice('トレーニング：T ダミー / Y アイテム補充 / H ゲージ満タン');
  }

  // ── トレーニングの準備 ──
  function trainingItems() {
    const sx = stageData.spawn.x, sz = stageData.spawn.z - 6;
    const items = [];
    if (config.side === 'rider') {
      const r = data.riderById[config.riderId];
      for (const form of r.forms) items.push(W.items.makeCapsule(r, form));
      items.push(W.items.makeArmament(r));
      const other = data.riders.find(x => x.id !== r.id);
      items.push(W.items.makeCapsule(other, other.forms[0]));
    }
    for (const w of data.items.weapons) items.push(W.items.makeWeapon(w, 'rare'));
    for (const s of data.items.supports) items.push(W.items.makeSupport(s));
    items.forEach((it, i) => {
      const a = (i / items.length) * Math.PI * 2;
      W.items.drop(it, sx + Math.sin(a) * 7, sz + Math.cos(a) * 7);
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
    f.stats.place = aliveCount() + 1;
    f.stats.survived = W.elapsed;
    if (killer?.isFighter) {
      killer.stats.kills++;
      if (killer.kind === 'kaijin') killer.evolve += 50;
    }
    hud.feed(killer ? `${killer.name} が ${f.name} を倒した` : `${f.name} が脱落した`);
    if (f === player) {
      spectate = killer?.isFighter && killer.alive ? killer : W.fighters.find(x => x.alive) ?? null;
      hud.notice(`${f.stats.place}位で脱落…`);
    }
    if (aliveCount() <= 1 && endTimer < 0) endTimer = 2.5;
  };
  W.onEnemyDown = (e, by) => {
    if (by?.isFighter && by.kind === 'kaijin') by.evolve += e.kind === 'gate' ? 60 : (e.def?.evolveValue ?? 0);
  };
  W.onDetransform = () => {};

  function results() {
    const list = W.fighters.map(f => ({
      name: f.name, isPlayer: f.isPlayer, alive: f.alive,
      kind: f.kind === 'rider' ? f.rider.name : f.kaijin.name,
      place: f.alive ? (aliveCount() === 1 ? 1 : 0) : f.stats.place,
      kills: f.stats.kills, damage: Math.round(f.stats.damage), rescued: f.stats.rescued, absorbed: f.stats.absorbed,
      survived: f.alive ? W.elapsed : f.stats.survived
    }));
    list.sort((a, b) => (a.place || 0.5) - (b.place || 0.5));
    return { list, player: list.find(x => x.isPlayer), time: W.elapsed };
  }

  function finish() {
    if (W.ended) return;
    W.ended = true;
    onEnd(results());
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
      if (input.wasPressed('KeyH')) {
        player.gauge = balance.finisherGauge.max;
        if (player.kind === 'kaijin') player.evolve += 100;
        player.cd.transform = 0;
        hud.notice('必殺技ゲージ満タン！');
      }
      if (!player.alive) {
        respawnTimer -= dt;
        if (respawnTimer <= 0) player.respawn(stageData.spawn.x, stageData.spawn.z);
      }
    }

    // 操作
    const idle = { moveX: 0, moveZ: 0, faceYaw: player.facing, skill: [], capsuleSelect: -1 };
    for (const f of W.fighters) {
      if (!f.alive) continue;
      const c = f === player ? (playing ? controller.control(dt, f) : idle) : f.brain(dt);
      f.update(dt, c);
    }
    separate();
    updateCombat(W, dt);
    enemies.update(dt);
    W.citizens.update(dt);
    W.items.update(dt);
    W.zone?.update(dt, W.elapsed);
    W.effects.update(dt);
    for (const g of stage.gates) g.ring.rotation.z += dt * 0.8;

    // カメラ
    if (player.alive || config.mode === 'training') {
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

    const area = areaAt(stage.areaRects, player.pos.x, player.pos.z);
    if (area && area.id !== lastArea && player.alive) { lastArea = area.id; hud.notice(area.name); }
    hud.update(dt, W, player.alive ? player : (spectate ?? player), { area: area?.name, spectating: !player.alive && config.mode === 'battle', alive: aliveCount() });

    if (endTimer > 0) { endTimer -= dt; if (endTimer <= 0) finish(); }
  }

  function dispose() {
    scene.traverse?.((o) => {
      o.geometry?.dispose?.();
      const m = o.material;
      if (Array.isArray(m)) m.forEach(x => x?.dispose?.()); else m?.dispose?.();
    });
  }

  return { W, scene, step, dispose, results, finish };
}
