// ホスト側の試合通信：参加者の操作を受け取り、状態とできごとを送る
import { emptyPacket, mergePacket, consume, packShared, packPrivate, packInventory } from './protocol.js';

const FX_NAMES = ['ring', 'warn', 'slash', 'beam', 'pillar'];

export function createHostNet({ room, net, humans }) {
  // 参加者ごとの状態
  const peers = new Map(); // memberId -> { member, packet, outbox, invKey, fighter }
  for (const h of humans.slice(1)) {
    const member = room.members.find(m => m.id === h.id);
    if (member) peers.set(h.id, { member, packet: emptyPacket(), outbox: [], invKey: '', fighter: null });
  }
  let W = null, sendTimer = 0;
  const idx = (f) => W.fighters.indexOf(f);
  const all = (ev) => { for (const p of peers.values()) p.outbox.push(ev); };
  const toFighter = (f, ev) => { for (const p of peers.values()) if (p.fighter === f) p.outbox.push(ev); };

  room.onGame = (member, msg) => {
    const p = peers.get(member.id);
    if (!p) return;
    if (msg.t === 'in' && msg.p) mergePacket(p.packet, msg.p);
    else if (msg.t === 'ping') room.send(member.peerId, { t: 'pong', ts: msg.ts });
  };
  room.onLeave = (member) => {
    if (!peers.has(member.id)) return;
    peers.delete(member.id);
    W?.replaceWithBot(member.id);
  };

  return {
    // 技の見た目もクライアントで同じように出す
    wrapEffects(fx) {
      const w = { ...fx };
      for (const name of FX_NAMES) w[name] = (...args) => { fx[name](...args); all(['fx', name, ...args]); };
      w.crest = (target, color, life) => { fx.crest(target, color, life); all(['cr', idx(target), color, life]); };
      w.beast = (target, color, life) => { fx.beast(target, color, life); all(['bs', idx(target), color, life]); };
      w.henshin = (target, info) => { fx.henshin(target, info); all(['hs', idx(target), info]); }; // 演出は各自のパソコンで、その人の設定で
      return w;
    },
    attach(world) {
      W = world;
      W.netAnim = (f, k, a) => all(['an', idx(f), k, a ?? 0]);
      W.netAnimE = (e, k) => all(['ea', e.id, k]);
      W.netSky = (on) => all(['sky', on ? 1 : 0]);                                   // ボスの赤い空
      W.netBossWarn = (w) => all(w ? ['bw', Math.round(w.x), Math.round(w.z), w.name] : ['bw']); // ボスの出る場所
      W.netBreak = (idx) => all(['bb', idx]);                                        // 壊れた建物
      W.netSeal = (id, cooldown) => all(['seal', id, cooldown]);                      // 封印装置を使った
      W.netDropWarn = (w) => all(['dw', ...(w ? [w.x, w.z] : [])]);                   // 補給投下の場所
      W.netTell = (f, text) => toFighter(f, ['n', text]);
      W.netAnnounce = (text) => all(['n', text]);
      W.netFeed = (text) => all(['fd', text]);
      W.netItem = (kind, gi) => all(kind === 'add' ? ['ia', gi.id, Math.round(gi.pos.x * 100) / 100, Math.round(gi.pos.z * 100) / 100, gi.item] : ['id', gi.id]);
      W.netDamage = (owner, target, amount) => {
        for (const p of peers.values()) {
          if (p.fighter === owner || p.fighter === target) {
            p.outbox.push(['dm', Math.round(target.pos.x * 10) / 10, Math.round((target.pos.y + (target.height ?? 2) + 0.3) * 10) / 10, Math.round(target.pos.z * 10) / 10, Math.round(amount), p.fighter === target ? 1 : 0]);
          }
        }
      };
    },
    brainFor(h, f) {
      const p = peers.get(h.id);
      if (!p) return () => consume(emptyPacket());
      p.fighter = f;
      return () => consume(p.packet);
    },
    afterStep(world, dt) {
      sendTimer -= dt;
      if (sendTimer > 0) return;
      sendTimer = 1 / net.sendRate;
      const shared = packShared(world);
      for (const p of peers.values()) {
        const f = p.fighter;
        const msg = { t: 'tick', s: shared, m: f ? packPrivate(f, world) : null, e: p.outbox };
        if (f) {
          const inv = packInventory(f);
          const key = JSON.stringify(inv);
          if (key !== p.invKey) { p.invKey = key; msg.inv = inv; }
        }
        room.send(p.member.peerId, msg);
        p.outbox = [];
      }
    },
    onEnd(res) {
      room.broadcast({ t: 'end', res });
      room.started = false;
    }
  };
}
