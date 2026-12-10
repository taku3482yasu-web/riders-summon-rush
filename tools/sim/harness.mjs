// 見た目なしで試合を回すための道具（node 用）。Three.js は本物（npm の three）を使い、画面・入力・HUD は何もしない代わりを渡す
// 使い方は tools/sim-match.mjs を見る
import fs from 'fs';
import path from 'path';
import * as THREE from 'three';
import { DATA_FILES, indexGameData, validate } from '../../src/core/data.js';
import { createMatch } from '../../src/game/match.js';
import { createBot } from '../../src/game/bot.js';

export function loadData(root = process.cwd()) {
  const raw = Object.fromEntries(DATA_FILES.map(n => [n, JSON.parse(fs.readFileSync(path.join(root, 'data', `${n}.json`), 'utf8'))]));
  const data = indexGameData(raw);
  const problems = validate(data);
  if (problems.length) throw new Error('データの問題：' + problems.join(' / '));
  return data;
}

// 何もしない HUD（呼ばれた関数は全部ただ返る。notice と feed だけは記録する）
export function silentHud(log = null) {
  const target = {
    notice: (t) => log?.push(['notice', t]),
    feed: (t) => log?.push(['feed', t])
  };
  return new Proxy(target, { get: (o, k) => (k in o ? o[k] : () => {}) });
}

const idleInput = { state: { active: true }, wasPressed: () => false, down: () => false, endFrame: () => {} };
const IDLE = { moveX: 0, moveZ: 0, faceYaw: 0, skill: [false, false, false], capsuleSelect: -1 };

// 自分のキャラ（0番）を動かす。player：'bot'（NPC の頭脳）か 'idle'（何もしない。テストで直接動かす）
function makeController(player) {
  let brain = null;
  return {
    state: {},
    reset() {},
    attach(W, f) { if (player === 'bot') brain = createBot(W, f); },
    control(dt, f) { return brain ? brain(dt) : { ...IDLE, faceYaw: f.facing }; },
    updateCamera() {},
    look() {}
  };
}

// 試合を作る。返すもの：{ W, match, step(秒), result(), log }
export function createSim(data, config, opts = {}) {
  const dt = opts.dt ?? 1 / 20;
  const camera = new THREE.PerspectiveCamera(65, 16 / 9, 0.1, 500);
  const controller = makeController(opts.player ?? 'bot');
  const log = [];
  let result = null;
  const m = createMatch({ data, config, camera, hud: silentHud(log), controller, onEnd: (res) => { result = res; } });
  controller.attach(m.W, m.W.player);
  let t = 0;
  return {
    W: m.W, match: m, log, dt,
    get time() { return t; },
    result: () => result,
    // sec 秒すすめる（試合が終わったらそこで止まる）。onStep(W, t) は毎回呼ぶ
    step(sec, onStep = null) {
      const until = t + sec;
      while (!result && t < until) { m.step(dt, idleInput); t += dt; onStep?.(m.W, t); }
      return result;
    }
  };
}

// 試合を最後まで（または maxTime 秒まで）回す
export function runMatch(data, config, opts = {}) {
  const sim = createSim(data, config, opts);
  sim.step(opts.maxTime ?? 1500, opts.onStep);
  return { result: sim.result(), time: sim.time, W: sim.W, log: sim.log, match: sim.match };
}
