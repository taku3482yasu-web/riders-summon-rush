// ステージ（市街地・採石場・森と遺跡）を stages.json の内容から組み立てる
// ギミックの置き場所（stage.props）もここで決める。乱数はステージの seed なので、ホストと参加者で同じ場所になる
import * as THREE from 'three';
import { toon, boxWithEdges } from './toon.js';
import { makeRng } from '../core/rng.js';
import { insideAnyBox } from '../core/physics.js';

const AREA_GROUND = {
  office: 0x8d96a8, shopping: 0xc9b79c, construction: 0xb59b74,
  housing: 0x9fbf8a, station: 0xcfcfd6, river: 0x86c27a,
  cliff_road: 0xa1887f, quarry_pit: 0x8d6e63, cave: 0x6d5d55, work_huts: 0xbcaaa4, gravel_hill: 0xd7c49e, rail: 0xa89f91,
  watchtower: 0x6b8e4e, ruins: 0x9e9d89, waterfall: 0x5f8f5a, deep_forest: 0x3e5f2f, underground: 0x5d5a52, poison_swamp: 0x4a3f5c
};
const ROCK = 0x8d7b6f, STONE = 0xb0aa98;

export function buildStage(stage) {
  const group = new THREE.Group();
  const boxes = [];      // 当たり判定用の箱
  const footprints = []; // ミニマップ用
  const gates = [];
  const breakables = []; // addBox で置いた建物（ボスが壊せるかもしれないもの。番号はオンラインでも同じ）
  const rng = makeRng(stage.seed);
  const halfW = stage.width / 2, halfD = stage.depth / 2;

  // 地面（道路）
  const road = new THREE.Mesh(new THREE.PlaneGeometry(stage.width, stage.depth), toon(stage.ground ? parseInt(stage.ground.replace('#', ''), 16) : 0x5c6270));
  road.rotation.x = -Math.PI / 2;
  group.add(road);

  // 箱を置く（当たり判定つき）
  // edges=false：線なし・同じ色の材質を使い回す（段々など数が多いもの。描く手間を減らす）
  const mats = new Map();
  const addBox = (cx, cz, w, d, h, color, collide = true, edges = true) => {
    if (!edges && !mats.has(color)) mats.set(color, toon(color));
    const m = edges ? boxWithEdges(w, h, d, color) : new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mats.get(color));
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
  // 同じ形がたくさんあるもの（ばらばらに置く木・線路の枕木とレール）は、置き場所だけ集めて最後に InstancedMesh で1回に描く（重さ対策）
  const many = new Map(); // key → { geo, mat, items: [{ x, y, z, sx, sy, sz }] }
  const addMany = (key, makeGeo, color, x, y, z, sx = 1, sy = 1, sz = 1) => {
    if (!many.has(key)) many.set(key, { geo: makeGeo(), mat: toon(color), items: [] });
    many.get(key).items.push({ x, y, z, sx, sy, sz });
  };
  const flushMany = () => {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3();
    for (const { geo, mat, items } of many.values()) {
      const im = new THREE.InstancedMesh(geo, mat, items.length);
      items.forEach((it, i) => { m.compose(p.set(it.x, it.y, it.z), q, sc.set(it.sx, it.sy, it.sz)); im.setMatrixAt(i, m); });
      im.computeBoundingSphere();
      group.add(im);
    }
    many.clear();
  };
  const addTree = (x, z) => {
    addMany('treeTrunk', () => new THREE.CylinderGeometry(0.25, 0.3, 2.2, 6), 0x7a5230, x, 1.1, z);
    addMany('treeLeaf', () => new THREE.IcosahedronGeometry(1.5, 0), 0x3f9a4a, x, 3.0, z);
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

  // 段々（1段 rise m・奥行き run m）。dir：'+x' '-x' '+z' '-z' の向きに登っていく
  const addStairs = (x, z, dir, width, from, to, color, rise = 0.5, run = 1) => {
    const n = Math.round((to - from) / rise);
    const dx = dir === '+x' ? 1 : dir === '-x' ? -1 : 0, dz = dir === '+z' ? 1 : dir === '-z' ? -1 : 0;
    for (let k = 0; k < n; k++) {
      const cx = x + dx * (k + 0.5) * run, cz = z + dz * (k + 0.5) * run;
      addBox(cx, cz, dx ? run : width, dz ? run : width, from + (k + 1) * rise, color, true, false);
    }
  };
  // 屋根（見た目だけ。当たり判定なし）
  const addRoof = (cx, cz, w, d, y, color, opacity = 1) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.6, d), toon(color, opacity < 1 ? { transparent: true, opacity } : {}));
    m.position.set(cx, y, cz);
    group.add(m);
    return m;
  };
  const addPlane = (cx, cz, w, d, color, y = 0.04, opts = {}) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), toon(color, opts));
    m.rotation.x = -Math.PI / 2;
    m.position.set(cx, y, cz);
    group.add(m);
    return m;
  };
  // 木をまとめて描く（InstancedMesh）。当たり判定は幹だけ
  const addForest = (spots) => {
    if (!spots.length) return;
    const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.3, 0.4, 3, 6), toon(0x6d4c41), spots.length);
    const leaves = new THREE.InstancedMesh(new THREE.ConeGeometry(2, 5, 7), toon(0x2e7d32), spots.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
    spots.forEach((p, i) => {
      sc.setScalar(p.s);
      m.compose(new THREE.Vector3(p.x, 1.5 * p.s, p.z), q, sc); trunks.setMatrixAt(i, m);
      m.compose(new THREE.Vector3(p.x, 5 * p.s, p.z), q, sc); leaves.setMatrixAt(i, m);
      boxes.push({ minX: p.x - 0.4, maxX: p.x + 0.4, minZ: p.z - 0.4, maxZ: p.z + 0.4, top: 3 * p.s });
    });
    group.add(trunks, leaves);
  };
  const props = { spots: {}, pads: [], seals: [], zones: [], darkRects: [] };
  const spotsFor = (areaId) => (props.spots[areaId] ??= {});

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
      // コンテナと爆発ドラム缶の置き場所（ドラム缶はギミック explosive_drum が置く）
      for (let k = 0; k < 4; k++) addBox(ix0 + 8 + k * 7, iz0 + size - 6, 6, 2.6, 2.6, rng.pick([0x1e88e5, 0x43a047, 0xe53935]));
      spotsFor(area.id).drum = [];
      for (let k = 0; k < 6; k++) spotsFor(area.id).drum.push({ x: xc + rng.range(-6, 14), z: zc + rng.range(-4, 6) });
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
    } else if (area.type === 'cliff_road') {
      // 高さ10mの台地。南と東の段々で登れる。上はふちに細い道（低い石垣）
      const H = area.height ?? 10;
      const px = xc - 6, pz = zc - 6, pw = 40;
      addBox(px, pz, pw, pw, H, ROCK);
      const n = Math.round(H / 0.5);
      addStairs(px - 8, pz + pw / 2 + n, '-z', 5, 0, H, 0x9e8b7e); // 南の段々（外の地面から台地のふちへ）
      addStairs(px + pw / 2 + n, pz + 8, '-x', 5, 0, H, 0x9e8b7e);
      for (let k = 0; k < 8; k++) addBox(px - pw / 2 + 2 + k * 5, pz - pw / 2 + 1, 3, 0.8, H + 0.5, STONE); // 石垣（乗れる）
      const sp = spotsFor(area.id);
      sp.top = { x: px, z: pz, y: H, half: pw / 2 - 3 };
      sp.pad = [{ x: px + 2, z: pz + pw / 2 + 4 }, { x: px - pw / 2 - 4, z: pz }];
    } else if (area.type === 'quarry_pit') {
      // 大穴：まわりを高さ8mの岩壁で囲み、南と西に入口。北側に段々で縁に上がれる
      const H = Math.abs(area.depth ?? 8), t = 6, inner = 40;
      addPlane(xc, zc, inner, inner, 0x6d4c41, 0.05);
      const o = inner / 2 + t / 2, e = inner / 2 + t; // 壁の中心までと、外側のふちまで
      addBox(xc, zc - o, e * 2, t, H, ROCK);              // 北
      addBox(xc + o, zc, t, inner, H, ROCK);              // 東
      addBox(xc - 11, zc + o, 30, t, H, ROCK);            // 南（xc+4〜xc+12 が入口）
      addBox(xc + 19, zc + o, 14, t, H, ROCK);
      addBox(xc - o, zc - 6, t, 28, H, ROCK);             // 西（zc+8〜zc+16 が入口）
      addBox(xc - o, zc + 18, t, 4, H, ROCK);
      addStairs(xc + 6, zc - e - Math.round(H / 0.5) * 0.8, '+z', 5, 0, H, 0x9e8b7e, 0.5, 0.8); // 北の外から縁へ
      spotsFor(area.id).machine = [{ x: xc + 8, z: zc + 6 }];
    } else if (area.type === 'cave' || area.type === 'underground') {
      // 屋根つきの暗い通路。cave は東西に1本、underground は田の字の通路
      const H = 7, wallC = area.type === 'cave' ? ROCK : 0x6d6a60;
      if (area.type === 'cave') {
        addBox(xc, zc - 17, size, 26, 12, wallC);
        addBox(xc, zc + 17, size, 26, 12, wallC);
        addRoof(xc, zc, size, 8, H, 0x4e342e);
        props.darkRects.push({ x0: ix0, x1: ix0 + size, z0: zc - 4, z1: zc + 4 });
      } else {
        const s = 22;
        for (const [qx, qz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) addBox(xc + qx * 17, zc + qz * 17, s, s, H, wallC);
        addRoof(xc, zc, size, size, H + 0.3, 0x5d5a52);
        props.darkRects.push({ x0: ix0, x1: ix0 + size, z0: iz0, z1: iz0 + size });
      }
      spotsFor(area.id).center = { x: xc, z: zc };
    } else if (area.type === 'work_huts') {
      // 入れる小屋（3方の壁＋入口、屋根は見た目だけ）
      for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) {
        if (i === 1 && j === 0) continue; // ゲートの場所
        const cx = ix0 + 10 + i * 20, cz = iz0 + 14 + j * 30, w = 9, d = 7, h = 3.5, c = rng.pick([0x8d6e63, 0xa1887f, 0x795548]);
        addBox(cx, cz - d / 2, w, 0.4, h, c); addBox(cx - w / 2, cz, 0.4, d, h, c); addBox(cx + w / 2, cz, 0.4, d, h, c);
        addBox(cx - w / 4 - 0.6, cz + d / 2, w / 2 - 1.2, 0.4, h, c); // 入口の横の壁
        addRoof(cx, cz, w + 0.8, d + 0.8, h + 0.3, 0x5d4037);
      }
      addGate(xc, iz0 + 14);
    } else if (area.type === 'gravel_hill') {
      // 段々の砂利山（高さ14m）。どこからでも登れる
      const H = area.height ?? 14, n = Math.round(H / 0.5), cx = xc + 6, cz = zc - 4;
      for (let k = 0; k < n; k++) {
        const half = 26 - k * (23 / n);
        addBox(cx, cz, half * 2, half * 2, (k + 1) * 0.5, k % 2 ? 0xd7c49e : 0xc9b68a, true, k % 4 === 0);
      }
    } else if (area.type === 'rail') {
      // マップを横切る線路（見た目だけ）とホーム（乗れる）
      for (const dz of [-6, 6]) {
        for (const off of [-0.75, 0.75]) addMany('rail', () => new THREE.BoxGeometry(1, 0.15, 0.15), 0x9e9e9e, xc, 0.12, zc + dz + off, stage.cell, 1, 1);
        for (let k = 0; k < 20; k++) addMany('sleeper', () => new THREE.BoxGeometry(0.4, 0.1, 2.2), 0x5d4037, x0 + 2 + k * 4, 0.06, zc + dz);
      }
      addBox(xc - 10, zc, 30, 4, 0.5, 0xbdbdbd); // ホーム
      for (let k = 0; k < 2; k++) addBox(xc + 14 + k * 8, zc - 6, 3.5, 2.2, 2.4, 0x6d4c41); // 止まっているトロッコ（4-8 以降で動かす）
      addGate(xc, iz0 + 6);
    } else if (area.type === 'watchtower') {
      // 高さ18mの塔。まわりの段々の足場（1mずつ）をジャンプで登る
      const H = area.height ?? 18;
      addBox(xc, zc, 5, 5, H, 0x8d6e63);
      const steps = Math.round(H - 1);
      for (let k = 0; k < steps; k++) {
        const a = k * (Math.PI / 6), r = 5.4;
        addBox(xc + Math.sin(a) * r, zc + Math.cos(a) * r, 2.6, 2.6, 1 + k, 0xa1887f, true, false);
      }
      spotsFor(area.id).pad = [{ x: xc + 12, z: zc + 6 }, { x: xc - 12, z: zc - 6 }];
      for (let k = 0; k < 10; k++) addTree(ix0 + rng.range(0, size), iz0 + rng.range(0, size));
    } else if (area.type === 'ruins') {
      // 石の柱が並ぶ神殿（2段の基壇は乗れる）。封印装置は中央
      addBox(xc, zc, 34, 26, 0.5, STONE);
      addBox(xc, zc, 28, 20, 1, 0xc5bfab);
      for (const side of [-1, 1]) for (let k = 0; k < 6; k++) {
        const broken = rng.next() < 0.3;
        addBox(xc - 12.5 + k * 5, zc + side * 8, 1.6, 1.6, broken ? rng.range(2.5, 5) : 9, STONE);
      }
      for (let k = 0; k < 8; k++) addBox(ix0 + rng.range(0, size), iz0 + rng.range(0, size), rng.range(1, 3), rng.range(1, 3), rng.range(0.5, 2), STONE);
      spotsFor(area.id).center = { x: xc, z: zc };
    } else if (area.type === 'waterfall') {
      // 北の崖と滝（板）、南へ流れる川（流れのゾーン）。ゲートは滝の裏
      const wallZ = iz0 + 3;
      addBox(xc, wallZ, size, 6, 20, ROCK);
      const fall = new THREE.Mesh(new THREE.PlaneGeometry(12, 18), new THREE.MeshBasicMaterial({ color: 0xb3e5fc, transparent: true, opacity: 0.7, side: THREE.DoubleSide }));
      fall.position.set(xc, 9, wallZ + 7);
      group.add(fall);
      addGate(xc, wallZ + 5);
      addPlane(xc, (wallZ + 7 + z1) / 2, 10, z1 - wallZ - 7, 0x4fc3f7, 0.06, { transparent: true, opacity: 0.85 });
      spotsFor(area.id).river = { x0: xc - 5, x1: xc + 5, z0: wallZ + 8, z1: z1 };
      for (let k = 0; k < 10; k++) addTree(xc + rng.pick([-1, 1]) * rng.range(9, 28), zc + rng.range(-20, 28));
    } else if (area.type === 'deep_forest') {
      // 木を密に置く（treeDensity：1㎡あたり。重さを考えて上限250本）。真ん中に小さな広場
      const n = Math.min(250, Math.round((area.treeDensity ?? 0.05) * size * size * 0.5));
      const spots = [];
      for (let k = 0; k < n * 3 && spots.length < n; k++) {
        const x = ix0 + rng.range(0, size), z = iz0 + rng.range(0, size);
        if (Math.hypot(x - xc, z - zc) < 7) continue;
        if (spots.some(p => Math.hypot(p.x - x, p.z - z) < 2.6)) continue;
        spots.push({ x, z, s: rng.range(0.8, 1.3) });
      }
      addForest(spots);
      spotsFor(area.id).center = { x: xc, z: zc };
    } else if (area.type === 'poison_swamp') {
      // 毒の沼（ゾーン）と浮き島の足場（乗ると毒を受けない）
      addPlane(xc, zc, size, size, 0x6a1b9a, 0.05, { transparent: true, opacity: 0.75 });
      spotsFor(area.id).swamp = { x0: ix0, x1: ix0 + size, z0: iz0, z1: iz0 + size };
      for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
        if ((i + j) % 2) continue;
        addBox(ix0 + 7 + i * 15.5, iz0 + 7 + j * 15.5, 5, 5, 0.5, 0x6d8b4e);
      }
      addBox(xc, zc, 7, 7, 0.5, 0x6d8b4e);
      addGate(xc, zc);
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

  placeGimmicks(stage, props, areaRects, boxes, rng, group);
  flushMany();
  return { group, boxes, footprints, gates, areaRects, halfW, halfD, breakables, id: stage.id, props, darkRects: props.darkRects, zones: props.zones };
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

