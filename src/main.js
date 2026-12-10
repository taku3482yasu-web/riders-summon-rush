// ライダーズサモンラッシュ 試作フェーズ3：ロビー → バトル（NPC）/ トレーニング / オンライン（PeerJS・ホスト方式） → 結果
import * as THREE from 'three';
import { loadGameData } from './core/data.js';
import { createInput } from './game/input.js';
import { createPlayerController } from './game/player.js';
import { createMatch } from './game/match.js';
import { createHud } from './ui/hud.js';
import { createLobby } from './ui/lobby.js';
import { createRoomUI } from './ui/roomui.js';
import { hostRoom, joinRoom, fixProfile } from './net/room.js';
import { createHostNet } from './net/hostnet.js';
import { createClientView } from './net/clientview.js';
import { createCustomize } from './ui/customize.js';
import { loadSave, writeSave, recordSolo, unlockedItems, totalStars } from './core/save.js';
import { SOLO_LABEL, timeText } from './core/solo.js';
import { setQuality } from './render/quality.js';

const $ = (id) => document.getElementById(id);
const showError = (text) => {
  $('error').textContent = text;
  $('error').classList.remove('hidden');
  clearTimeout(showError.t);
  showError.t = setTimeout(() => $('error').classList.add('hidden'), 5000);
};

