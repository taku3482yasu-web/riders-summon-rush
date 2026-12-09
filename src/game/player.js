// プレイヤーのキー入力 → ctrl に変換、カメラ（三人称・一人称・観戦）
import * as THREE from 'three';

// settings()：セーブのオプション（変身のときカメラを前に回すか）
export function createPlayerController({ camera, input, balance, settings = null }) {
  const s = { yaw: Math.PI, pitch: 0.25, firstPerson: false, lastF: -9, clock: 0 };
  const camTarget = new THREE.Vector3();
  const camPos = new THREE.Vector3();

  function control(dt, f) {
    s.clock += dt;
    s.yaw -= input.state.mouseDX * 0.0025;
    s.pitch = Math.max(-0.9, Math.min(1.1, s.pitch + input.state.mouseDY * 0.0022));
    if (input.wasPressed('KeyV')) s.firstPerson = !s.firstPerson;

    let mx = 0, mz = 0;
    if (input.down('KeyW')) mz += 1;
    if (input.down('KeyS')) mz -= 1;
    if (input.down('KeyA')) mx += 1;
    if (input.down('KeyD')) mx -= 1;
    const len = Math.hypot(mx, mz) || 1;
    mx /= len; mz /= len;
    const sin = Math.sin(s.yaw), cos = Math.cos(s.yaw);

    // F：1回で変身、すばやく2回で必殺技
    let transform = false, finisher = false;
    if (input.wasPressed('KeyF')) {
      if (s.clock - s.lastF < balance.finisherDoubleTap) { finisher = true; s.lastF = -9; }
      else { transform = true; s.lastF = s.clock; }
    }
    let capsuleSelect = -1;
    ['Digit1', 'Digit2', 'Digit3'].forEach((k, i) => { if (input.wasPressed(k)) capsuleSelect = i; });

    return {
      moveX: mz * sin + mx * cos,
      moveZ: mz * cos - mx * sin,
      faceYaw: s.yaw,
      aimPitch: s.pitch, // 投げる武器の距離（カメラの上下）
      lockFace: s.firstPerson,
      dash: input.down('ShiftLeft') || input.down('ShiftRight'),
      jump: input.wasPressed('Space'),
      jumpHeld: input.down('Space'), // 飛行中の上昇
      attack: input.state.attack || input.state.attackHeld,
      skill: [input.wasPressed('KeyQ'), input.wasPressed('KeyE'), input.wasPressed('KeyC')],
      special: input.wasPressed('KeyX'),
      finisher, transform,
      formChange: input.wasPressed('KeyR'),
      pickup: input.wasPressed('KeyG'),
      absorbHold: input.down('KeyG'),
      useSupport: input.wasPressed('KeyZ'),
      cycleSupport: input.wasPressed('Digit4'),
      weaponNext: input.state.wheel !== 0,
      capsuleSelect
    };
  }

  // target：見るキャラクター（自分、または観戦中の相手）
  function updateCamera(dt, target, mine = true) {
    // 変身・進化のあいだは、カメラが前に回り込む（自分の画面だけ。設定で切れる）
    const henshin = mine && target.alive && ['transform', 'formChange', 'evolve'].includes(target.action?.type) && (settings?.()?.transformCamera ?? true);
    if (henshin) {
      const sc = target.mode === 'kaijin' ? target.stage().scale : 1;
      const f = target.facing, d = 3.2 * sc;
      camPos.set(target.pos.x + Math.sin(f) * d, target.pos.y + 1.5 * sc, target.pos.z + Math.cos(f) * d);
      camTarget.set(target.pos.x, target.pos.y + 1.1 * sc, target.pos.z);
      camera.position.lerp(camPos, Math.min(1, dt * 6));
      camera.lookAt(camTarget);
      return;
    }
    const fp = s.firstPerson && mine && target.alive;
    if (mine && target.model) target.model.root.visible = target.alive && !fp;
    const headY = target.pos.y + 1.55 * (target.mode === 'kaijin' ? target.stage().scale : 1);
    if (fp) {
      camera.position.set(target.pos.x, headY, target.pos.z);
      const dir = new THREE.Vector3(Math.sin(s.yaw) * Math.cos(s.pitch), -Math.sin(s.pitch), Math.cos(s.yaw) * Math.cos(s.pitch));
      camera.lookAt(camera.position.clone().add(dir));
      return;
    }
    const dist = target.mode === 'kaijin' ? 6 + target.step : 6;
    camTarget.set(target.pos.x, headY, target.pos.z);
    camPos.set(
      target.pos.x - Math.sin(s.yaw) * Math.cos(s.pitch) * dist,
      headY + Math.sin(s.pitch) * dist + 0.4,
      target.pos.z - Math.cos(s.yaw) * Math.cos(s.pitch) * dist
    );
    camPos.y = Math.max(camPos.y, 0.4);
    camera.position.lerp(camPos, Math.min(1, dt * 12));
    camera.lookAt(camTarget);
  }

  // 観戦中もマウスで視点を回せる
  function look() {
    s.yaw -= input.state.mouseDX * 0.0025;
    s.pitch = Math.max(-0.9, Math.min(1.1, s.pitch + input.state.mouseDY * 0.0022));
  }

  function reset(yaw) { s.yaw = yaw; s.pitch = 0.25; s.lastF = -9; }

  return { state: s, control, updateCamera, look, reset };
}
