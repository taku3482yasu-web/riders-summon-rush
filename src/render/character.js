// デフォルメのトゥーン調キャラクター（簡単な形の仮モデル）
// setLook で「生身」「ライダー（フォームの色・強化の鎧）」「怪人（角・大きさ）」に見た目を切り替える
import * as THREE from 'three';
import { toon, withOutline } from './toon.js';

// ── ライダーごとの頭の飾り（召喚獣のシルエットで誰か分かるように。ここだけライダーのIDで分ける）──
// part(geo, mat, [x,y,z], [rx,ry,rz]) で頭（ヘルメット）に部品を足す。m.helm＝本体の色、m.visor＝差し色
const cone = (r, h, seg = 8) => new THREE.ConeGeometry(r, h, seg);
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const HELMET_STYLES = {
  homura(part, m) { // 火竜：後ろへ流れる2本角と、頭のひれ
    for (const s of [-1, 1]) part(cone(0.07, 0.5), m.visor, [s * 0.2, 0.32, -0.12], [-1.0, 0, s * -0.3]);
    part(box(0.04, 0.22, 0.4), m.helm, [0, 0.42, -0.02], [0.3, 0, 0]);
  },
  raiden(part, m) { // 雷鳥：稲妻形の2本のアンテナ
    for (const s of [-1, 1]) {
      part(box(0.05, 0.3, 0.05), m.visor, [s * 0.16, 0.5, 0.1], [0.2, 0, s * -0.5]);
      part(box(0.05, 0.25, 0.05), m.visor, [s * 0.3, 0.7, 0.13], [0.2, 0, s * 0.6]);
    }
  },
  hyourou(part, m) { // 白狼：立った耳と、前に出た口元
    for (const s of [-1, 1]) part(cone(0.1, 0.3, 4), m.helm, [s * 0.22, 0.42, -0.02], [0, 0, s * -0.25]);
    part(box(0.26, 0.14, 0.2), m.helm, [0, -0.12, 0.38], [0, 0, 0]);
  },
  shippuu(part, m) { // 大鷲：くちばしと、後ろの羽根飾り
    part(cone(0.1, 0.3, 6), m.visor, [0, -0.02, 0.5], [Math.PI / 2, 0, 0]);
    for (let i = -1; i <= 1; i++) part(box(0.04, 0.4, 0.12), m.helm, [i * 0.1, 0.38, -0.25], [-0.8, 0, i * -0.3]);
  },
  tekki(part, m) { // 機甲カブト：前に突き出た大きな角
    part(cone(0.1, 0.6, 6), m.visor, [0, 0.38, 0.32], [0.9, 0, 0]);
    part(box(0.5, 0.08, 0.3), m.helm, [0, 0.3, 0.05], [0, 0, 0]);
  },
  oboro(part, m) { // 黒狐：細長い耳と、目元の帯
    for (const s of [-1, 1]) part(cone(0.07, 0.45, 4), m.helm, [s * 0.18, 0.5, -0.04], [0, 0, s * -0.15]);
    part(box(0.7, 0.07, 0.1), m.visor, [0, 0.12, 0.36], [0, 0, 0]);
  },
  soumei(part, m) { // 歌う鯨：頭の上の背びれと、丸い目
    part(box(0.05, 0.3, 0.4), m.helm, [0, 0.45, -0.1], [-0.4, 0, 0]);
    for (const s of [-1, 1]) part(new THREE.CircleGeometry(0.09, 12), m.visor, [s * 0.15, 0.03, 0.41], [0, 0, 0]);
  },
  gouga(part, m) { // 獅子：丸い耳と、太いあご
    for (const s of [-1, 1]) part(new THREE.SphereGeometry(0.09, 8, 6), m.helm, [s * 0.3, 0.32, 0], [0, 0, 0]);
    part(box(0.36, 0.12, 0.2), m.helm, [0, -0.2, 0.32], [0, 0, 0]);
  },
  seiun(part, m) { // 流星の天馬：額の1本角と星
    part(cone(0.05, 0.45, 6), m.visor, [0, 0.42, 0.3], [0.6, 0, 0]);
    part(new THREE.OctahedronGeometry(0.08), m.visor, [0, 0.62, -0.1], [0, 0, 0]);
  },
  kokumei(part, m) { // 環の大蛇：頭の後ろに広がるフード
    part(new THREE.SphereGeometry(0.5, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), m.helm, [0, 0, -0.18], [-Math.PI / 2, 0, 0], [1, 1.2, 0.35]);
  }
};

