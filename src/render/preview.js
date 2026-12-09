// キャラクリ画面のプレビュー（小さな3D。くるくる回る。変身演出も見られる）
import * as THREE from 'three';
import { createCharacter, riderLook, kaijinLook } from './character.js';
import { createEffects } from './effects.js';

export function createPreview(canvas, data) {
  let renderer = null;
  try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true }); } catch { renderer = null; }
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 1.4);
  sun.position.set(3, 6, 5);
  scene.add(sun);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(1.6, 32), new THREE.MeshBasicMaterial({ color: 0x24324d }));
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);
  const camera = new THREE.PerspectiveCamera(38, canvas.width / canvas.height, 0.1, 50);
  camera.position.set(0, 1.6, 6.2);
  camera.lookAt(0, 1.2, 0);
  const effects = createEffects(scene, data);
  const model = createCharacter({});
  scene.add(model.root);
  // 変身演出の対象（fighter と同じ形）
  const target = { pos: new THREE.Vector3(), facing: 0, model, look: null, rider: null, kaijin: null, alive: true };
  let state = { tab: 'human' }, spin = 0, playing = 0, after = null, running = false, last = 0;

  function applyLook() {
    const { look, tab } = state;
    target.look = look;
    const rider = data.riderById[state.riderId] ?? data.riders[0];
    target.rider = tab === 'kaijin' ? null : rider;
    target.kaijin = tab === 'kaijin' ? data.kaijinById[state.kaijinId] ?? data.kaijin[0] : null;
    model.setHuman(look.character, data.customize.character);
    if (tab === 'human') model.setLook({ mode: 'human', accentColor: parseInt(rider.color.slice(1), 16) });
    else if (tab === 'rider') model.setLook(riderLook(rider, rider.forms[0], look.rider));
    else { const k = target.kaijin; model.setLook(kaijinLook(k, k.stages[state.kaijinStep ?? 0] ?? k.stages[0], look.kaijin, data.customize)); }
    const s = model.root.scale.x;
    camera.position.set(0, 1.4 * s + 0.2, 3.6 + 2.6 * s);
    camera.lookAt(0, 1.1 * s, 0);
  }

  function frame(now) {
    if (!running) return;
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
    last = now;
    if (playing > 0) {
      playing -= dt;
      target.facing = 0;
      if (playing <= 0 && after) { const f = after; after = null; f(); }
    } else { spin += dt * 0.6; target.facing = Math.sin(spin) * 0.9; }
    model.root.rotation.y = target.facing;
    model.update(dt, 0, true);
    effects.update(dt);
    renderer?.render(scene, camera);
    requestAnimationFrame(frame);
  }

  return {
    // state：{ tab: 'human'|'rider'|'kaijin', look, riderId, kaijinId }
    show(next) { state = { ...state, ...next }; if (playing <= 0) applyLook(); },
    // 変身（ライダー）・進化（怪人）を流す
    play() {
      if (state.tab === 'kaijin') {
        state.kaijinStep = 0; applyLook();
        const dur = data.balance.evolveTime ?? 2;
        effects.henshin(target, { kind: 'evolve', dur });
        playing = dur;
        after = () => { state.kaijinStep = 1; applyLook(); };
      } else {
        const r = data.riderById[state.riderId] ?? data.riders[0];
        model.setLook({ mode: 'human', accentColor: parseInt(r.color.slice(1), 16) });
        const dur = data.balance.transformTime ?? 2.5;
        effects.henshin(target, { kind: 'transform', formId: r.forms[0].id, dur });
        playing = dur + 0.6;
        after = () => { state.tab = 'rider'; applyLook(); effects.henshin(target, { kind: 'finisher', dur: 1.6 }); };
        setTimeout(() => { if (playing > 0) model.setLook(riderLook(r, r.forms[0], state.look.rider)); }, dur * 1000 * 0.86);
      }
    },
    start() { if (!running && renderer) { running = true; last = performance.now(); requestAnimationFrame(frame); } },
    stop() { running = false; },
    ok: !!renderer
  };
}
