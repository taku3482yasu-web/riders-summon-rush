// オンラインの部屋（PeerJS）：ホストが部屋を作り、参加者は部屋コードでつなぐ
// 試合中のメッセージは onGame で受け取る（ホスト：操作、クライアント：状態）

import { cleanLook } from '../core/save.js';

let peerLib = null;
async function loadPeer(url) {
  if (window.Peer) return window.Peer;
  if (!peerLib) {
    peerLib = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = url;
      s.onload = () => (window.Peer ? resolve(window.Peer) : reject(new Error('PeerJS を読み込めなかった')));
      s.onerror = () => reject(new Error('PeerJS を読み込めなかった（ネットにつながっているか確認）'));
      document.head.appendChild(s);
    });
  }
  return peerLib;
}

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const makeCode = () => Array.from({ length: 5 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');
const errorText = (err) => ({
  'peer-unavailable': '部屋が見つからない（コードを確かめて）',
  'network': 'ネットワークにつながらない',
  'server-error': '接続サーバーにつながらない',
  'browser-incompatible': 'このブラウザはオンライン対戦に対応していない'
}[err?.type] ?? (err?.message || String(err)));

// ── ホスト ──
export async function hostRoom({ net, profile, settings, onChange, onError }) {
  const Peer = await loadPeer(net.peerjsUrl);
  let peer, code;
  for (let tries = 0; tries < 4; tries++) {
    code = makeCode();
    try {
      peer = await new Promise((resolve, reject) => {
        const p = new Peer(net.peerPrefix + code, { config: { iceServers: net.iceServers } });
        p.on('open', () => resolve(p));
        p.on('error', (e) => { p.destroy(); reject(e); });
      });
      break;
    } catch (e) {
      if (e?.type !== 'unavailable-id' || tries === 3) throw new Error(errorText(e));
    }
  }

  const room = {
    role: 'host', code, peer, settings: { ...settings }, started: false,
    members: [{ id: 'p0', peerId: null, profile, host: true }],
    conns: new Map(), onGame: null, onLeave: null
  };
  let nextId = 1;
  const send = (conn, msg) => { try { if (conn.open) conn.send(msg); } catch (e) { /* 切れた相手は無視 */ } };
  room.send = (peerId, msg) => { const c = room.conns.get(peerId); if (c) send(c, msg); };
  room.broadcast = (msg) => { for (const c of room.conns.values()) send(c, msg); };
  const publish = () => {
    const info = { t: 'room', code, settings: room.settings, members: room.members.map(m => ({ id: m.id, profile: m.profile, host: !!m.host })) };
    room.broadcast(info);
    onChange?.(room);
  };
  room.publish = publish;

  peer.on('connection', (conn) => {
    conn.on('open', () => {
      conn.on('data', (msg) => {
        if (!msg || typeof msg !== 'object') return;
        const member = room.members.find(m => m.peerId === conn.peer);
        if (msg.t === 'hello') {
          if (room.started) { send(conn, { t: 'refuse', reason: '試合中なので入れない。終わるまで待ってね' }); return; }
          if (room.members.length >= net.maxHumans) { send(conn, { t: 'refuse', reason: '部屋がいっぱい' }); return; }
          if (member) return;
          const m = { id: 'h' + nextId++, peerId: conn.peer, profile: cleanProfile(msg.profile) };
          room.members.push(m);
          room.conns.set(conn.peer, conn);
          send(conn, { t: 'welcome', id: m.id });
          publish();
        } else if (msg.t === 'profile' && member && !room.started) {
          member.profile = cleanProfile(msg.profile);
          publish();
        } else if (member) {
          room.onGame?.(member, msg);
        }
      });
    });
    conn.on('close', () => leave(conn.peer));
    conn.on('error', () => leave(conn.peer));
  });
  peer.on('error', (e) => onError?.(errorText(e)));

  function leave(peerId) {
    const i = room.members.findIndex(m => m.peerId === peerId);
    if (i < 0) return;
    const [m] = room.members.splice(i, 1);
    room.conns.delete(peerId);
    room.onLeave?.(m);
    if (!room.started) publish();
  }

  room.setProfile = (p) => { room.members[0].profile = p; publish(); };
  room.setSettings = (s) => { Object.assign(room.settings, s); publish(); };
  room.close = () => { room.broadcast({ t: 'closed' }); setTimeout(() => peer.destroy(), 200); };
  publish();
  return room;
}

// ── 参加者 ──
export async function joinRoom({ net, code, profile, onChange, onMessage, onError, onClosed }) {
  const Peer = await loadPeer(net.peerjsUrl);
  const peer = await new Promise((resolve, reject) => {
    const p = new Peer({ config: { iceServers: net.iceServers } });
    p.on('open', () => resolve(p));
    p.on('error', (e) => reject(new Error(errorText(e))));
  });
  const room = { role: 'client', code: code.toUpperCase(), peer, id: null, members: [], settings: {}, conn: null };
  const conn = peer.connect(net.peerPrefix + room.code, { reliable: true, serialization: 'json' });
  room.conn = conn;
  let closed = false;
  const closeOnce = (why) => { if (!closed) { closed = true; onClosed?.(why); } };

  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('部屋につながらない（コードを確かめるか、TURN の設定が必要かも）')), 12000);
    peer.on('error', (e) => { clearTimeout(timer); reject(new Error(errorText(e))); });
    conn.on('open', () => { clearTimeout(timer); resolve(); });
  });
  peer.on('error', (e) => onError?.(errorText(e)));
  conn.on('close', () => closeOnce('ホストとの通信が切れた'));
  conn.on('data', (msg) => {
    if (!msg || typeof msg !== 'object') return;
    if (msg.t === 'welcome') room.id = msg.id;
    else if (msg.t === 'room') { room.members = msg.members; room.settings = msg.settings; onChange?.(room); }
    else if (msg.t === 'refuse') { onError?.(msg.reason); closeOnce(msg.reason); }
    else if (msg.t === 'closed') closeOnce('ホストが部屋を閉じた');
    else onMessage?.(msg);
  });
  room.send = (msg) => { try { if (conn.open) conn.send(msg); } catch (e) { /* 無視 */ } };
  room.setProfile = (p) => room.send({ t: 'profile', profile: p });
  room.close = () => { closed = true; try { conn.close(); } catch (e) { /* 無視 */ } setTimeout(() => peer.destroy(), 200); };
  room.send({ t: 'hello', profile });
  return room;
}

