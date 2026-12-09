// ライダーズサモンラッシュ 試作フェーズ1：市街地トレーニング
import * as THREE from 'three';
import { loadGameData } from './core/data.js';
import { buildStage, areaAt } from './render/world.js';
import { createInput } from './game/input.js';
import { createPlayer } from './game/player.js';
import { createTraining } from './game/training.js';
import { createHud } from './ui/hud.js';

const { balance, stages } = await loadGameData();
const stageData = stages.find(s => s.id === 'city') ?? stages[0];

// 描画の準備
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
document.getElementById('game').appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9fd3ff);
scene.fog = new THREE.Fog(0x9fd3ff, 80, 220);

const camera = new THREE.PerspectiveCamera(65, innerWidth / innerHeight, 0.1, 500);
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

scene.add(new THREE.HemisphereLight(0xffffff, 0x667788, 1.6));
const sun = new THREE.DirectionalLight(0xffffff, 1.4);
sun.position.set(60, 100, 40);
scene.add(sun);

// ステージ・プレイヤー・画面表示
const stage = buildStage(stageData);
scene.add(stage.group);
const input = createInput(renderer.domElement);
const hud = createHud(stage);
const player = createPlayer({ scene, camera, input, stage, balance, spawn: stageData.spawn });
const training = createTraining({ scene, stage, balance, hud });
training.spawnSet(stageData.spawn.x, stageData.spawn.z, Math.PI);

// 一時停止画面
const overlay = document.getElementById('overlay');
const fallbackHint = document.getElementById('fallback-hint');
document.getElementById('start-btn').addEventListener('click', () => input.start());
renderer.domElement.addEventListener('click', () => { if (!input.state.active) input.start(); });
input.state.onActiveChange = (active) => {
  overlay.classList.toggle('hidden', active);
  fallbackHint.classList.toggle('hidden', !(active && input.state.fallback));
};

// メインループ
const clock = new THREE.Clock();
let lastArea = null;
function frame() {
  const dt = Math.min(clock.getDelta(), 0.05);
  const playing = input.state.active;

  if (playing) {
    if (input.wasPressed('KeyT')) training.spawnSet(player.state.pos.x, player.state.pos.z, player.state.facing);
    player.update(dt, (attack) => {
      if (training.hit(attack, camera)) {
        player.state.gauge = Math.min(100, player.state.gauge + attack.damage * balance.finisherGauge.dealt);
      }
    });
  } else {
    player.updateCamera(dt);
  }
  training.update(playing ? dt : 0, player, camera);

  // ゲートをゆっくり回す
  for (const g of stage.gates) g.ring.rotation.z += dt * 0.8;

  const area = areaAt(stage.areaRects, player.state.pos.x, player.state.pos.z);
  if (area && area.id !== lastArea) { lastArea = area.id; hud.notice(area.name); }
  hud.update(dt, player.state, training.list, area?.name);

  renderer.render(scene, camera);
  input.endFrame();
  requestAnimationFrame(frame);
}
frame();