// 変身ポーズ（t：始まってからの秒）
const WHITE = new THREE.Color(0xffffff);
const POSES = {
  classic(t, p) { p.armR.rotation.set(-2.2, 0, -0.6); p.armL.rotation.set(-0.4, 0, 0.5); p.legL.rotation.x = p.legR.rotation.x = 0; },  // 腕を斜めに構える
  cool(t, p) { p.armR.rotation.set(-0.9, 0, 0.5); p.armL.rotation.set(0.1, 0, 0.1); p.headPivot.rotation.x = 0.15; p.legL.rotation.x = 0.2; p.legR.rotation.x = -0.1; }, // 片手でレバー
  bold(t, p) { const k = Math.min(1, t / 0.5); p.armR.rotation.set(-3 * k, 0, -0.4); p.armL.rotation.set(-3 * k, 0, 0.4); p.rig.rotation.x = -0.15 * k; p.legL.rotation.x = 0.4; p.legR.rotation.x = -0.4; }, // 大きく振りかぶる
  calm(t, p) { p.armR.rotation.set(-1.3, 0, 0.9); p.armL.rotation.set(-1.3, 0, -0.9); p.headPivot.rotation.x = 0.35; p.legL.rotation.x = p.legR.rotation.x = 0; }, // 目を閉じて構える
  tricky(t, p) { p.rig.rotation.y = Math.min(t, 0.8) * Math.PI * 2.5; p.armR.rotation.set(-1.4, 0, -1.4); p.armL.rotation.set(-1.4, 0, 1.4); p.legL.rotation.x = 0.3; } // 回転しながら
};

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
  const beltMat = toon(0x263238);
  const belt = new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.05, 6, 20), beltMat);
  belt.rotation.x = Math.PI / 2;
  belt.position.y = 0.72;
  rig.add(belt);

  // 頭の上の「！」
  const mark = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.45, 4), new THREE.MeshBasicMaterial({ color: 0xffeb3b }));
  mark.rotation.x = Math.PI;
  mark.position.y = 2.4;
  mark.visible = false;
  root.add(mark);

  const anim = { walk: 0, attack: 0, attackKind: 'punchR', hurt: 0, pose: 0, poseStyle: 'classic', poseT: 0, flash: 0, tint: 0 };

  // ── 生身のキャラクリ（体型・顔・目・髪型・服・靴・アクセサリー）。生身のときだけ見える部品 ──
  const humanHead = new THREE.Group(), humanBody = new THREE.Group();
  headPivot.add(humanHead); rig.add(humanBody);
  const limbParts = []; // 手足につける部品（靴・すね・袖）
  const shoeMat = toon(0xffffff), accMat = toon(0xe53935), topMat2 = toon(0xffffff);
  const armMeshes = [armL.children[0], armR.children[0]];
  let human = null, humanKey = '';
  const cheekMat = new THREE.MeshBasicMaterial({ color: 0xff8a80 });
  function setHuman(c, C) {
    human = c;
    const key = JSON.stringify(c);
    if (key === humanKey) return;
    humanKey = key;
    for (const g of [humanHead, humanBody]) g.clear();
    for (const p of limbParts) p.parent?.remove(p);
    limbParts.length = 0;
    const add = (parent, geo, mat, p, r = [0, 0, 0], s) => {
      const m = ol(new THREE.Mesh(geo, mat));
      m.position.set(...p); m.rotation.set(...r);
      if (s) m.scale.set(...s);
      parent.add(m);
      return m;
    };
    const limb = (pivot, geo, mat, y, extra = {}) => { const m = add(pivot, geo, mat, [extra.x ?? 0, y, extra.z ?? 0], extra.r ?? [0, 0, 0]); limbParts.push(m); return m; };
    // 体型・顔
    const b = C?.body?.find(x => x.id === c.body)?.scale ?? [1, 1, 1];
    human.scale = b;
    head.scale.set(...({ face_02: [0.95, 1.1, 0.95], face_03: [1.08, 0.95, 1.02], face_04: [0.9, 1.05, 0.92], face_05: [1.08, 1, 1] }[c.face] ?? [1, 1, 1]));
    const plain = (parent, geo, mat, p) => { const m = new THREE.Mesh(geo, mat); m.position.set(...p); parent.add(m); return m; };
    if (c.face === 'face_05') for (const s of [-1, 1]) plain(humanHead, new THREE.CircleGeometry(0.06, 10), cheekMat, [s * 0.22, -0.1, 0.33]);
    if (c.face === 'face_06') for (const s of [-1, 1]) add(humanHead, box(0.14, 0.03, 0.03), hairMat, [s * 0.13, 0.11, 0.36], [0, 0, s * 0.3]);
    // 目
    eyes.children.forEach((e, i) => {
      const s = i ? 1 : -1;
      e.rotation.z = c.eyes === 'eyes_02' ? s * 0.4 : c.eyes === 'eyes_03' ? s * -0.4 : 0;
      e.scale.set(...({ eyes_04: [1.5, 2, 1], eyes_05: [1.4, 0.5, 1], eyes_06: [1.4, 1.9, 1] }[c.eyes] ?? [1, 1.5, 1]));
    });
    if (c.eyes === 'eyes_06') for (const s of [-1, 1]) plain(humanHead, new THREE.SphereGeometry(0.022, 6, 4), new THREE.MeshBasicMaterial({ color: 0xffffff }), [s * 0.13 + 0.02, 0.04, 0.39]);
    // 髪型
    hairMesh.visible = c.hair !== 'hair_05';
    hairMesh.position.set(0, c.hair === 'hair_07' ? 0.02 : 0.04, c.hair === 'hair_07' ? -0.05 : 0);
    if (c.hair === 'hair_02') for (let i = 0; i < 7; i++) { const a = (i / 7) * Math.PI * 2; add(humanHead, cone(0.09, 0.3, 5), hairMat, [Math.sin(a) * 0.22, 0.38, Math.cos(a) * 0.18 - 0.05], [Math.cos(a) * 0.6, 0, -Math.sin(a) * 0.6]); }
    if (c.hair === 'hair_03') add(humanHead, box(0.6, 0.14, 0.12), hairMat, [0, 0.22, 0.3]);
    if (c.hair === 'hair_04') { add(humanHead, new THREE.SphereGeometry(0.12, 8, 6), hairMat, [0, 0.15, -0.4]); add(humanHead, new THREE.CylinderGeometry(0.08, 0.04, 0.5, 8), hairMat, [0, -0.15, -0.45], [0.2, 0, 0]); }
    if (c.hair === 'hair_05') add(humanHead, new THREE.SphereGeometry(0.44, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.7), hairMat, [0, 0.02, -0.03], [-0.15, 0, 0]);
    if (c.hair === 'hair_06') add(humanHead, box(0.62, 0.9, 0.14), hairMat, [0, -0.2, -0.33]);
    if (c.hair === 'hair_08') add(humanHead, new THREE.SphereGeometry(0.15, 10, 8), hairMat, [0, 0.42, -0.18]);
    // 上の服（T シャツは袖が短いので腕は肌の色）
    topMat2.color.set(c.top === 'top_04' ? 0xffd54f : 0xffffff);
    if (c.top === 'top_02') add(humanBody, new THREE.TorusGeometry(0.22, 0.08, 6, 14), bodyMat, [0, 1.38, -0.2], [1.2, 0, 0]);
    if (c.top === 'top_03') { add(humanBody, box(0.1, 0.6, 0.04), topMat2, [0, 0.98, 0.32]); for (const s of [-1, 1]) add(humanBody, box(0.06, 0.55, 0.05), bodyMat, [s * 0.09, 0.98, 0.33], [0, 0, s * 0.05]); }
    if (c.top === 'top_04') { add(humanBody, new THREE.CylinderGeometry(0.2, 0.24, 0.14, 12), bodyMat, [0, 1.38, 0]); for (let i = 0; i < 4; i++) add(humanBody, new THREE.SphereGeometry(0.03, 6, 4), topMat2, [0, 1.2 - i * 0.14, 0.33]); }
    if (c.top === 'top_05') for (const s of [-1, 1]) add(humanBody, box(0.06, 0.7, 0.06), topMat2, [s * 0.3, 0.98, 0.1]);
    if (c.top === 'top_06') { for (const s of [-1, 1]) add(humanBody, box(0.06, 0.45, 0.04), topMat2, [s * 0.08, 1.12, 0.32], [0, 0, s * 0.35]); add(humanBody, new THREE.CylinderGeometry(0.35, 0.35, 0.14, 14), accMat, [0, 0.78, 0]); }
    human.armSkin = c.top === 'top_01';
    // 下の服・靴
    for (const leg of [legL, legR]) {
      if (c.bottom === 'bottom_02' || c.bottom === 'bottom_04') limb(leg, new THREE.CapsuleGeometry(0.1, 0.22, 3, 8), skinMat, -0.36);
      if (c.bottom === 'bottom_03') limb(leg, box(0.08, 0.14, 0.12), legMat, -0.2, { x: leg === legL ? -0.1 : 0.1 });
      const shoe = c.shoes === 'shoes_03' ? box(0.16, 0.1, 0.3) : c.shoes === 'shoes_04' ? box(0.15, 0.05, 0.3) : c.shoes === 'shoes_02' ? box(0.17, 0.22, 0.3) : box(0.17, 0.12, 0.3);
      limb(leg, shoe, c.shoes === 'shoes_03' ? toon(0xa1887f) : shoeMat, c.shoes === 'shoes_02' ? -0.53 : -0.6, { z: 0.05 });
    }
    if (c.bottom === 'bottom_04') add(humanBody, new THREE.ConeGeometry(0.45, 0.45, 14, 1, true), legMat, [0, 0.62, 0]);
    // アクセサリー
    if (c.accessory === 'acc_02') { add(humanHead, new THREE.SphereGeometry(0.42, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.45), accMat, [0, 0.08, 0]); add(humanHead, new THREE.CylinderGeometry(0.28, 0.28, 0.03, 14), accMat, [0, 0.2, 0.28], [0.25, 0, 0]); }
    if (c.accessory === 'acc_03') { add(humanHead, new THREE.TorusGeometry(0.4, 0.035, 6, 20), accMat, [0, 0.2, 0], [Math.PI / 2 - 0.2, 0, 0]); for (const s of [-1, 1]) add(humanHead, new THREE.CylinderGeometry(0.08, 0.08, 0.06, 12), new THREE.MeshBasicMaterial({ color: 0x80deea }), [s * 0.13, 0.25, 0.36], [Math.PI / 2 - 0.3, 0, 0]); }
    if (c.accessory === 'acc_04') { add(humanBody, new THREE.TorusGeometry(0.25, 0.08, 6, 14), accMat, [0, 1.38, 0], [Math.PI / 2, 0, 0]); add(humanBody, box(0.12, 0.4, 0.05), accMat, [0.12, 1.15, 0.3]); }
    if (c.accessory === 'acc_05') { for (const s of [-1, 1]) add(humanHead, new THREE.TorusGeometry(0.08, 0.015, 4, 14), accMat, [s * 0.13, 0, 0.39]); add(humanHead, box(0.1, 0.015, 0.015), accMat, [0, 0, 0.4]); }
    if (c.accessory === 'acc_06') { add(humanHead, new THREE.TorusGeometry(0.42, 0.03, 4, 18, Math.PI), accMat, [0, 0.02, 0]); for (const s of [-1, 1]) add(humanHead, new THREE.CylinderGeometry(0.12, 0.12, 0.08, 12), accMat, [s * 0.4, 0, 0], [0, 0, Math.PI / 2]); }
  }

  // ライダーの頭の飾り（style＝ライダーID）。はじめて使うときに作る
  const styles = {};
  function helmetStyle(id) {
    if (!id || !HELMET_STYLES[id]) return null;
    if (!styles[id]) {
      const g = new THREE.Group();
      const part = (geo, mat, p, r, s) => {
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.set(...p); mesh.rotation.set(...r);
        if (s) mesh.scale.set(...s);
        g.add(mesh);
        return mesh;
      };
      HELMET_STYLES[id](part, { helm: helmMat, visor: visorMat });
      helmet.add(g);
      styles[id] = g;
    }
    return styles[id];
  }

  // 強化・究極フォームの飾り（翼・マント・たてがみ・尻尾・後光）。はじめて使うときに作る
  const extras = {};
  function extra(name, build) {
    if (!extras[name]) { extras[name] = build(); }
    return extras[name];
  }
  const buildWings = () => {
    const g = new THREE.Group();
    for (const s of [-1, 1]) {
      const w = ol(new THREE.Mesh(box(0.06, 0.95, 0.55), shoulderMat));
      w.position.set(s * 0.42, 1.3, -0.32);
      w.rotation.set(-0.3, 0, s * -0.75);
      g.add(w);
    }
    rig.add(g);
    return g;
  };
  const buildCape = () => {
    const c = new THREE.Mesh(box(0.72, 1.05, 0.04), shoulderMat);
    c.position.set(0, 0.85, -0.36);
    c.rotation.x = 0.15;
    rig.add(c);
    return c;
  };
  const buildMane = () => {
    const m = ol(new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.13, 8, 20), shoulderMat));
    m.position.z = -0.08;
    headPivot.add(m);
    return m;
  };
  const buildHalo = () => {
    const h = new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.035, 6, 32), visorMat);
    h.position.set(0, 0.15, -0.3);
    headPivot.add(h);
    return h;
  };
  const buildTails = (n) => {
    const g = new THREE.Group();
    for (let i = 0; i < n; i++) {
      const a = n > 1 ? (i / (n - 1) - 0.5) * 2.2 : 0;
      const t = ol(new THREE.Mesh(cone(0.09, 0.8, 6), shoulderMat));
      t.position.set(Math.sin(a) * 0.25, 0.75, -0.3 - Math.cos(a) * 0.15);
      t.rotation.set(-1.1, 0, -a * 0.6);
      g.add(t);
    }
    rig.add(g);
    return g;
  };

  // ── 怪人の種族の頭の飾り（東＝角、西＝コウモリの耳と翼、北＝毛皮と氷のとげ、南＝羽根の冠）──
  const tribeParts = {};
  const iceMat = new THREE.MeshBasicMaterial({ color: 0xb3e5fc });
  function tribePart(tribe) {
    if (tribeParts[tribe]) return tribeParts[tribe];
    const head = new THREE.Group(), body = new THREE.Group();
    if (tribe === 'west') {
      for (const s of [-1, 1]) {
        const ear = ol(new THREE.Mesh(cone(0.13, 0.35, 3), skinMat));
        ear.position.set(s * 0.3, 0.32, 0); ear.rotation.z = s * -0.6;
        head.add(ear);
        const wing = ol(new THREE.Mesh(cone(0.35, 0.9, 3), accentMat));
        wing.position.set(s * 0.45, 1.25, -0.3); wing.rotation.set(-0.3, 0, s * -1.9);
        body.add(wing);
      }
    } else if (tribe === 'north') {
      const fur = ol(new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.13, 6, 16), toon(0xeceff1)));
      fur.rotation.x = Math.PI / 2; fur.position.y = 1.32;
      body.add(fur);
      for (let i = 0; i < 5; i++) {
        const a = (i / 4 - 0.5) * 2.4;
        const spike = new THREE.Mesh(cone(0.06, 0.35, 5), iceMat);
        spike.position.set(Math.sin(a) * 0.3, 0.3 + Math.cos(a) * 0.1, -Math.cos(a) * 0.12);
        spike.rotation.set(-0.3, 0, -a * 0.5);
        head.add(spike);
      }
    } else if (tribe === 'south') {
      for (let i = 0; i < 5; i++) {
        const a = (i / 4 - 0.5) * 1.8;
        const feather = ol(new THREE.Mesh(box(0.08, 0.45, 0.03), i % 2 ? accentMat : skinMat));
        feather.position.set(Math.sin(a) * 0.3, 0.45, -0.05);
        feather.rotation.z = -a * 0.7;
        head.add(feather);
      }
    }
    headPivot.add(head); rig.add(body);
    return (tribeParts[tribe] = { head, body });
  }

  // 模様：胴体の上に、少し大きい透明な殻をかぶせる（白い部分が2色目になる）
  let patternShell = null;
  function setPattern(src, c, emissive) {
    const tex = patternTexture(src);
    if (!tex) { if (patternShell) patternShell.visible = false; return; }
    if (!patternShell) {
      patternShell = new THREE.Mesh(torso.geometry, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }));
      patternShell.position.copy(torso.position);
      patternShell.scale.setScalar(1.03);
      torso.parent.add(patternShell);
    }
    patternShell.material.map = tex;
    patternShell.material.color.set(c ?? 0xffffff);
    patternShell.material.opacity = emissive ? 1 : 0.85;
    patternShell.material.needsUpdate = true;
    patternShell.visible = true;
  }

  function setLook({ mode = 'human', color, accentColor, armor = false, scale = 1, hornsOn = false, style = null, wings = false, cape = false, mane = false, halo = false, tails = 0,
    tribe = null, role = null, pattern = null, patternColor, patternGlow = false, accent2, eyeColor }) {
    const isRider = mode === 'rider';
    // 怪人：種族の飾りと型の体形
    for (const [t, p] of Object.entries(tribeParts)) p.head.visible = p.body.visible = mode === 'kaijin' && t === tribe;
    if (mode === 'kaijin' && tribe && tribe !== 'east') { const p = tribePart(tribe); p.head.visible = p.body.visible = true; }
    if (mode === 'kaijin' && tribe) hornsOn = tribe === 'east';
    const shape = mode === 'kaijin' ? role : null;
    torso.scale.set(shape === 'tank' ? 1.3 : shape === 'attack' ? 0.85 : 1, shape === 'tank' ? 1.1 : 1, shape === 'tank' ? 1.25 : shape === 'attack' ? 0.85 : 1);
    legL.scale.setScalar(shape === 'tank' ? 1.25 : 1); legR.scale.setScalar(shape === 'tank' ? 1.25 : 1);
    armL.scale.setScalar(shape === 'tank' ? 1.3 : shape === 'attack' ? 1.1 : 1); armR.scale.copy(armL.scale);
    anim.float = shape === 'disrupt';
    if (mode === 'kaijin') scale *= shape === 'tank' ? 1.12 : shape === 'disrupt' ? 0.88 : 1;
    setPattern(mode === 'kaijin' ? pattern : null, patternColor, patternGlow);
    if (patternShell) patternShell.scale.copy(torso.scale).multiplyScalar(1.03);
    helmet.visible = isRider;
    for (const [id, g] of Object.entries(styles)) g.visible = isRider && id === style;
    const st = isRider ? helmetStyle(style) : null;
    if (st) st.visible = true;
    antenna.visible = isRider && !st; // 飾りのないライダーだけアンテナ
    if (isRider && wings) extra('wings', buildWings).visible = true; else if (extras.wings) extras.wings.visible = false;
    if (isRider && cape) extra('cape', buildCape).visible = true; else if (extras.cape) extras.cape.visible = false;
    if (isRider && mane) extra('mane', buildMane).visible = true; else if (extras.mane) extras.mane.visible = false;
    if (isRider && halo) extra('halo', buildHalo).visible = true; else if (extras.halo) extras.halo.visible = false;
    for (const k of Object.keys(extras)) if (k.startsWith('tails')) extras[k].visible = false;
    if (isRider && tails > 0) extra('tails' + tails, () => buildTails(tails)).visible = true;
    hairMesh.visible = eyes.visible = !isRider;
    // 生身のキャラクリ：生身のときだけ服・髪型を出す。体型はライダーのときも同じ
    const isHuman = mode === 'human' && !!human;
    humanHead.visible = humanBody.visible = isHuman;
    for (const p of limbParts) p.visible = isHuman;
    if (isHuman && human.hair === 'hair_05') hairMesh.visible = false;
    rig.scale.set(...(human && mode !== 'kaijin' ? human.scale : [1, 1, 1]));
    for (const m of armMeshes) m.material = isHuman && human.armSkin ? skinMat : bodyMat;
    if (mode !== 'human') head.scale.set(1, 1, 1); else if (human) setHumanColors();
    horns.visible = hornsOn;
    shoulders.visible = isRider && armor;
    if (color !== undefined) { bodyMat.color.set(color); helmMat.color.set(color); if (isRider || mode === 'kaijin') legMat.color.set(color).multiplyScalar(0.55); }
    else { bodyMat.color.set(body); legMat.color.set(0x37474f); }
    if (accentColor !== undefined) { accentMat.color.set(accentColor); visorMat.color.set(accentColor); shoulderMat.color.set(accentColor); }
    if (mode === 'kaijin') skinMat.color.set(color ?? skin); else skinMat.color.set(human?.skin ?? skin);
    if (isHuman) setHumanColors();
    if (isRider && accent2 !== undefined) { legMat.color.set(accent2); beltMat.color.set(accent2); } // 差し色の2色目
    else beltMat.color.set(0x263238);
    eyeMat.color.set(mode === 'kaijin' && eyeColor !== undefined ? eyeColor : isHuman ? human.eyesColor : 0x111111);
    root.scale.setScalar(scale);
  }
  function setHumanColors() {
    const c = human;
    bodyMat.color.set(c.topColor); legMat.color.set(c.bottomColor); hairMat.color.set(c.hairColor);
    skinMat.color.set(c.skin); shoeMat.color.set(c.shoesColor); accMat.color.set(c.accessoryColor);
    const F = { face_02: [0.95, 1.1, 0.95], face_03: [1.08, 0.95, 1.02], face_04: [0.9, 1.05, 0.92], face_05: [1.08, 1, 1] };
    head.scale.set(...(F[c.face] ?? [1, 1, 1]));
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
    if (anim.float) { // 妨害型は少し浮いている
      anim.bob = (anim.bob ?? 0) + dt * 2.5;
      rig.position.y = 0.3 + Math.sin(anim.bob) * 0.08;
      legL.rotation.x = 0.4; legR.rotation.x = 0.2;
    }

    if (anim.pose > 0) { // 変身ポーズ（customize.rider.poses）
      anim.pose = Math.max(0, anim.pose - dt);
      anim.poseT += dt;
      const p = POSES[anim.poseStyle] ?? POSES.classic;
      p(anim.poseT, { armL, armR, legL, legR, rig, headPivot });
      if (anim.pose <= 0) { rig.rotation.set(0, 0, 0); headPivot.rotation.set(0, 0, 0); }
    }
    if (anim.flash > 0) { // マスクの目が光る
      anim.flash = Math.max(0, anim.flash - dt);
      visorMat.color.copy(anim.visorBase).lerp(WHITE, Math.min(1, anim.flash * 3));
      helmet.children.forEach(ch => { if (ch.material === visorMat) ch.scale.setScalar(1 + anim.flash * 0.8); });
      if (anim.flash <= 0) visorMat.color.copy(anim.visorBase);
    }
    if (anim.attack > 0) {
      anim.attack = Math.max(0, anim.attack - dt);
      const t = 1 - anim.attack / 0.25;
      const k = Math.sin(Math.min(t, 1) * Math.PI);
      if (anim.attackKind === 'punchR') { armR.rotation.x = -1.6 * k; rig.rotation.y = -0.3 * k; }
      else if (anim.attackKind === 'punchL') { armL.rotation.x = -1.6 * k; rig.rotation.y = 0.3 * k; }
      else if (anim.attackKind === 'swing') { armR.rotation.x = -2.4 + 2.4 * t; rig.rotation.y = -0.6 + 1.2 * t; }
      else { legR.rotation.x = -1.7 * k; rig.rotation.x = -0.15 * k; }
    } else if (anim.pose <= 0) { rig.rotation.y = 0; rig.rotation.x = 0; }

    if (anim.hurt > 0) {
      anim.hurt = Math.max(0, anim.hurt - dt);
      bodyMat.emissive.setHex(anim.hurt > 0 ? 0x661111 : anim.tint);
    }
  }

  return {
    root, update, setLook, headPivot,
    playAttack(kind) { anim.attack = 0.25; anim.attackKind = kind; },
    playHurt() { anim.hurt = 0.2; bodyMat.emissive.setHex(0x661111); },
    playPose(t, style = 'classic') { anim.pose = t; anim.poseT = 0; anim.poseStyle = style; },
    flashEyes(t = 0.5) { anim.visorBase = visorMat.color.clone(); anim.flash = t; },
    setHuman, setEyeColor: (c) => eyeMat.color.set(c),
    // 凍っているときなどの色（emissive）。ダメージの赤い点滅が終わるとこの色に戻る
    setTint(c) {
      if (c === anim.tint) return;
      anim.tint = c;
      if (anim.hurt <= 0) { bodyMat.emissive.setHex(c); helmMat.emissive.setHex(c); }
    },
    showMark(v) { mark.visible = v; if (v) mark.rotation.y += 0.1; }
  };
}

