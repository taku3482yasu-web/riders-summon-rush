// プレイヤーの移動・ジャンプ・カメラ・攻撃
import * as THREE from 'three';
import { groundHeightAt, resolveWalls, clampToMap } from '../core/physics.js';
import { createCharacter } from '../render/character.js';

export function createPlayer({ scene, camera, input, stage, balance, spawn }) {
  const model = createCharacter({ body: 0xe53935, accent: 0xffd54f });
  scene.add(model.root);

  const p = {
    pos: new THREE.Vector3(spawn.x, 0, spawn.z),
    velY: 0,
    onGround: true,
    facing: Math.PI,          // 体の向き（ラジアン）
    yaw: Math.PI, pitch: 0.25, // カメラの向き
    hp: balance.humanHp, maxHp: balance.humanHp,
    gauge: 0,
    firstPerson: false,
    attackCooldown: 0,
    combo: 0, comboTimer: 0,
    dead: false, respawnTimer: 0,
    speedNow: 0
  };

  const camTarget = new THREE.Vector3();
  const camPos = new THREE.Vector3();

  function update(dt, onAttack) {
    if (p.dead) {
      p.respawnTimer -= dt;
      model.root.visible = false;
      if (p.respawnTimer <= 0) respawn();
      updateCamera(dt);
      return;
    }

    // カメラの向き（マウス）
    p.yaw -= input.state.mouseDX * 0.0025;
    p.pitch = Math.max(-0.9, Math.min(1.1, p.pitch + input.state.mouseDY * 0.0022));
    if (input.wasPressed('KeyV')) p.firstPerson = !p.firstPerson;

    // 移動（カメラの向きを基準にする）
    let mx = 0, mz = 0;
    if (input.down('KeyW')) mz += 1;
    if (input.down('KeyS')) mz -= 1;
    if (input.down('KeyA')) mx += 1;
    if (input.down('KeyD')) mx -= 1;
    const moving = mx !== 0 || mz !== 0;
    const dash = input.down('ShiftLeft') || input.down('ShiftRight');
    const speed = balance.moveSpeed * (dash ? balance.dashMultiplier : 1);
    if (moving) {
      const len = Math.hypot(mx, mz);
      mx /= len; mz /= len;
      const sin = Math.sin(p.yaw), cos = Math.cos(p.yaw);
      const dx = (mz * sin + mx * cos) * speed * dt;
      const dz = (mz * cos - mx * sin) * speed * dt;
      p.pos.x += dx; p.pos.z += dz;
      const target = Math.atan2(dx, dz);
      let diff = target - p.facing;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      p.facing += diff * Math.min(1, dt * 14);
    }
    if (p.firstPerson) p.facing = p.yaw;
    p.speedNow = moving ? speed : 0;

    // 壁とマップの端
    resolveWalls(p.pos, p.pos.y, stage.boxes);
    clampToMap(p.pos, stage.halfW, stage.halfD);

    // ジャンプと重力
    const ground = groundHeightAt(p.pos.x, p.pos.z, p.pos.y, stage.boxes);
    if (p.onGround && input.wasPressed('Space')) { p.velY = balance.jumpSpeed; p.onGround = false; }
    p.velY -= balance.gravity * dt;
    p.pos.y += p.velY * dt;
    if (p.pos.y <= ground) { p.pos.y = ground; p.velY = 0; p.onGround = true; }
    else if (p.pos.y > ground + 0.05) p.onGround = false;

    // 攻撃：左クリックでパンチ→パンチ→キックの3段
    p.attackCooldown -= dt;
    p.comboTimer -= dt;
    if (p.comboTimer <= 0) p.combo = 0;
    if (input.state.attack && p.attackCooldown <= 0) {
      if (!p.firstPerson && moving === false) p.facing = p.yaw; // 止まっているときはカメラの向きに攻撃
      const kinds = ['punchR', 'punchL', 'kick'];
      const kind = kinds[p.combo % 3];
      model.playAttack(kind);
      const dmg = kind === 'kick' ? balance.comboFinisherDamage : balance.punchDamage;
      onAttack({ x: p.pos.x, z: p.pos.z, facing: p.facing, range: balance.punchRange, damage: dmg, knock: kind === 'kick' ? 4 : 1.2 });
      p.combo++;
      p.comboTimer = 0.8;
      p.attackCooldown = balance.punchCooldown;
    }

    // 必殺技ゲージ（フェーズ1では見た目だけ。時間でたまる）
    p.gauge = Math.min(100, p.gauge + balance.finisherGauge.perSecond * dt);

    // モデルに反映
    model.root.position.copy(p.pos);
    model.root.rotation.y = p.facing;
    model.root.visible = !p.firstPerson;
    model.update(dt, p.speedNow, p.onGround);
    updateCamera(dt);
  }

  function updateCamera(dt) {
    const headY = p.pos.y + 1.55;
    if (p.firstPerson) {
      camera.position.set(p.pos.x, headY, p.pos.z);
      const dir = new THREE.Vector3(Math.sin(p.yaw) * Math.cos(p.pitch), -Math.sin(p.pitch), Math.cos(p.yaw) * Math.cos(p.pitch));
      camera.lookAt(camera.position.clone().add(dir));
      return;
    }
    const dist = 6;
    camTarget.set(p.pos.x, headY, p.pos.z);
    camPos.set(
      p.pos.x - Math.sin(p.yaw) * Math.cos(p.pitch) * dist,
      headY + Math.sin(p.pitch) * dist + 0.4,
      p.pos.z - Math.cos(p.yaw) * Math.cos(p.pitch) * dist
    );
    camPos.y = Math.max(camPos.y, 0.4);
    camera.position.lerp(camPos, Math.min(1, dt * 12));
    camera.lookAt(camTarget);
  }

  function takeDamage(amount) {
    if (p.dead) return 0;
    p.hp = Math.max(0, p.hp - amount);
    p.gauge = Math.min(100, p.gauge + amount * balance.finisherGauge.taken);
    model.playHurt();
    if (p.hp <= 0) { p.dead = true; p.respawnTimer = balance.respawnSeconds; }
    return amount;
  }

  function respawn() {
    p.dead = false;
    p.hp = p.maxHp;
    p.pos.set(spawn.x, 0, spawn.z);
    p.velY = 0;
    model.root.visible = true;
  }

  return { state: p, update, updateCamera, takeDamage, model };
}
