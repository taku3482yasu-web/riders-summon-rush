// デフォルメのトゥーン調キャラクター（簡単な形の仮モデル）
// setLook で「生身」「ライダー（フォームの色・強化の鎧）」「怪人（角・大きさ）」に見た目を切り替える
import * as THREE from 'three';
import { toon, withOutline } from './toon.js';

export function createCharacter({ body = 0x3949ab, skin = 0xffd7b5, hair = 0x3e2723, accent = 0xffffff, outline = true } = {}) {
  const ol = (m) => (outline ? withOutline(m) : m);
  const root = new THREE.Group();
  const rig = new THREE.Group();
  root.add(rig);

  const bodyMat = toon(body), legMat = toon(0x37474f), skinMat = toon(skin), hairMat = toon(hair);
  const accentMat = new THREE.MeshBasicMaterial({ color: accent });

  const torso = ol(new THREE.Mesh(new THREE.CapsuleGeometry(0.32, 0.45, 4, 10), bodyMat));
  torso.position.y = 0.95;
  rig.add(torso);

  const headPivot = new THREE.Group();
  headPivot.position.y = 1.55;
  rig.add(headPivot);
  const head = ol(new THREE.Mesh(new THREE.SphereGeometry(0.38, 16, 12), skinMat));
  headPivot.add(head);
  const hairMesh = ol(new THREE.Mesh(new THREE.SphereGeometry(0.4, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), hairMat));
  hairMesh.position.y = 0.04;
  headPivot.add(hairMesh);
  const eyes = new THREE.Group();
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x111111 });
  for (const s of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), eyeMat);
    eye.position.set(s * 0.13, 0, 0.34);
    eye.scale.y = 1.5;
    eyes.add(eye);
  }
  headPivot.add(eyes);

  // ライダーのマスク（ヘルメットと光る目）
  const helmet = new THREE.Group();
  const helmMat = toon(body);
  helmet.add(ol(new THREE.Mesh(new THREE.SphereGeometry(0.42, 16, 12), helmMat)));
  const visorMat = new THREE.MeshBasicMaterial({ color: accent });
  for (const s of [-1, 1]) {
    const v = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.1, 0.06), visorMat);
    v.position.set(s * 0.14, 0.03, 0.39);
    v.rotation.z = s * -0.25;
    helmet.add(v);
  }
  const antenna = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.35, 6), visorMat);
  antenna.position.set(0, 0.45, 0.12);
  antenna.rotation.x = 0.4;
  helmet.add(antenna);
  helmet.visible = false;
  headPivot.add(helmet);

  // 怪人の角
  const horns = new THREE.Group();
  const hornMat = toon(0xfff3e0);
  for (const s of [-1, 1]) {
    const h = ol(new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.4, 8), hornMat));
    h.position.set(s * 0.2, 0.38, 0.05);
    h.rotation.z = s * -0.35;
    horns.add(h);
  }
  horns.visible = false;
  headPivot.add(horns);

  const limb = (len, mat) => {
    const pivot = new THREE.Group();
    const m = ol(new THREE.Mesh(new THREE.CapsuleGeometry(0.11, len, 3, 8), mat));
    m.position.y = -len / 2 - 0.05;
    pivot.add(m);
    return pivot;
  };
  const armL = limb(0.4, bodyMat), armR = limb(0.4, bodyMat);
  armL.position.set(-0.42, 1.25, 0); armR.position.set(0.42, 1.25, 0);
  const legL = limb(0.4, legMat), legR = limb(0.4, legMat);
  legL.position.set(-0.17, 0.62, 0); legR.position.set(0.17, 0.62, 0);
  rig.add(armL, armR, legL, legR);

  // 強化フォームの肩鎧
  const shoulders = new THREE.Group();
  const shoulderMat = toon(accent);
  for (const s of [-1, 1]) {
    const sh = ol(new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 8, 0, Math.PI * 2, 0, Math.PI / 2), shoulderMat));
    sh.position.set(s * 0.44, 1.3, 0);
    shoulders.add(sh);
  }
  shoulders.visible = false;
  rig.add(shoulders);

  // 胸の紋（ベルトの色）
  const badge = new THREE.Mesh(new THREE.CircleGeometry(0.1, 12), accentMat);
  badge.position.set(0, 1.05, 0.33);
  rig.add(badge);
  // ベルト
  const belt = new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.05, 6, 20), toon(0x263238));
  belt.rotation.x = Math.PI / 2;
  belt.position.y = 0.72;
  rig.add(belt);

  // 頭の上の「！」
  const mark = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.45, 4), new THREE.MeshBasicMaterial({ color: 0xffeb3b }));
  mark.rotation.x = Math.PI;
  mark.position.y = 2.4;
  mark.visible = false;
  root.add(mark);

  const anim = { walk: 0, attack: 0, attackKind: 'punchR', hurt: 0, pose: 0, tint: 0 };

  function setLook({ mode = 'human', color, accentColor, armor = false, scale = 1, hornsOn = false }) {
    const isRider = mode === 'rider';
    helmet.visible = isRider;
    hairMesh.visible = eyes.visible = !isRider;
    horns.visible = hornsOn;
    shoulders.visible = isRider && armor;
    if (color !== undefined) { bodyMat.color.set(color); helmMat.color.set(color); if (isRider || mode === 'kaijin') legMat.color.set(color).multiplyScalar(0.55); }
    else { bodyMat.color.set(body); legMat.color.set(0x37474f); }
    if (accentColor !== undefined) { accentMat.color.set(accentColor); visorMat.color.set(accentColor); shoulderMat.color.set(accentColor); }
    if (mode === 'kaijin') skinMat.color.set(color ?? skin); else skinMat.color.set(skin);
    root.scale.setScalar(scale);
  }

  function update(dt, speed, onGround) {
    anim.walk += dt * (2 + speed * 1.6);
    const swing = Math.min(speed / 6, 1.3) * 0.8 * Math.sin(anim.walk);
    legL.rotation.x = onGround ? swing : -0.6;
    legR.rotation.x = onGround ? -swing : 0.3;
    armL.rotation.x = -swing * 0.8;
    armR.rotation.x = swing * 0.8;
    armL.rotation.z = armR.rotation.z = 0;
    rig.position.y = onGround ? Math.abs(Math.sin(anim.walk)) * 0.05 * Math.min(speed / 6, 1) : 0;

    if (anim.pose > 0) { // 変身ポーズ（腕を斜めに構える）
      anim.pose = Math.max(0, anim.pose - dt);
      armR.rotation.x = -2.2; armR.rotation.z = -0.6;
      armL.rotation.x = -0.4; armL.rotation.z = 0.5;
      legL.rotation.x = legR.rotation.x = 0;
    }
    if (anim.attack > 0) {
      anim.attack = Math.max(0, anim.attack - dt);
      const t = 1 - anim.attack / 0.25;
      const k = Math.sin(Math.min(t, 1) * Math.PI);
      if (anim.attackKind === 'punchR') { armR.rotation.x = -1.6 * k; rig.rotation.y = -0.3 * k; }
      else if (anim.attackKind === 'punchL') { armL.rotation.x = -1.6 * k; rig.rotation.y = 0.3 * k; }
      else if (anim.attackKind === 'swing') { armR.rotation.x = -2.4 + 2.4 * t; rig.rotation.y = -0.6 + 1.2 * t; }
      else { legR.rotation.x = -1.7 * k; rig.rotation.x = -0.15 * k; }
    } else { rig.rotation.y = 0; rig.rotation.x = 0; }

    if (anim.hurt > 0) {
      anim.hurt = Math.max(0, anim.hurt - dt);
      bodyMat.emissive.setHex(anim.hurt > 0 ? 0x661111 : anim.tint);
    }
  }

  return {
    root, update, setLook, headPivot,
    playAttack(kind) { anim.attack = 0.25; anim.attackKind = kind; },
    playHurt() { anim.hurt = 0.2; bodyMat.emissive.setHex(0x661111); },
    playPose(t) { anim.pose = t; },
    // 凍っているときなどの色（emissive）。ダメージの赤い点滅が終わるとこの色に戻る
    setTint(c) {
      if (c === anim.tint) return;
      anim.tint = c;
      if (anim.hurt <= 0) { bodyMat.emissive.setHex(c); helmMat.emissive.setHex(c); }
    },
    showMark(v) { mark.visible = v; if (v) mark.rotation.y += 0.1; }
  };
}