// 怪人の模様の画像（ブラウザのときだけ読み込む。同じ画像は1回だけ）
const patternCache = {};
function patternTexture(src) {
  if (!src || typeof document === 'undefined') return null;
  if (!patternCache[src]) {
    const t = new THREE.TextureLoader().load(src);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    patternCache[src] = t;
  }
  return patternCache[src];
}

// フォームの look（data/riders.json）を setLook の引数にする
// settings：キャラクリのライダーの設定（差し色2色。メインの色は変えない）
export function riderLook(rider, form, settings = null) {
  const L = form.look ?? {};
  const hx = (c) => (typeof c === 'string' ? parseInt(c.replace('#', ''), 16) : c);
  const acc = settings?.accent;
  return { mode: 'rider', color: hx(L.color), accentColor: hx(acc?.[0] ?? L.accent), accent2: acc?.[1] ? hx(acc[1]) : undefined, armor: !!L.armor, style: rider?.id ?? null,
    wings: !!L.wings, cape: !!L.cape, mane: !!L.mane, halo: !!L.halo, tails: L.tails ?? 0 };
}

// 怪人の見た目（種族・型・模様）を setLook の引数にする
// settings：キャラクリの怪人の設定（体の色2色・模様・目の色）。文字なら模様のIDだけ（前の形）
export function kaijinLook(kaijin, stage, settings, customize) {
  const hx = (c) => (typeof c === 'string' ? parseInt(c.replace('#', ''), 16) : c);
  const s = typeof settings === 'string' ? { pattern: settings } : (settings ?? {});
  const p = customize?.kaijin?.patterns?.find(x => x.id === s.pattern);
  const c1 = hx(s.colors?.[0] ?? kaijin.color), c2 = hx(s.colors?.[1] ?? kaijin.accent);
  return { mode: 'kaijin', color: c1, accentColor: c2, hornsOn: true, scale: stage.scale, eyeColor: s.eyeColor ? hx(s.eyeColor) : undefined,
    tribe: kaijin.tribe, role: kaijin.role, pattern: p?.texture ?? null, patternColor: c2, patternGlow: !!p?.emissive };
}
