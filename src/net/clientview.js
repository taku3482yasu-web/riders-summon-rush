// 参加者（クライアント）側の画面：ホストから届いた状態を表示し、自分の操作を送る
// 試合の計算はホストだけが行う（ずれやズルを防ぐため）
import * as THREE from 'three';
import { buildStage, areaAt, breakBox } from '../render/world.js';
import { createBossModel } from '../render/bossmodel.js';
import { createEffects } from '../render/effects.js';
import { createCharacter, riderLook, kaijinLook } from '../render/character.js';
import { createBar } from '../render/bars.js';
import { boxWithEdges } from '../render/toon.js';
import { createItems } from '../game/items.js';
import { deployMesh } from '../game/combat.js';
import { makeScene, setBossSky, applyWeather, updateLights } from '../game/match.js';
import { propMesh, sealPrompt } from '../game/gimmicks.js';
import { inRect } from '../render/world.js';
import { createAimMarker } from '../render/aimmarker.js';
import { cleanLook } from '../core/save.js';
import * as R from '../core/rules.js';
import { MODE_NAME, ENEMY_NAME, DEPLOY_NAME, FLAG, BOSS_FLAG, emptyPacket, accumulate } from './protocol.js';

const hex = (c) => (typeof c === 'string' ? parseInt(c.replace('#', ''), 16) : c);
const CLOTHES = [0x8d6e63, 0x5c6bc0, 0x26a69a, 0xec407a, 0xffa726, 0x78909c, 0x9ccc65, 0xab47bc];