// ── ギミックの置き場所と、動かないギミックの見た目（ジャンプ台・封印装置） ──
// 動くもの（ドラム缶・岩・重機）は game/gimmicks.js が敵の一覧に入れて作る
function placeGimmicks(stage, props, areaRects, boxes, rng, group) {
  props.drums = []; props.pushables = [];
  const areaOf = (id) => areaRects.find(a => a.id === id);
  const free = (a, m = 6) => {
    for (let i = 0; i < 40; i++) {
      const x = rng.range(a.x0 + 10 + m, a.x1 - 10 - m), z = rng.range(a.z0 + 10 + m, a.z1 - 10 - m);
      if (!insideAnyBox(x, z, boxes, 1.2)) return { x, z };
    }
    return { x: (a.x0 + a.x1) / 2, z: (a.z0 + a.z1) / 2 };
  };
  for (const g of stage.gimmicks ?? []) {
    const a = areaOf(g.area);
    if (!a) continue;
    const sp = props.spots[a.id] ?? {};
    const n = g.count ?? 1;
    if (g.type === 'explosive_drum') {
      for (let k = 0; k < n; k++) { const p = sp.drum?.[k] ?? free(a); props.drums.push({ ...p, damage: g.damage ?? 45, radius: g.radius ?? 4 }); }
    } else if (g.type === 'jump_pad') {
      for (let k = 0; k < n; k++) {
        const p = sp.pad?.[k] ?? free(a);
        props.pads.push({ ...p, power: g.power ?? 16, radius: 1.3 });
        const pad = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.5, 0.3, 20), toon(0x00e5ff));
        pad.position.set(p.x, 0.15, p.z);
        const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.6, 1, 4), new THREE.MeshBasicMaterial({ color: 0xffffff }));
        arrow.position.set(p.x, 1.2, p.z);
        group.add(pad, arrow);
      }
    } else if (g.type === 'seal_device') {
      const p = sp.center ?? free(a);
      const y = 1;
      props.seals.push({ x: p.x, z: p.z, radius: g.radius ?? 10, weaken: g.weaken ?? { attack: 0.7, speed: 0.8 }, time: g.time ?? 6, cooldown: g.cooldown ?? 45, stopsBoss: g.stopsBoss ?? 0, id: props.seals.length });
      const base = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.5, 1.6, 8), toon(0x90a4ae));
      base.position.set(p.x, y + 0.8, p.z);
      const orb = new THREE.Mesh(new THREE.OctahedronGeometry(0.6), new THREE.MeshBasicMaterial({ color: 0x80deea }));
      orb.position.set(p.x, y + 2.2, p.z);
      group.add(base, orb);
      props.seals.at(-1).orb = orb;
    } else if (g.type === 'poison_swamp' && sp.swamp) {
      props.zones.push({ kind: 'poison', ...sp.swamp, dps: g.dps ?? 4, slow: g.slow ?? 0.3 });
    } else if (g.type === 'river_current' && sp.river) {
      props.zones.push({ kind: 'current', ...sp.river, push: { x: 0, z: g.push ?? 5 } });
    } else if (g.type === 'boulder' && sp.top) {
      for (let k = 0; k < n; k++) {
        const t = sp.top;
        props.pushables.push({ kind: 'boulder', x: t.x + rng.range(-t.half, t.half), z: t.z + t.half - rng.range(0, 4), y: t.y, damage: g.damage ?? 60, stunsBoss: g.stunsBoss ?? 0, radius: 1.3 });
      }
    } else if (g.type === 'heavy_machine') {
      for (let k = 0; k < n; k++) { const p = sp.machine?.[k] ?? free(a); props.pushables.push({ kind: 'machine', ...p, y: 0, damage: g.damage ?? 50, stunsBoss: g.stunsBoss ?? 2, radius: 1.8 }); }
    }
    // ほかのギミック（バイク・トロッコ・シャッターなど優先度B・C）はまだ置かない
  }
}

// 点が四角の中か
export const inRect = (r, x, z) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;