// 届いたプロフィールは形を整えてから使う
function cleanProfile(p = {}) {
  const str = (v, n) => String(v ?? '').slice(0, n);
  // 見た目（look）は大きすぎなければそのまま持っておき、試合の前に fixProfile で中身を直す
  let look = null;
  try { look = p.look && typeof p.look === 'object' && JSON.stringify(p.look).length < 4000 ? JSON.parse(JSON.stringify(p.look)) : null; } catch { look = null; }
  return {
    look,
    name: str(p.name, 10), side: p.side === 'kaijin' ? 'kaijin' : 'rider',
    riderId: str(p.riderId, 30), kaijinId: str(p.kaijinId, 30),
    skills: Array.isArray(p.skills) ? p.skills.slice(0, 3).map(s => str(s, 40)) : [],
    finisher: str(p.finisher, 40), kaijinFinisher: str(p.kaijinFinisher, 40), kaijinPattern: str(p.kaijinPattern, 20)
  };
}

// 試合で使えるプロフィールか（データにないIDは初期値に直す）
export function fixProfile(data, p) {
  const out = { ...p };
  const r = data.riderById[out.riderId] ?? data.riders[0];
  out.riderId = r.id;
  if (out.skills.length !== 3 || !out.skills.every(s => r.skills.includes(s))) out.skills = [...r.defaultSkills];
  if (!r.finishers.includes(out.finisher)) out.finisher = r.defaultFinisher;
  const k = data.kaijinById[out.kaijinId] ?? data.kaijin[0];
  out.kaijinId = k.id;
  if (!k.finishers.some(f => f.base === out.kaijinFinisher)) out.kaijinFinisher = k.defaultFinisher;
  if (!data.customize?.kaijin?.patterns?.some(p => p.id === out.kaijinPattern)) out.kaijinPattern = 'none';
  out.look = cleanLook(out.look, data, out.riderId, out.kaijinId); // 文字は20文字まで、色は #rrggbb だけ
  return out;
}
