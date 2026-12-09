// デフォルメのトゥーン調キャラクター（簡単な形の仮モデル）
import * as THREE from 'three';
import { toon, withOutline } from './toon.js';

export function createCharacter({ body = 0x3949ab, skin = 0xffd7b5, hair = 0x3e2723, accent = 0xffffff } = {}) {
  const root = new THREE.Group();
  const rig = new THREE.Group(); // 体全体（向きや傾きをつける）
  root.add(rig);

  const torso = withOutline(new THREE.Mesh(new THREE.CapsuleGeometry(0.32, 0.45, 4, 10), toon(body)));
  torso.position.y = 0.95;
  rig.add(torso);

  const headPivot = new THREE.Group();
  headPivot.position.y = 1.55;
  rig.add(headPivot);
  const head = withOutline(new THREE.Mesh(new THREE.SphereGeometry(0.38, 16, 12), toon(skin)));
  headPivot.add(head);
  const hairMesh = withOutline(new THREE.Mesh(new THREE.SphereGeometry(0.4, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), toon(hair)));
  hairMesh.position.y = 0.04;
  headPivot.add(hairMesh);
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x111111 });
  for (const s of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), eyeMat);
    eye.position.set(s * 0.13, 0.0, 0.34);
    eye.scale.y = 1.5;
    headPivot.add(eye);
  }

  const limb = (len, color) => {
    const pivot = new THREE.Group();
    const m = withOutline(new THREE.Mesh(new THREE.CapsuleGeometry(0.11, len, 3, 8), toon(color)));
    m.position.y = -len / 2 - 0.05;
    pivot.add(m);
    return pivot;
  };
  const armL = limb(0.4, body), armR = limb(0.4, body);
  armL.position.set(-0.42, 1.25, 0); armR.position.set(0.42, 1.25, 0);
  const legL = limb(0.4, 0x37474f), legR = limb(0.4, 0x37474f);
  legL.position.set(-0.17, 0.62, 0); legR.position.set(0.17, 0.62, 0);
  rig.add(armL, armR, legL, legR);

  // 胸の差し色（あとで変身の色に使う）
  const badge = new THREE.Mesh(new THREE.CircleGeometry(0.1, 12), new THREE.MeshBasicMaterial({ color: accent }));
  badge.position.set(0, 1.05, 0.33);
  rig.add(badge);

  const anim = { walk: 0, attack: 0, attackKind: 'punchR', hurt: 0 };

  function update(dt, speed, onGround) {
    // 歩き・走り
    anim.walk += dt * (2 + speed * 1.6);
    const swing = Math.min(speed / 6, 1.3) * 0.8 * Math.sin(anim.walk);
    legL.rotation.x = onGround ? swing : -0.6;
    legR.rotation.x = onGround ? -swing : 0.3;
    armL.rotation.x = -swing * 0.8;
    armR.rotation.x = swing * 0.8;
    armL.rotation.z = armR.rotation.z = 0;
    rig.position.y = onGround ? Math.abs(Math.sin(anim.walk)) * 0.05 * Math.min(speed / 6, 1) : 0;

    // 攻撃（攻撃中は腕・脚を上書き）
    if (anim.attack > 0) {
      anim.attack = Math.max(0, anim.attack - dt);
      const t = 1 - anim.attack / 0.25; // 0→1
      const k = Math.sin(Math.min(t, 1) * Math.PI);
      if (anim.attackKind === 'punchR') { armR.rotation.x = -1.6 * k; rig.rotation.y = -0.3 * k; }
      else if (anim.attackKind === 'punchL') { armL.rotation.x = -1.6 * k; rig.rotation.y = 0.3 * k; }
      else { legR.rotation.x = -1.7 * k; rig.rotation.x = -0.15 * k; }
    } else {
      rig.rotation.y = 0; rig.rotation.x = 0;
    }

    // ダメージを受けたときの赤い点滅
    if (anim.hurt > 0) {
      anim.hurt = Math.max(0, anim.hurt - dt);
      torso.material.emissive?.setHex(anim.hurt > 0 ? 0x661111 : 0x000000);
    }
  }

  function playAttack(kind) { anim.attack = 0.25; anim.attackKind = kind; }
  function playHurt() { anim.hurt = 0.2; torso.material.emissive?.setHex(0x661111); }

  return { root, update, playAttack, playHurt, headPivot };
}
