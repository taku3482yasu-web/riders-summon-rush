// トレーニング用のダミー（動かない・歩く・攻撃してくる）
import * as THREE from 'three';
import { createCharacter } from '../render/character.js';
import { inFrontArc, resolveWalls, groundHeightAt } from '../core/physics.js';

const KINDS = {
  still:   { name: '動かないダミー',     color: 0x9e9e9e },
  walk:    { name: '歩くダミー',         color: 0x8d6e63 },
  attack:  { name: '攻撃してくるダミー', color: 0x6a1b9a }
};

export function createTraining({ scene, stage, balance, hud }) {
  const dummies = [];
  let defeated = 0;

  const barGeo = new THREE.PlaneGeometry(1, 0.12);
  function makeBar() {
    const g = new THREE.Group();
    const bg = new THREE.Mesh(barGeo, new THREE.MeshBasicMaterial({ color: 0x222222, depthTest: false }));
    const fg = new THREE.Mesh(barGeo, new THREE.MeshBasicMaterial({ color: 0xff5252, depthTest: false }));
    fg.position.z = 0.001;
    bg.renderOrder = fg.renderOrder = 10;
    g.add(bg, fg);
    g.position.y = 2.3;
    return { g, fg };
  }

  function spawn(kind, x, z) {
    const model = createCharacter({ body: KINDS[kind].color, skin: 0xd7ccc8, hair: 0x424242, accent: 0x000000 });
    const bar = makeBar();
    model.root.add(bar.g);
    model.root.position.set(x, 0, z);
    scene.add(model.root);
    dummies.push({
      kind, model, bar, hp: balance.dummyHp, maxHp: balance.dummyHp,
      pos: model.root.position, home: new THREE.Vector3(x, 0, z),
      facing: 0, t: Math.random() * 10, knock: new THREE.Vector2(), attackTimer: balance.dummyAttackInterval, dead: 0
    });
  }

  // プレイヤーの近くに3種類を1体ずつ出す
  function spawnSet(px, pz, facing) {
    const fx = Math.sin(facing), fz = Math.cos(facing);
    const rx = -fz, rz = fx;
    spawn('still', px + fx * 5, pz + fz * 5);
    spawn('walk', px + fx * 7 + rx * 4, pz + fz * 7 + rz * 4);
    spawn('attack', px + fx * 7 - rx * 4, pz + fz * 7 - rz * 4);
    hud.notice('練習用ダミーを出した');
  }

  // プレイヤーの攻撃を当てる
  function hit(attack, camera) {
    let any = false;
    for (const d of dummies) {
      if (d.dead) continue;
      if (!inFrontArc(attack.x, attack.z, attack.facing, d.pos.x, d.pos.z, attack.range + 0.4)) continue;
      d.hp = Math.max(0, d.hp - attack.damage);
      d.model.playHurt();
      d.knock.set(Math.sin(attack.facing), Math.cos(attack.facing)).multiplyScalar(attack.knock);
      hud.damageNumber(d.pos.clone().setY(d.pos.y + 2), attack.damage, camera, false);
      any = true;
      if (d.hp <= 0) { d.dead = 1.2; defeated++; hud.setStatus(`ダミー撃破 ${defeated}`); }
    }
    return any;
  }

  function update(dt, player, camera) {
    for (let i = dummies.length - 1; i >= 0; i--) {
      const d = dummies[i];
      // 倒れる演出のあと、元の場所に復活
      if (d.dead > 0) {
        d.dead -= dt;
        d.model.root.rotation.x = Math.min(Math.PI / 2, d.model.root.rotation.x + dt * 5);
        if (d.dead <= 0) {
          d.dead = 0; d.hp = d.maxHp; d.model.root.rotation.x = 0;
          d.pos.copy(d.home);
        }
        continue;
      }
      d.t += dt;
      let speed = 0;
      if (d.kind === 'walk') {
        const tx = d.home.x + Math.sin(d.t * 0.6) * 6;
        const dx = tx - d.pos.x;
        d.pos.x += Math.sign(dx) * Math.min(Math.abs(dx), 2.5 * dt);
        d.facing = dx >= 0 ? Math.PI / 2 : -Math.PI / 2;
        speed = 2.5;
      } else if (d.kind === 'attack') {
        const ps = player.state;
        const dx = ps.pos.x - d.pos.x, dz = ps.pos.z - d.pos.z;
        const dist = Math.hypot(dx, dz);
        d.facing = Math.atan2(dx, dz);
        if (!ps.dead && dist < 12 && dist > 1.4) {
          d.pos.x += (dx / dist) * 3 * dt; d.pos.z += (dz / dist) * 3 * dt; speed = 3;
        }
        d.attackTimer -= dt;
        if (!ps.dead && dist < 1.8 && d.attackTimer <= 0) {
          d.attackTimer = balance.dummyAttackInterval;
          d.model.playAttack('punchR');
          const dmg = player.takeDamage(balance.dummyAttackDamage);
          hud.damageNumber(ps.pos.clone().setY(ps.pos.y + 2), dmg, camera, true);
        }
      }
      // ノックバック
      if (d.knock.lengthSq() > 0.001) {
        d.pos.x += d.knock.x * dt * 6; d.pos.z += d.knock.y * dt * 6;
        d.knock.multiplyScalar(Math.max(0, 1 - dt * 8));
      }
      resolveWalls(d.pos, d.pos.y, stage.boxes);
      d.pos.y = groundHeightAt(d.pos.x, d.pos.z, d.pos.y, stage.boxes);
      d.model.root.rotation.y = d.facing;
      d.model.update(dt, speed, true);
      // HPバーはカメラの方を向ける
      d.bar.fg.scale.x = Math.max(0.001, d.hp / d.maxHp);
      d.bar.fg.position.x = -(1 - d.hp / d.maxHp) / 2;
      d.bar.g.quaternion.copy(camera.quaternion);
      d.bar.g.quaternion.premultiply(d.model.root.quaternion.clone().invert());
    }
  }

  function clear() {
    for (const d of dummies) scene.remove(d.model.root);
    dummies.length = 0;
  }

  return { spawnSet, hit, update, clear, get list() { return dummies; } };
}