export function createClientView({ data, start, myId, camera, hud, controller, room, net, onLeave }) {
  const balance = data.balance;
  const scene = makeScene();
  const stageData = data.stages.find(s => s.id === start.stageId) ?? data.stages[0];
  const stage = buildStage(stageData);
  scene.add(stage.group);
  const weather = (balance.weather ?? []).find(w => w.id === start.weatherId) ?? null;
  applyWeather(scene, stageData, weather, data.balance.lowQuality?.keepFogWeather);
  const sealReady = {};
  const aimMarker = createAimMarker(scene, balance);
  hud.setStage(stage);
  for (const g of stage.gates) g.ring.visible = g.core.visible = false;

  const effects = createEffects(scene, data);
  const V = {
    scene, stage, data, balance, camera, mode: 'battle', elapsed: 0, time: 0, weather,
    fighters: [], enemies: [], player: null, trainingKills: 0, effects, zone: null, bossWarn: null
  };
  V.items = createItems(V);
  V.gimmicks = { prompt: (f) => sealPrompt(stage.props, f, V.time, sealReady) };
  const itemMap = new Map();

  // ── キャラクター（ゴースト） ──
  function makeGhost(r) {
    const rider = r.kind === 'rider' ? data.riderById[r.riderId] : null;
    const kaijin = r.kind === 'kaijin' ? data.kaijinById[r.kaijinId] : null;
    const isMe = r.id === myId;
    const model = createCharacter({ body: rider ? r.clothes : hex(kaijin.color), accent: hex(rider ? rider.color : kaijin.accent) });
    // 見た目はホストが roster に入れた設定（直してから使う）
    const look = cleanLook(r.look, data, r.riderId, r.kaijinId);
    if (rider) model.setHuman(look.character, data.customize.character);
    scene.add(model.root);
    const bar = isMe ? null : createBar(1.1, r.name);
    if (bar) scene.add(bar.group);
    const g = {
      isFighter: true, id: r.id, name: r.name, kind: r.kind, rider, kaijin, isMe, human: r.human,
      pos: new THREE.Vector3(), tgt: null, facing: 0, tFacing: 0,
      mode: rider ? 'human' : 'kaijin', form: null, step: 1, alive: true, speedNow: 0, onGround: true,
      radius: 0.5, height: 2, model, bar, lookKey: '',
      hp: 100, maxHp: 100, armor: 0, armorMax: 1, shield: 0, gauge: 0, evolve: 0, action: null,
      cd: { s0: 0, s1: 0, s2: 0, special: 0, transform: 0, formChange: 0 },
      weapons: [null, null], wIdx: 0, capsules: [], cIdx: 0, supports: [], sIdx: 0,
      loadout: r.loadout, absorbSkill: null, reveal: false, stats: { kills: 0, rescued: 0, absorbed: 0 }, look
    };
    g.stage = () => kaijin?.stages[g.step - 1];
    g.transformed = () => g.mode === 'rider' || g.mode === 'kaijin';
    g.skillIds = () => (g.mode === 'rider' ? g.loadout.skills : g.mode === 'kaijin' ? R.kaijinSkills(kaijin, g.step) : []);
    g.specialId = () => (g.mode === 'rider' ? g.form?.special : g.mode === 'kaijin' ? g.absorbSkill : null);
    g.finisherId = () => (g.mode === 'rider' && g.form ? R.finisherFor(rider, g.form, g.loadout.finisher) : g.mode === 'kaijin' ? R.kaijinFinisherFor(kaijin, g.step, g.loadout.finisher) : null);
    g.weapon = () => g.weapons[g.wIdx];
    g.timedLeft = () => g.tl ?? 0; // 究極・完全体の残り秒数（自分だけ届く）
    g.hasBuff = (k) => (k === 'reveal' && g.reveal) || (k === 'stealth' && !!(g.flags & FLAG.stealth));
    g.chargeRatio = () => g.charge ?? 0;
    g.radarRange = () => g.radar ?? 0;
    g.flags = 0; g.blindLeft = 0;
    g.isBlind = () => g.blindLeft > 0;
    g.radarMult = () => (g.mode === 'kaijin' ? R.tribeSightMult(kaijin, V.weather, balance) : 1);
    g.isFrozen = () => !!(g.flags & FLAG.frozen);
    // viewer から見えないか（姿を消している・煙の中）。判定はホストと同じ
    g.hiddenFrom = (viewer) => {
      if (!viewer || viewer === g) return false;
      const d = Math.hypot(viewer.pos.x - g.pos.x, viewer.pos.z - g.pos.z);
      if ((g.flags & FLAG.stealth) && d > (balance.stealth?.visibleDistance ?? 4)) return true;
      if (g.mode === 'kaijin' && V.weather?.fog && d > V.weather.fog[1] * R.tribeSightMult(kaijin, V.weather, balance)) return true;
      return d > 4 && !!(g.flags & FLAG.smoke);
    };
    return g;
  }
  V.fighters = start.roster.map(makeGhost);
  const me = V.fighters.find(g => g.isMe);
  V.player = me;

  function syncLook(g) {
    const key = `${g.mode}|${g.form?.id ?? ''}|${g.step}`;
    if (key === g.lookKey) return;
    g.lookKey = key;
    const m = g.model;
    if (g.mode === 'rider' && g.form) m.setLook(riderLook(g.rider ?? data.riderById[g.riderId], g.form, g.look.rider));
    else if (g.mode === 'kaijin') m.setLook(kaijinLook(g.kaijin, g.stage(), { ...g.look.kaijin, pattern: g.loadout?.pattern ?? g.look.kaijin?.pattern }, data.customize));
    else if (g.mode === 'human') m.setLook({ mode: 'human', accentColor: hex(g.rider.color) });
    const s = g.mode === 'kaijin' ? g.stage().scale : 1;
    g.radius = 0.5 * s; g.height = 2 * s;
    m.root.visible = g.alive;
    if (g.bar) g.bar.group.visible = g.alive;
  }

  // ── 敵・一般人・弾・設置物 ──
  const enemyMap = new Map(), citizenMap = new Map(), projMap = new Map(), deployMap = new Map();
  const citizens = {
    list: [],
    nearest(x, z, r) {
      let best = null, bd = r;
      for (const c of this.list) { const d = Math.hypot(c.pos.x - x, c.pos.z - z); if (d < bd) { bd = d; best = c; } }
      return best;
    }
  };
  V.citizens = citizens;

  function makeEnemy(id, kind, x, y, z, extra = []) {
    const e = { id, kind, pos: new THREE.Vector3(x, y, z), tgt: { x, y, z }, facing: 0, hpR: 1, alive: true, radius: 0.5, height: 2, speed: 0 };
    if (kind === 'boss') {
      const def = data.enemies[extra[0]];
      e.def = def; e.name = def?.name ?? 'ボス'; e.isBoss = true;
      e.model = createBossModel(def);
      e.radius = def.radius ?? 3; e.height = def.height ?? 8;
    } else if (kind === 'boss_head') {
      const boss = enemyMap.get(extra[1]);
      e.headIdx = extra[0]; e.name = boss?.def?.heads?.[extra[0]]?.name ?? '頭'; e.height = 7; e.radius = 1.8;
    } else if (kind === 'drum' || kind === 'pushable') {
      e.mesh = propMesh(kind, extra[0] ?? 0);
      e.isProp = true; e.lift = e.mesh.userData.lift ?? 0;
      e.mesh.position.set(x, y + e.lift, z);
    } else if (kind === 'gaton' || kind === 'gate_knight') {
      const def = data.enemyById[kind];
      e.model = createCharacter({ body: hex(def.color), skin: hex(def.color), accent: 0xff1744 });
      e.model.setLook({ mode: 'kaijin', color: hex(def.color), accentColor: 0xff1744, hornsOn: kind === 'gate_knight', scale: def.scale });
      e.radius = 0.5 * def.scale; e.height = 2 * def.scale;
    } else if (kind === 'dummy') {
      e.model = createCharacter({ body: 0x9e9e9e, accent: 0xffffff });
    } else if (kind === 'box') {
      e.mesh = boxWithEdges(1.2, 1.2, 1.2, 0xffc107);
      e.mesh.position.set(x, 0.6, z);
      e.height = 1.3; e.radius = 0.8;
    } else if (kind === 'gate') {
      let best = null, bd = 1e9;
      for (const g of stage.gates) { const d = Math.hypot(g.x - x, g.z - z); if (d < bd) { bd = d; best = g; } }
      e.gate = best;
      if (best) best.ring.visible = best.core.visible = true;
      e.height = 6; e.radius = 2.4;
    }
    if (e.model) scene.add(e.model.root);
    if (e.mesh) scene.add(e.mesh);
    if (kind !== 'box' && kind !== 'boss' && !e.isProp) { e.bar = createBar(kind === 'boss_head' ? 1.8 : 1.1); scene.add(e.bar.group); }
    return e;
  }
  function removeEnemy(e) {
    if (e.model) scene.remove(e.model.root);
    if (e.mesh) scene.remove(e.mesh);
    if (e.bar) scene.remove(e.bar.group);
    if (e.gate) e.gate.ring.visible = e.gate.core.visible = false;
  }
  function makeCitizen(id, x, z) {
    const model = createCharacter({ body: CLOTHES[id % CLOTHES.length], hair: 0x3e2723, accent: 0xeeeeee, outline: false });
    model.root.scale.setScalar(0.85);
    scene.add(model.root);
    return { id, isCitizen: true, pos: new THREE.Vector3(x, 0, z), tgt: { x, z }, facing: 0, danger: false, model, speed: 0 };
  }

  // 安全エリア
  const zoneMesh = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 60, 64, 1, true),
    new THREE.MeshBasicMaterial({ color: 0x40c4ff, transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false }));
  zoneMesh.visible = false;
  scene.add(zoneMesh);
  const zoneState = { center: { x: 0, z: 0 }, radius: 150, next: null };
  V.zone = { state: zoneState, inside: (x, z, m = 0) => Math.hypot(x - zoneState.center.x, z - zoneState.center.z) <= zoneState.radius - m };

  let aliveCount = V.fighters.length;

  // ── 届いた状態を反映 ──
  function applyTick(msg) {
    const s = msg.s;
    V.elapsed = s.t;
    aliveCount = s.a;
    s.f.forEach((a, i) => {
      const g = V.fighters[i];
      if (!g) return;
      const [x, y, z, facing, mode, formIdx, step, ratio, speed, onGround, kills, flags = 0] = a;
      g.flags = flags;
      if (!g.tgt) g.pos.set(x, y, z);
      g.tgt = { x, y, z };
      g.tFacing = facing;
      g.mode = MODE_NAME[mode];
      g.alive = g.mode !== 'dead';
      g.form = formIdx >= 0 && g.rider ? g.rider.forms[formIdx] : null;
      g.step = step;
      g.speedNow = speed; g.onGround = !!onGround;
      g.stats.kills = kills;
      if (!g.isMe) {
        if (g.mode === 'rider') { g.armorMax = 100; g.armor = ratio * 100; } else { g.maxHp = 100; g.hp = ratio * 100; }
        g.ratio = ratio;
      }
      syncLook(g);
      if (!g.alive) { g.model.root.visible = false; if (g.bar) g.bar.group.visible = false; }
    });

    const seenE = new Set();
    for (const [id, code, x, y, z, facing, hpR, ...extra] of s.e) {
      seenE.add(id);
      let e = enemyMap.get(id);
      if (!e) { e = makeEnemy(id, ENEMY_NAME[code], x, y, z, extra); enemyMap.set(id, e); }
      e.tgt = { x, y, z }; e.facing = facing; e.hpR = hpR; e.hp = hpR; e.maxHp = 1;
      if (e.kind === 'boss') {
        const fl = extra[1] ?? 0;
        e.rage = !!(fl & BOSS_FLAG.rage); e.hidden = !!(fl & BOSS_FLAG.hidden); e.vulnerable = !!(fl & BOSS_FLAG.vulnerable);
        const heads = (e.def?.heads ?? []).map((h, i) => !!(fl & (BOSS_FLAG.head0 << i)));
        e.model.setState({ rage: e.rage, underground: e.hidden, stunned: !!(fl & BOSS_FLAG.stunned), heads: heads.length ? heads : null });
      }
    }
    for (const [id, e] of enemyMap) if (!seenE.has(id)) { removeEnemy(e); enemyMap.delete(id); }
    V.enemies = [...enemyMap.values()];

    const seenC = new Set();
    for (const [id, x, z, facing, danger] of s.c) {
      seenC.add(id);
      let c = citizenMap.get(id);
      if (!c) { c = makeCitizen(id, x, z); citizenMap.set(id, c); }
      c.tgt = { x, z }; c.facing = facing; c.danger = !!danger;
    }
    for (const [id, c] of citizenMap) if (!seenC.has(id)) { scene.remove(c.model.root); citizenMap.delete(id); }
    citizens.list = [...citizenMap.values()];

    const seenP = new Set();
    for (const [id, x, y, z, vx, vy, vz, grav, color, size] of s.p) {
      seenP.add(id);
      let p = projMap.get(id);
      if (!p) { p = { mesh: effects.bullet(color, size) }; projMap.set(id, p); }
      Object.assign(p, { x, y, z, vx, vy, vz, grav });
    }
    for (const [id, p] of projMap) if (!seenP.has(id)) { effects.remove(p.mesh); projMap.delete(id); }

    const seenD = new Set();
    for (const [id, code, x, y, z, facing, color, size = 1] of s.d) {
      seenD.add(id);
      let d = deployMap.get(id);
      if (!d) { d = deployMesh(DEPLOY_NAME[code], color, size); scene.add(d.g); deployMap.set(id, d); }
      d.g.position.set(x, y, z);
      d.g.rotation.y = facing;
    }
    for (const [id, d] of deployMap) if (!seenD.has(id)) { scene.remove(d.g); deployMap.delete(id); }

    if (s.z) {
      const [cx, cz, r, nr, nat] = s.z;
      zoneState.center.x = cx; zoneState.center.z = cz; zoneState.radius = r;
      zoneState.next = nr >= 0 ? { radius: nr, at: nat } : null;
      zoneMesh.visible = true;
      zoneMesh.position.set(cx, 30, cz);
      zoneMesh.scale.set(r, 1, r);
    }

    // 自分だけの状態
    const m = msg.m;
    if (m && me) {
      me.hp = m.hp; me.maxHp = m.mh; me.armor = m.ar; me.armorMax = Math.max(1, m.am); me.shield = m.sh;
      me.gauge = m.g; me.evolve = m.ev;
      me.action = m.ac ? { type: m.ac[0], t: m.ac[1], dur: m.ac[2] } : null;
      [me.cd.s0, me.cd.s1, me.cd.s2, me.cd.special, me.cd.transform, me.cd.formChange] = m.cd;
      me.absorbSkill = m.as; me.reveal = !!m.rv; me.blindLeft = m.bl ?? 0;
      me.charge = m.ch ?? 0; me.radar = m.rd ?? 0;
      me.tl = m.tl ?? 0; me.heldSuper = m.hs ? data.items.super : null;
      [me.stats.kills, me.stats.rescued, me.stats.absorbed] = m.st;
    }
    if (msg.inv && me) {
      me.weapons = msg.inv.w; me.wIdx = msg.inv.wi; me.capsules = msg.inv.c; me.cIdx = msg.inv.ci; me.supports = msg.inv.s; me.sIdx = msg.inv.si;
    }

    // できごと
    for (const ev of msg.e ?? []) {
      const [type, ...a] = ev;
      if (type === 'fx') { const [name, ...args] = a; effects[name]?.(...args); }
      else if (type === 'cr') { const g = V.fighters[a[0]]; if (g) effects.crest(g, a[1], a[2]); }
      else if (type === 'bs') { const g = V.fighters[a[0]]; if (g) effects.beast(g, a[1], a[2]); }
      else if (type === 'hs') { const g = V.fighters[a[0]]; if (g && a[1] && typeof a[1] === 'object') effects.henshin(g, a[1]); }
      else if (type === 'an') { const g = V.fighters[a[0]]; g?.model[a[1]]?.(a[2]); }
      else if (type === 'ea') enemyMap.get(a[0])?.model?.playAttack(a[1]);
      else if (type === 'ia') { const gi = V.items.drop(a[3], a[1], a[2]); gi.id = a[0]; itemMap.set(a[0], gi); }
      else if (type === 'id') { const gi = itemMap.get(a[0]); if (gi) { V.items.take(gi); itemMap.delete(a[0]); } }
      else if (type === 'n') hud.notice(a[0]);
      else if (type === 'sky') setBossSky(scene, !!a[0], balance.boss?.skyColor ?? '#b71c1c');
      else if (type === 'bw') V.bossWarn = a.length ? { x: a[0], z: a[1], name: a[2] } : null;
      else if (type === 'dw') V.dropWarn = a.length ? { x: a[0], z: a[1] } : null;
      else if (type === 'bb') { if (breakBox(stage, a[0])) hud.redrawMap?.(); }
      else if (type === 'seal') sealReady[a[0]] = V.time + a[1];
      else if (type === 'fd') hud.feed(a[0]);
      else if (type === 'dm') hud.damageNumber(new THREE.Vector3(a[0], a[1], a[2]), a[3], camera, !!a[4]);
    }
  }

  // ── 毎フレーム ──
  const packet = emptyPacket();
  let sendTimer = 0, spectate = null, lastArea = null, wasActive = false;
  const lerpAngle = (a, b, k) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;

  function update(dt, input) {
    V.time += dt;
    const k = Math.min(1, dt * 14);
    for (const g of V.fighters) {
      if (!g.tgt) continue;
      if (Math.hypot(g.tgt.x - g.pos.x, g.tgt.z - g.pos.z) > 8) g.pos.set(g.tgt.x, g.tgt.y, g.tgt.z);
      else { g.pos.x += (g.tgt.x - g.pos.x) * k; g.pos.y += (g.tgt.y - g.pos.y) * k; g.pos.z += (g.tgt.z - g.pos.z) * k; }
      g.facing = lerpAngle(g.facing, g.tFacing, k);
      g.model.root.position.copy(g.pos);
      g.model.root.rotation.y = g.facing;
      g.model.update(dt, g.speedNow, g.onGround);
      g.model.setTint?.(g.isFrozen() ? 0x2a5d7a : 0x000000);
      const hidden = g.hiddenFrom(me);
      if (!g.isMe && g.alive) g.model.root.visible = !hidden;
      if (g.bar) g.bar.group.visible = g.alive && !hidden;
      if (g.bar && g.alive && !hidden) {
        const color = g.mode === 'rider' ? 0x4fc3f7 : g.mode === 'kaijin' ? 0xef5350 : 0x66bb6a;
        g.bar.set(g.ratio ?? 1, color, g.pos.x, g.pos.y + g.height + 0.45, g.pos.z, camera);
      }
    }
    for (const e of enemyMap.values()) {
      const ox = e.pos.x, oz = e.pos.z;
      e.pos.x += (e.tgt.x - e.pos.x) * k; e.pos.y += (e.tgt.y - e.pos.y) * k; e.pos.z += (e.tgt.z - e.pos.z) * k;
      const sp = Math.hypot(e.pos.x - ox, e.pos.z - oz) / Math.max(dt, 1e-3);
      if (e.model) { e.model.root.position.copy(e.pos); e.model.root.rotation.y = e.facing; e.model.update(dt, sp, true); }
      if (e.mesh && e.isProp) e.mesh.position.set(e.pos.x, e.pos.y + e.lift, e.pos.z);
      else if (e.mesh) e.mesh.rotation.y += dt * 0.5;
      if (e.bar) e.bar.set(e.hpR, e.kind === 'gate' ? 0xd04dff : 0xff7043, e.pos.x, e.pos.y + e.height + 0.4, e.pos.z, camera);
    }
    for (const c of citizenMap.values()) {
      const ox = c.pos.x, oz = c.pos.z;
      c.pos.x += (c.tgt.x - c.pos.x) * k; c.pos.z += (c.tgt.z - c.pos.z) * k;
      const sp = Math.hypot(c.pos.x - ox, c.pos.z - oz) / Math.max(dt, 1e-3);
      c.model.root.position.copy(c.pos);
      c.model.root.rotation.y = c.facing;
      c.model.update(dt, sp, true);
      c.model.showMark(c.danger);
    }
    for (const p of projMap.values()) {
      p.x += p.vx * dt; p.z += p.vz * dt;
      if (p.grav) { p.vy -= 20 * dt; p.y += p.vy * dt; }
      p.mesh.position.set(p.x, p.y, p.z);
    }
    V.items.update(dt);
    effects.update(dt);
    for (const g of stage.gates) g.ring.rotation.z += dt * 0.8;

    // 操作を送る
    const active = input.state.active;
    if (active && me.alive) { const c = controller.control(dt, me); accumulate(packet, c); aimMarker.update(me, c, stage.boxes); }
    else { aimMarker.update(null); if (wasActive || !me.alive) { packet.mx = 0; packet.mz = 0; packet.h = 0; } }
    wasActive = active;
    sendTimer -= dt;
    if (sendTimer <= 0) {
      sendTimer = 1 / net.inputRate;
      room.send({ t: 'in', p: packet });
      packet.e = 0; packet.cs = -1;
    }

    // カメラ
    let view = me;
    if (me.alive) controller.updateCamera(dt, me, true);
    else {
      if (active) {
        controller.look();
        if (input.wasPressed('Space') || !spectate?.alive) {
          const alive = V.fighters.filter(f => f.alive);
          if (alive.length) spectate = alive[(alive.indexOf(spectate) + 1) % alive.length];
        }
        if (input.wasPressed('Enter')) onLeave();
      }
      if (spectate) { controller.updateCamera(dt, spectate, false); view = spectate; }
    }

    for (const s of stage.props?.seals ?? []) if (s.orb) s.orb.material.color.setHex((sealReady[s.id] ?? 0) > V.time ? 0x546e7a : 0x80deea);
    const dark = stage.darkRects.some(r => inRect(r, view.pos.x, view.pos.z)) ? 0.35 : 1; // 洞窟・地下通路の中は暗い
    if (dark !== scene.userData.lights.dark) updateLights(scene, dark);
    const area = areaAt(stage.areaRects, me.pos.x, me.pos.z);
    if (area && area.id !== lastArea && me.alive) { lastArea = area.id; hud.notice(area.name); }
    hud.update(dt, V, view, { area: area?.name, spectating: !me.alive, alive: aliveCount, online: true, firstPerson: !!controller.state?.firstPerson });
  }

  function dispose() {
    scene.traverse?.((o) => {
      o.geometry?.dispose?.();
      const m = o.material;
      if (Array.isArray(m)) m.forEach(x => x?.dispose?.()); else m?.dispose?.();
    });
  }

  return { scene, V, applyTick, update, dispose };
}
