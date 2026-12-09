// ライダーズサモンラッシュ 試作フェーズ2：ロビー → バトル（NPC）/ トレーニング → 結果
import * as THREE from 'three';
import { loadGameData } from './core/data.js';
import { createInput } from './game/input.js';
import { createPlayerController } from './game/player.js';
import { createMatch } from './game/match.js';
import { createHud } from './ui/hud.js';
import { createLobby } from './ui/lobby.js';

const $ = (id) => document.getElementById(id);

let data;
try {
  data = await loadGameData();
} catch (err) {
  $('error').textContent = `データを読み込めなかった：${err.message}`;
  $('error').classList.remove('hidden');
  throw err;
}

// 描画の準備
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
$('game').appendChild(renderer.domElement);
const camera = new THREE.PerspectiveCamera(65, innerWidth / innerHeight, 0.1, 500);
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

const input = createInput(renderer.domElement);
const hud = createHud(data);
const controller = createPlayerController({ camera, input, balance: data.balance });

let match = null;
let lastConfig = null;
let screen = 'lobby'; // lobby / play / results

const lobby = createLobby(data, (config) => startMatch(config));

function startMatch(config) {
  lastConfig = config;
  if (match) match.dispose();
  match = createMatch({ data, config, camera, hud, controller, onEnd: showResults });
  window.__match = match; // 動作確認用
  screen = 'play';
  lobby.show(false);
  $('results').classList.add('hidden');
  hud.show(true);
  input.start();
}

function showResults(res) {
  screen = 'results';
  if (document.pointerLockElement) document.exitPointerLock();
  input.state.active = false;
  $('overlay').classList.add('hidden');
  $('fallback-hint').classList.add('hidden');
  const p = res.player;
  const won = p.place === 1;
  $('res-title').textContent = won ? '優勝！ サモンラッシュ制覇！' : (p.place ? `${p.place}位` : '途中で終了');
  $('res-sub').textContent = `試合時間 ${Math.floor(res.time / 60)}分${Math.floor(res.time % 60)}秒　撃破 ${p.kills}　救助 ${p.rescued}　吸収 ${p.absorbed}`;
  const rows = res.list.map(r => `<tr class="${r.isPlayer ? 'me' : ''}"><td>${r.place ? r.place + '位' : '生存'}</td><td>${escapeHtml(r.name)}</td><td>${r.kind}</td><td>${r.kills}</td><td>${r.damage}</td><td>${r.rescued}</td><td>${r.absorbed}</td></tr>`).join('');
  $('res-table').innerHTML = `<tr><th>順位</th><th>名前</th><th>キャラ</th><th>撃破</th><th>ダメージ</th><th>救助</th><th>吸収</th></tr>${rows}`;
  $('results').classList.remove('hidden');
}
const escapeHtml = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function toLobby() {
  screen = 'lobby';
  if (document.pointerLockElement) document.exitPointerLock();
  input.state.active = false;
  $('overlay').classList.add('hidden');
  $('results').classList.add('hidden');
  hud.show(false);
  lobby.show(true);
}

// 一時停止
$('resume-btn').addEventListener('click', () => input.start());
$('quit-btn').addEventListener('click', () => { if (match) match.finish(); toLobby(); });
$('again-btn').addEventListener('click', () => startMatch(lastConfig));
$('lobby-btn').addEventListener('click', toLobby);
renderer.domElement.addEventListener('click', () => { if (screen === 'play' && !input.state.active) input.start(); });
input.state.onActiveChange = (active) => {
  if (screen !== 'play') return;
  $('overlay').classList.toggle('hidden', active);
  $('pause-sub').textContent = lastConfig?.mode === 'battle' ? 'NPCも止まっているぜ' : 'トレーニング中';
  $('fallback-hint').classList.toggle('hidden', !(active && input.state.fallback));
};

// メインループ
const clock = new THREE.Clock();
function frame() {
  const dt = Math.min(clock.getDelta(), 0.05);
  if (match && screen === 'play' && input.state.active) match.step(dt, input);
  if (match) renderer.render(match.scene, camera);
  input.endFrame();
  requestAnimationFrame(frame);
}
frame();
