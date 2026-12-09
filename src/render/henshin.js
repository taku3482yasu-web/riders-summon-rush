// 変身演出（設計書「変身演出の流れ」）。見た目だけなので、オンラインでも各自のパソコンで同じものを再現する
//  1 カプセルを入れる → 待機音  2 ポーズ・変身時の決め台詞  3 レバーを押し込む → 変身音
//  4 カプセルが展開、召喚獣の影  5 クレストが選んだ出方で現れる  6 体に重なり、エフェクトと一緒に鎧を装着  7 マスクの目が光って完了
// 強化フォーム（装着武器）は武器が飛んできて合体、究極は召喚獣の全身が重なる。怪人の進化は3種、必殺技は決め台詞
// target：{ pos, facing, model, look, rider, kaijin }。look はキャラクリの設定（save.lookOf）
import * as THREE from 'three';
import { textSprite } from './textsprite.js';

const hex = (c) => (typeof c === 'string' ? parseInt(c.replace('#', ''), 16) : c);
const basic = (color, opacity = 1) => new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity, side: THREE.DoubleSide, depthWrite: false });
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const span = (k, a, b) => clamp01((k - a) / (b - a)); // k が a→b の間で 0→1

// クレストの画像（ブラウザのときだけ。同じ画像は1回だけ読む）
const texCache = {};
function crestTexture(src) {
  if (!src || typeof document === 'undefined') return null;
  if (!texCache[src]) { const t = new THREE.TextureLoader().load(src); t.colorSpace = THREE.SRGBColorSpace; texCache[src] = t; }
  return texCache[src];
}