let data;
try {
  data = await loadGameData();
} catch (err) {
  showError(`データを読み込めなかった：${err.message}`);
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
const controller = createPlayerController({ camera, input, balance: data.balance, settings: () => store.save.settings });

let match = null;        // オフライン・ホストの試合
let clientView = null;   // クライアントの画面
let room = null;         // オンラインの部屋
let lastConfig = null;
let screen = 'lobby';    // lobby / room / play / results
const online = () => !!room;
const isHost = () => room?.role === 'host';
const myId = () => (isHost() ? 'p0' : room?.id);
// 部屋に入るときに送るプロフィール（キャラクリの見た目と演出 look も）
const profileOf = (cfg) => ({ name: cfg.name, side: cfg.side, riderId: cfg.riderId, kaijinId: cfg.kaijinId, skills: cfg.skills, finisher: cfg.finisher, kaijinFinisher: cfg.kaijinFinisher, kaijinPattern: cfg.kaijinPattern, look: cfg.look });

// キャラクリのセーブ（customize.saveKey）
const store = { save: loadSave(localStorage, data), storage: localStorage };
setQuality(store.save.settings.quality); // 画質「低」：輪郭線と霧を切る

function hideScreens() {
  for (const id of ['lobby', 'room', 'results', 'overlay', 'custom']) $(id).classList.add('hidden');
}
function stopGame() {
  if (match) { match.dispose(); match = null; }
  if (clientView) { clientView.dispose(); clientView = null; }
}

// ── ロビー ──
const lobby = createLobby(data, {
  onStart: (config) => startOffline(config),
  onHost: async (cfg) => {
    lobby.setBusy(true, '部屋を作っています…');
    try {
      room = await hostRoom({
        net: data.net, profile: profileOf(cfg),
        settings: { players: cfg.players, difficulty: cfg.difficulty, short: cfg.short, stageId: cfg.stageId },
        onChange: (r) => { if (screen === 'room') roomUI.render(r, 'p0'); },
        onError: showError
      });
      lobby.setBusy(false);
      lobby.setInRoom(true);
      showRoom();
    } catch (e) { lobby.setBusy(false, ''); showError(e.message); }
  },
  onJoin: async (cfg, code) => {
    lobby.setBusy(true, `部屋 ${code} につないでいます…`);
    try {
      room = await joinRoom({
        net: data.net, code, profile: profileOf(cfg),
        onChange: (r) => { if (screen === 'room') roomUI.render(r, r.id); },
        onMessage: clientMessage,
        onError: showError,
        onClosed: (why) => { showError(why); leaveOnline(); }
      });
      lobby.setBusy(false);
      lobby.setInRoom(true);
      showRoom();
    } catch (e) { lobby.setBusy(false, ''); showError(e.message); room = null; }
  },
  onBackRoom: (cfg) => { room?.setProfile(profileOf(cfg)); showRoom(); },
  onCustom: (tab, riderId, kaijinId) => { hideScreens(); customize.show(true, { tab, riderId, kaijinId }); }
}, store);

// ── キャラクリ ──
store.onRider = (id) => lobby.setRider(id);
store.onKaijin = (id) => lobby.setKaijin(id);
const customize = createCustomize(data, store, {
  onDone: () => {
    customize.show(false);
    if (room) room.setProfile(profileOf(lobby.config())); // 部屋にいるときは新しい見た目を送る
    lobby.show(true);
  }
});

// ── 部屋 ──
const roomUI = createRoomUI(data, {
  onStart: () => startOnlineHost(),
  onSettings: (s) => room?.setSettings(s),
  onLeave: () => leaveOnline(),
  onChar: () => { screen = 'lobby'; hideScreens(); lobby.show(true); }
});

function showRoom() {
  if (!room) return;
  screen = 'room';
  hideScreens();
  hud.show(false);
  roomUI.render(room, myId());
  roomUI.show(true);
}

function leaveOnline() {
  if (room) { room.close(); room = null; }
  stopGame();
  lobby.setInRoom(false);
  toLobby();
}

// ── 試合を始める ──
function enterPlay(needClick) {
  screen = 'play';
  hideScreens();
  hud.show(true);
  if (needClick) {
    $('pause-title').textContent = '試合開始！';
    $('pause-sub').textContent = 'クリックして操作を始めよう';
    $('quit-btn').textContent = '部屋を出る';
    $('overlay').classList.remove('hidden');
  } else input.start();
}

function startOffline(config) {
  lastConfig = config;
  stopGame();
  match = createMatch({ data, config, camera, hud, controller, onEnd: showResults });
  window.__match = match; // 動作確認用
  enterPlay(false);
}

function startOnlineHost() {
  if (!isHost()) return;
  const humans = room.members.map(m => ({ id: m.id, ...fixProfile(data, m.profile) }));
  const s = room.settings;
  const config = { mode: 'battle', players: Math.max(s.players, humans.length), difficulty: s.difficulty, short: s.short, stageId: s.stageId, humans, name: humans[0].name };
  lastConfig = config;
  stopGame();
  room.started = true;
  const net = createHostNet({ room, net: data.net, humans });
  match = createMatch({ data, config, camera, hud, controller, onEnd: showResults, net });
  window.__match = match;
  const roster = match.W.fighters.map(f => ({
    id: f.id, name: f.name, kind: f.kind, riderId: f.rider?.id, kaijinId: f.kaijin?.id, clothes: f.clothes, loadout: f.loadout, human: !!f.human, look: f.look
  }));
  room.broadcast({ t: 'start', roster, stageId: match.W.stageData.id, weatherId: match.W.weather?.id ?? null });
  enterPlay(false);
}

function clientMessage(msg) {
  if (msg.t === 'start') {
    stopGame();
    clientView = createClientView({ data, start: msg, myId: room.id, camera, hud, controller, room, net: data.net, onLeave: () => leaveOnline() });
    window.__client = clientView;
    controller.reset(Math.PI);
    enterPlay(true);
  } else if (msg.t === 'tick') {
    clientView?.applyTick(msg);
  } else if (msg.t === 'end') {
    const res = msg.res;
    res.list.forEach(r => { r.isPlayer = r.id === room.id; });
    res.player = res.list.find(r => r.isPlayer) ?? { place: 0, kills: 0, rescued: 0, absorbed: 0 };
    showResults(res);
  }
}

// ── 結果 ──
function showResults(res) {
  screen = 'results';
  if (document.pointerLockElement) document.exitPointerLock();
  input.state.active = false;
  hideScreens();
  $('fallback-hint').classList.add('hidden');
  const p = res.player;
  const won = p.place === 1;
  $('res-title').textContent = won ? '優勝！ サモンラッシュ制覇！' : (p.place ? `${p.place}位` : '途中で終了');
  $('res-sub').textContent = `試合時間 ${Math.floor(res.time / 60)}分${Math.floor(res.time % 60)}秒　撃破 ${p.kills}　救助 ${p.rescued}　吸収 ${p.absorbed}`;
  $('res-solo').classList.add('hidden');
  if (res.solo && !online()) showSoloResult(res.solo, p);
  const rows = res.list.map(r => `<tr class="${r.isPlayer ? 'me' : ''}"><td>${r.place ? r.place + '位' : '生存'}</td><td>${escapeHtml(r.name)}${r.human ? '' : ' <small>NPC</small>'}</td><td>${escapeHtml(r.kind)}</td><td>${r.kills}</td><td>${r.damage}</td><td>${r.rescued}</td><td>${r.absorbed}</td></tr>`).join('');
  $('res-table').innerHTML = `<tr><th>順位</th><th>名前</th><th>キャラ</th><th>撃破</th><th>ダメージ</th><th>救助</th><th>吸収</th></tr>${rows}`;
  $('again-btn').textContent = online() ? '部屋に戻る' : 'もう一度';
  $('lobby-btn').textContent = online() ? '部屋を出る' : 'ロビーへ';
  $('results').classList.remove('hidden');
  if (isHost()) room.publish();
}
// ソロ限定モードの結果：記録をセーブに入れ、新しく解放したものを見せる
function showSoloResult(r, p) {
  const got = recordSolo(store.save, data, r);
  writeSave(store.storage, data, store.save);
  const rec = store.save.records;
  const stars = (n) => '★'.repeat(n) + '☆'.repeat(3 - n);
  let title, sub;
  if (r.mode === 'bossrush') {
    const diff = r.difficulty === 'hard' ? 'むずかしい' : 'ふつう';
    title = r.cleared ? `ボスラッシュ クリア！（${diff}）` : `ボスラッシュ失敗…（${diff}）`;
    sub = r.cleared ? `クリアタイム ${timeText(r.time)}　最高 ${timeText(rec.bossRushBest[r.difficulty])}` : `${r.defeated} / ${r.total}体まで倒した　（${r.failed ?? ''}）`;
  } else if (r.mode === 'survival') {
    title = `怪人サバイバル：第${r.wave}波まで到達！`;
    sub = `${timeText(r.time)}生き残った　最高 ${rec.survivalBestWave}波`;
  } else {
    title = r.cleared ? `「${r.name}」クリア！ ${stars(r.stars)}` : `「${r.name}」失敗…`;
    sub = `${r.progress}　${r.cleared ? `タイム ${timeText(r.time)}` : `（${r.failed ?? ''}）`}　記録 ${stars(rec.challengeStars[r.challengeId] ?? 0)}　星の合計 ${totalStars(store.save)}`;
  }
  $('res-title').textContent = title;
  $('res-sub').textContent = `${sub}　撃破 ${p.kills}`;
  const lines = [];
  if (got.best) lines.push('<b>記録更新！</b>');
  for (const u of got.unlocks) {
    const items = unlockedItems(data, u.key);
    lines.push(`解放：${escapeHtml(u.text)}${items.length ? ` → ${items.map(escapeHtml).join('・')}` : ''}`);
  }
  for (const t of got.titles) lines.push(`称号「${escapeHtml(t.name)}」を手に入れた`);
  $('res-solo').innerHTML = lines.join('<br>');
  $('res-solo').classList.toggle('hidden', !lines.length);
}
const escapeHtml = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function toLobby() {
  screen = 'lobby';
  if (document.pointerLockElement) document.exitPointerLock();
  input.state.active = false;
  hideScreens();
  hud.show(false);
  lobby.show(true);
}

// ── ボタン ──
$('resume-btn').addEventListener('click', () => input.start());
$('quit-btn').addEventListener('click', () => {
  if (online() && !isHost()) { leaveOnline(); return; }
  if (match) match.finish();
  if (!online()) toLobby();
});
$('again-btn').addEventListener('click', () => {
  if (online()) { stopGame(); showRoom(); }
  else startOffline(lastConfig);
});
$('lobby-btn').addEventListener('click', () => { if (online()) leaveOnline(); else { stopGame(); toLobby(); } });
renderer.domElement.addEventListener('click', () => { if (screen === 'play' && !input.state.active) input.start(); });
input.state.onActiveChange = (active) => {
  if (screen !== 'play') return;
  $('overlay').classList.toggle('hidden', active);
  $('pause-title').textContent = '一時停止';
  $('pause-sub').textContent = online() ? 'オンライン中は試合が止まらないので注意！' : (lastConfig?.mode === 'battle' ? 'NPCも止まっているぜ' : SOLO_LABEL[lastConfig?.mode] ? `${SOLO_LABEL[lastConfig.mode]}（タイムも止まっている）` : 'トレーニング中');
  $('quit-btn').textContent = online() ? (isHost() ? '試合を終わらせる（全員）' : '部屋を出る') : 'ロビーへ戻る';
  $('fallback-hint').classList.toggle('hidden', !(active && input.state.fallback));
};

// メインループ
const clock = new THREE.Clock();
function frame() {
  const dt = Math.min(clock.getDelta(), 0.05);
  if (screen === 'play') {
    if (clientView) clientView.update(dt, input);
    else if (match && (input.state.active || isHost())) match.step(dt, input);
  }
  const scene = clientView?.scene ?? match?.scene;
  if (scene) renderer.render(scene, camera);
  input.endFrame();
  requestAnimationFrame(frame);
}
frame();
