// ステージ（市街地）を stages.json の内容から組み立てる
import * as THREE from 'three';
import { toon, boxWithEdges } from './toon.js';
import { makeRng } from '../core/rng.js';

const AREA_GROUND = {
  office: 0x8d96a8, shopping: 0xc9b79c, construction: 0xb59b74,
  housing: 0x9fbf8a, station: 0xcfcfd6, river: 0x86c27a
};

export function buildStage(stage) {
  const group = new THREE.Group();
  const boxes = [];      // 当たり判定用の箱
  const footprints = []; // ミニマップ用
  const gates = [];
  const breakables = []; // addBox で置いた建物（ボスが壊せるかもしれないもの。番号はオンラインでも同じ）
  const rng = makeRng(stage.seed);
  const halfW = stage.width / 2, halfD = stage.depth / 2;

  // 地面（道路）
  const road = new THREE.Mesh(new THREE.PlaneGeometry(stage.width, stage.depth), toon(0x5c6270));
  road.rotation.x = -Math.PI / 2;
  group.add(road);

  // 箱を置く（当たり判定つき）
  const addBox = (cx, cz, w, d, h, color, collide = true) => {
    const m = boxWithEdges(w, h, d, color);
    m.position.set(cx, h / 2, cz);
    group.add(m);
    if (collide) {
      const b = { minX: cx - w / 2, maxX: cx + w / 2, minZ: cz - d / 2, maxZ: cz + d / 2, top: h };
      const fp = { ...b, color };
      b.mesh = m; b.fp = fp; b.breakIdx = breakables.length;
      breakables.push(b); boxes.push(b); footprints.push(fp);
    }
    return m;
  };
  const addTree = (x, z) => {
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.3, 2.2, 6), toon(0x7a5230));
    trunk.position.set(x, 1.1, z);
    const leaf = new THREE.Mesh(new THREE.IcosahedronGeometry(1.5, 0), toon(0x3f9a4a));
    leaf.position.set(x, 3.0, z);
    group.add(trunk, leaf);
    boxes.push({ minX: x - 0.35, maxX: x + 0.35, minZ: z - 0.35, maxZ: z + 0.35, top: 2.2 });
  };
  const addGate = (x, z) => {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(2.6, 0.35, 10, 32),
      new THREE.MeshBasicMaterial({ color: 0xd04dff }));
    ring.position.set(x, 3.2, z);
    const core = new THREE.Mesh(new THREE.CircleGeometry(2.3, 32),
      new THREE.MeshBasicMaterial({ color: 0x5a1080, transparent: true, opacity: 0.7, side: THREE.DoubleSide }));
    core.position.copy(ring.position);
    const light = new THREE.PointLight(0xd04dff, 30, 18);
    light.position.set(x, 3.2, z);
    group.add(ring, core, light);
    gates.push({ x, z, ring, core });
  };

  const areaRects = [];
  for (const area of stage.areas) {
    const x0 = -halfW + area.col * stage.cell, z0 = -halfD + area.row * stage.cell;
    const x1 = x0 + stage.cell, z1 = z0 + stage.cell;
    const xc = (x0 + x1) / 2, zc = (z0 + z1) / 2;
    areaRects.push({ ...area, x0, z0, x1, z1 });

    // エリアの地面（周りの6mは道路として残す）
    const g = new THREE.Mesh(new THREE.PlaneGeometry(stage.cell - 12, stage.cell - 12), toon(AREA_GROUND[area.type] ?? 0x999999));
    g.rotation.x = -Math.PI / 2;
    g.position.set(xc, 0.02, zc);
    group.add(g);

    const ix0 = x0 + 10, iz0 = z0 + 10, size = stage.cell - 20; // 建物を置ける範囲（60m四方）

    if (area.type === 'office') {
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
        const w = rng.range(12, 15), d = rng.range(12, 15), h = rng.range(18, 45);
        const cx = ix0 + 10 + i * 20, cz = iz0 + 10 + j * 20;
        addBox(cx, cz, w, d, h, rng.pick([0x7f8ea6, 0x9aa7bd, 0x6d7a90, 0xa9b3c4]));
      }
    } else if (area.type === 'shopping') {
      const colors = [0xe57373, 0xffb74d, 0xfff176, 0x81c784, 0x64b5f6, 0xba68c8];
      for (const side of [-1, 1]) {
        let z = iz0;
        while (z < iz0 + size - 6) {
          const w = rng.range(6, 8);
          addBox(xc + side * 13, z + w / 2, 10, w - 0.6, rng.range(4, 8), rng.pick(colors));
          z += w;
        }
      }
      addGate(xc, zc - 8);
    } else if (area.type === 'construction') {
      // 建設中のビル（柱と床）
      const bx = xc - 12, bz = zc - 8;
      for (const [px, pz] of [[-8, -8], [8, -8], [-8, 8], [8, 8]]) addBox(bx + px, bz + pz, 1.2, 1.2, 14, 0x9e9e9e);
      for (const y of [5, 10]) {
        const slab = boxWithEdges(18, 0.5, 18, 0xbdbdbd);
        slab.position.set(bx, y, bz);
        group.add(slab);
      }
      // クレーン
      addBox(xc + 16, zc + 14, 2, 2, 32, 0xfbc02d);
      const arm = boxWithEdges(26, 1.2, 1.2, 0xfbc02d);
      arm.position.set(xc + 6, 32, zc + 14);
      group.add(arm);
      // コンテナと爆発ドラム缶（ドラム缶はフェーズ2で爆発するようにする）
      for (let k = 0; k < 4; k++) addBox(ix0 + 8 + k * 7, iz0 + size - 6, 6, 2.6, 2.6, rng.pick([0x1e88e5, 0x43a047, 0xe53935]));
      for (let k = 0; k < 6; k++) {
        const x = xc + rng.range(-6, 14), z = zc + rng.range(-4, 6);
        const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 1.2, 10), toon(0xd32f2f));
        drum.position.set(x, 0.6, z);
        group.add(drum);
        boxes.push({ minX: x - 0.5, maxX: x + 0.5, minZ: z - 0.5, maxZ: z + 0.5, top: 1.2 });
      }
    } else if (area.type === 'housing') {
      for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) {
        const cx = ix0 + 7 + i * 15, cz = iz0 + 8 + j * 20;
        const color = rng.pick([0xfff3e0, 0xffe0b2, 0xe1f5fe, 0xf1f8e9]);
        addBox(cx, cz, 8, 8, 4.5, color);
        const roof = new THREE.Mesh(new THREE.ConeGeometry(6.4, 3, 4), toon(rng.pick([0xc62828, 0x37474f, 0x5d4037])));
        roof.position.set(cx, 6, cz);
        roof.rotation.y = Math.PI / 4;
        group.add(roof);
        if (rng.next() < 0.6) addTree(cx + 6, cz + 5);
      }
    } else if (area.type === 'station') {
      addBox(xc, iz0 + 4, 34, 10, 10, 0xeceff1); // 駅舎
      const sign = boxWithEdges(14, 2, 0.4, 0x1565c0);
      sign.position.set(xc, 8, iz0 + 9.3);
      group.add(sign);
      addGate(xc + 12, zc + 4); // 地下鉄の入口
      addBox(xc + 12, zc + 10, 8, 2, 1.4, 0x78909c); // 入口の囲い
      for (let k = 0; k < 5; k++) addBox(xc - 18 + k * 6, zc + 18, 3, 1, 0.5, 0x8d6e63); // ベンチ（乗れる）
      for (const [tx, tz] of [[-20, 0], [-20, 12], [22, 22], [-8, 26]]) addTree(xc + tx, zc + tz);
    } else if (area.type === 'river') {
      const water = new THREE.Mesh(new THREE.PlaneGeometry(16, stage.cell - 12),
        toon(0x3d8fd6, { transparent: true, opacity: 0.9 }));
      water.rotation.x = -Math.PI / 2;
      water.position.set(xc, 0.05, zc);
      group.add(water);
      addBox(xc, zc - 6, 20, 5, 0.6, 0x8d6e63); // 橋（乗れる）
      // 戦闘用バイク（フェーズ2で乗れるようにする）
      const bike = boxWithEdges(2.2, 1.1, 0.8, 0x263238);
      bike.position.set(xc + 18, 0.55, zc + 10);
      group.add(bike);
      for (let k = 0; k < 6; k++) addTree(xc + rng.pick([-1, 1]) * rng.range(12, 26), zc + rng.range(-28, 28));
    }
  }

  // 外周の壁（見えない）
  const wall = 4;
  boxes.push(
    { minX: -halfW - wall, maxX: halfW + wall, minZ: -halfD - wall, maxZ: -halfD, top: 100 },
    { minX: -halfW - wall, maxX: halfW + wall, minZ: halfD, maxZ: halfD + wall, top: 100 },
    { minX: -halfW - wall, maxX: -halfW, minZ: -halfD, maxZ: halfD, top: 100 },
    { minX: halfW, maxX: halfW + wall, minZ: -halfD, maxZ: halfD, top: 100 }
  );

  return { group, boxes, footprints, gates, areaRects, halfW, halfD, breakables, id: stage.id };
}

// 建物を壊す（見た目を消し、当たり判定とミニマップから外す）。壊したら true
export function breakBox(stage, idx) {
  const b = stage.breakables[idx];
  if (!b || b.broken) return false;
  b.broken = true;
  b.mesh.visible = false;
  const i = stage.boxes.indexOf(b);
  if (i >= 0) stage.boxes.splice(i, 1);
  const j = stage.footprints.indexOf(b.fp);
  if (j >= 0) stage.footprints.splice(j, 1);
  return true;
}

// 今どのエリアにいるか
export function areaAt(areaRects, x, z) {
  return areaRects.find(a => x >= a.x0 && x < a.x1 && z >= a.z0 && z < a.z1) ?? null;
}