// opts.sound(kind, id)：音を鳴らす（4-10 でつなぐ。今は何もしない）
export function createHenshin(scene, data, opts = {}) {
  const list = [];
  const sound = (kind, id) => opts.sound?.(kind, id);

  function crestMesh(riderId, color, size = 1.1) {
    const g = new THREE.Group();
    const tex = crestTexture(data.customize?.crests?.[riderId]);
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(size * 2, size * 2), tex
      ? new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, side: THREE.DoubleSide, color: 0xffffff })
      : basic(color, 0.45));
    const ring = new THREE.Mesh(new THREE.TorusGeometry(size, 0.06, 8, 40), basic(color));
    g.add(plate, ring);
    g.userData.ring = ring;
    return g;
  }

  // ── エフェクト（光の輪・粒子・羽根・花びら・稲妻・煙）──
  function burst(kind, target, color, accent) {
    const g = new THREE.Group();
    const parts = [];
    const n = kind === 'ring' ? 3 : kind === 'lightning' ? 6 : 18;
    for (let i = 0; i < n; i++) {
      let m;
      if (kind === 'ring') m = new THREE.Mesh(new THREE.TorusGeometry(0.8, 0.05, 6, 32), basic(i % 2 ? accent : color, 0.9));
      else if (kind === 'particles') m = new THREE.Mesh(new THREE.OctahedronGeometry(0.08), basic(i % 2 ? accent : color));
      else if (kind === 'feathers') m = new THREE.Mesh(new THREE.PlaneGeometry(0.12, 0.35), basic(i % 3 ? 0xffffff : color, 0.9));
      else if (kind === 'petals') m = new THREE.Mesh(new THREE.CircleGeometry(0.1, 5), basic(i % 2 ? 0xf8bbd0 : 0xf48fb1, 0.9));
      else if (kind === 'lightning') m = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.2, 0.06), basic(0xfff59d));
      else m = new THREE.Mesh(new THREE.SphereGeometry(0.35, 8, 6), basic(0x9e9e9e, 0.45)); // 煙
      const a = (i / n) * Math.PI * 2;
      m.userData = { a, r: 0.3 + Math.random() * 0.3, y: Math.random() * 2, spin: Math.random() * 6, h: i };
      g.add(m); parts.push(m);
    }
    return {
      g,
      update(k) { // k：0→1
        g.position.set(target.pos.x, target.pos.y, target.pos.z);
        for (const m of parts) {
          const u = m.userData;
          if (kind === 'ring') { m.rotation.x = Math.PI / 2; m.position.y = 0.2 + ((k * 2 + u.h / 3) % 1) * 2; m.scale.setScalar(1 + k * 0.3); }
          else if (kind === 'lightning') { m.visible = Math.random() < 0.5; m.position.set(Math.sin(u.a) * 1.2, 1.1, Math.cos(u.a) * 1.2); m.rotation.z = (Math.random() - 0.5) * 0.6; }
          else if (kind === 'smoke') { const r = 0.6 + k * 1.6; m.position.set(Math.sin(u.a) * r, 0.3 + u.y * 0.4, Math.cos(u.a) * r); m.scale.setScalar(1 + k * 1.5); m.material.opacity = 0.45 * (1 - k); }
          else { // 粒子・羽根・花びら：体のまわりを回りながら上がる
            const r = u.r + 0.6 + (1 - k) * 0.6, a = u.a + k * 4;
            m.position.set(Math.sin(a) * r, u.y * 0.5 + k * 1.5 - (kind === 'particles' ? 0 : k * 1.2), Math.cos(a) * r);
            m.rotation.set(u.spin * k, a, u.spin * k * 0.5);
          }
        }
      }
    };
  }

  // 召喚獣の影・全身（大きな半透明の形）
  function beastShape(color, opacity) {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.IcosahedronGeometry(1.4, 1), basic(color, opacity));
    body.scale.set(1, 1.4, 0.8); body.position.y = 1.6;
    const head = new THREE.Mesh(new THREE.OctahedronGeometry(0.7), basic(color, opacity));
    head.position.y = 3.6;
    const wl = new THREE.Mesh(new THREE.ConeGeometry(1.2, 3.4, 3), basic(color, opacity * 0.8));
    wl.position.set(1.7, 2.2, 0); wl.rotation.z = -1.1;
    const wr = wl.clone(); wr.position.x = -1.7; wr.rotation.z = 1.1;
    g.add(body, head, wl, wr);
    return g;
  }

  // 頭の上の文字
  function line(target, text, color, from, to) {
    const sp = textSprite(text, { color });
    return sp && { sp, from, to, update(k) { sp.visible = k >= from && k <= to; sp.position.set(target.pos.x, target.pos.y + 2.9 + span(k, from, from + 0.1) * 0.2, target.pos.z); } };
  }

  // ── 演出を始める ──
  function play(target, info) {
    if (!target?.model) return;
    const look = target.look ?? {};
    const rs = look.rider ?? {}, ks = look.kaijin ?? {};
    const form = info.formId && target.rider ? target.rider.forms.find(x => x.id === info.formId) : null;
    const color = hex(form?.look?.color ?? target.rider?.color ?? ks.colors?.[0] ?? target.kaijin?.color ?? '#ffffff');
    const accent = hex(rs.accent?.[0] ?? form?.look?.accent ?? ks.colors?.[1] ?? target.kaijin?.accent ?? '#ffffff');
    const dur = info.dur ?? 2.5;
    const seq = { target, t: 0, dur, objs: [], steps: [], done: false, fired: {} };
    const addObj = (o) => { if (o) { scene.add(o); seq.objs.push(o); } return o; };
    const once = (key, k, at, fn) => { if (k >= at && !seq.fired[key]) { seq.fired[key] = true; fn(); } };
    const fx = (k, a, b, obj, fn) => { obj.visible = k >= a && k <= b; if (obj.visible) fn(span(k, a, b)); };

    if (info.kind === 'transform' || info.kind === 'formChange' || info.kind === 'ultimate') {
      const full = info.kind === 'transform';
      const P = full ? { cap: [0, 0.15], pose: [0, 0.55], lever: 0.4, shadow: [0.42, 0.56], crest: [0.5, 0.86], fx: [0.72, 1], eyes: 0.95 }
        : { cap: [0, 0.15], pose: [0, 0.35], lever: 0.15, shadow: [0.2, 0.4], crest: [0.25, 0.8], fx: [0.55, 1], eyes: 0.92 };
      if (full) {
        sound('standby', rs.standbySound);
        target.model.playPose?.(dur * P.pose[1], rs.pose ?? 'classic');
      }
      // 1 カプセル（手からベルトへ）
      const cap = addObj(new THREE.Mesh(new THREE.CapsuleGeometry(0.08, 0.18, 3, 8), basic(color)));
      // 2 決め台詞（変身のときだけ）
      const ln = full && rs.henshinLine ? line(target, rs.henshinLine, '#fff59d', 0.05, 0.7) : null;
      if (ln) addObj(ln.sp);
      // 強化フォーム（装着武器）：武器が遠くから飛んできて合体
      const weapon = info.armament ? addObj(new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.3, 0.3), basic(accent))) : null;
      // 4 召喚獣の影（究極は全身が重なる）
      const shadow = addObj(beastShape(info.kind === 'ultimate' ? accent : 0x000000, info.kind === 'ultimate' ? 0.35 : 0.3));
      // 5 クレスト
      const crest = addObj(crestMesh(target.rider?.id, accent));
      // 6 エフェクト
      const b = burst(rs.effect ?? 'ring', target, color, accent);
      addObj(b.g);
      seq.update = (k) => {
        const { pos, facing } = target;
        const fx0 = Math.sin(facing), fz0 = Math.cos(facing);
        fx(k, P.cap[0], P.cap[1], cap, (u) => cap.position.set(pos.x + fx0 * (0.6 - u * 0.3) + Math.cos(facing) * 0.3 * (1 - u), pos.y + 1.2 - u * 0.5, pos.z + fz0 * (0.6 - u * 0.3)));
        ln?.update(k);
        once('lever', k, P.lever, () => { sound('henshin', rs.henshinSound); target.model.playAttack?.('punchR'); });
        if (weapon) fx(k, 0, P.crest[0] + 0.1, weapon, (u) => { const d = 8 * (1 - u); weapon.position.set(pos.x - fx0 * d, pos.y + 1.2 + d * 0.4, pos.z - fz0 * d); weapon.rotation.z = u * 12; });
        fx(k, P.shadow[0], info.kind === 'ultimate' ? P.fx[1] : P.shadow[1], shadow, (u) => {
          shadow.position.set(pos.x - fx0 * (1.2 - u), pos.y, pos.z - fz0 * (1.2 - u));
          shadow.rotation.y = facing;
          const s = info.kind === 'ultimate' ? 1.4 - u * 0.9 : 1.2;
          shadow.scale.setScalar(s);
          shadow.children.forEach(c => { c.material.opacity = (info.kind === 'ultimate' ? 0.35 : 0.35) * Math.sin(u * Math.PI); });
        });
        fx(k, P.crest[0], P.crest[1], crest, (u) => {
          const style = rs.crest ?? 'front';
          // front：前に出てから体へ、back：背中から前へ抜ける、drop：頭上から落ちてくる
          const d = style === 'front' ? 1.6 * (1 - span(u, 0.5, 1)) : style === 'back' ? -1.6 + 1.6 * span(u, 0.2, 1) : 0;
          const y = style === 'drop' ? 1.2 + 4 * (1 - span(u, 0, 0.7)) : 1.2;
          crest.position.set(pos.x + fx0 * d, pos.y + y, pos.z + fz0 * d);
          crest.rotation.y = facing;
          crest.userData.ring.rotation.z += 0.12;
          crest.scale.setScalar(u < 0.15 ? u / 0.15 : 1 - span(u, 0.85, 1) * 0.5);
        });
        fx(k, P.fx[0], P.fx[1], b.g, (u) => b.update(u));
        once('eyes', k, P.eyes, () => target.model.flashEyes?.(0.6));
      };
    } else if (info.kind === 'evolve' || info.kind === 'perfect') {
      // 怪人の進化：コアが光って破裂・繭に包まれる・闇に溶ける
      const style = info.kind === 'perfect' ? 'coreBurst' : ks.evolveEffect ?? 'coreBurst';
      const ln = ks.henshinLine ? line(target, ks.henshinLine, '#ff8a80', 0.05, 0.6) : null;
      if (ln) addObj(ln.sp);
      const accentC = accent;
      const core = addObj(new THREE.Mesh(new THREE.SphereGeometry(0.3, 14, 10), basic(accentC, 0.9)));
      const cocoon = addObj(new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), basic(0xf5f5f5, 0.85)));
      const dark = addObj(new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), basic(0x120018, 0.8)));
      const b = burst(style === 'darkMelt' ? 'smoke' : 'particles', target, color, accentC);
      addObj(b.g);
      seq.update = (k) => {
        const { pos } = target;
        const s = target.model.root.scale.x;
        ln?.update(k);
        core.visible = style === 'coreBurst' && k < 0.8;
        if (core.visible) { core.position.set(pos.x, pos.y + 1.1 * s, pos.z); core.scale.setScalar(1 + span(k, 0, 0.8) * 3 * s + Math.sin(k * 40) * 0.1); }
        cocoon.visible = style === 'cocoon' && k > 0.05 && k < 0.85;
        if (cocoon.visible) { cocoon.position.set(pos.x, pos.y + 1 * s, pos.z); cocoon.scale.set(0.9 * s, 1.3 * s * span(k, 0.05, 0.25), 0.9 * s); cocoon.material.opacity = 0.85 * (1 - span(k, 0.7, 0.85)); }
        dark.visible = style === 'darkMelt' && k < 0.9;
        if (dark.visible) { dark.position.set(pos.x, pos.y + 1 * s, pos.z); const g = span(k, 0, 0.4); dark.scale.setScalar((0.3 + g) * 1.4 * s); dark.material.opacity = 0.8 * (1 - span(k, 0.6, 0.9)); target.model.root.visible = !(k > 0.3 && k < 0.7) || target.alive === false; }
        b.g.visible = k > 0.7;
        if (b.g.visible) b.update(span(k, 0.7, 1));
        once('burst', k, 0.8, () => { sound('se', 'evolve'); });
        once('end', k, 0.99, () => { target.model.root.visible = target.alive !== false; });
      };
    } else if (info.kind === 'finisher') {
      const text = target.rider ? rs.finisherLine : ks.finisherLine;
      const ln = text ? line(target, text, '#ffffff', 0, 0.95) : null;
      if (ln) addObj(ln.sp);
      const voices = data.customize?.rider?.voices ?? [];
      if (voices.length) sound('voice', voices[Math.floor(Math.random() * voices.length)].id);
      seq.update = (k) => ln?.update(k);
    } else return;
    list.push(seq);
    seq.update(0);
  }

  function end(seq) { for (const o of seq.objs) scene.remove(o); seq.done = true; }

  function update(dt) {
    for (let i = list.length - 1; i >= 0; i--) {
      const s = list[i];
      s.t += dt;
      const k = Math.min(1, s.t / s.dur);
      if (s.target.alive === false && s.target.model) { end(s); list.splice(i, 1); continue; }
      s.update(k);
      if (k >= 1) { end(s); list.splice(i, 1); }
    }
  }
  function clear() { for (const s of list) end(s); list.length = 0; }
  return { play, update, clear, get active() { return list.length; } };
}
