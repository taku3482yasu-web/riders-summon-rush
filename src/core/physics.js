// 画面に関係しない当たり判定の計算。Three.js を使わないので、Unity版でも同じ考え方で作り直せる。
// 建物はすべて「箱（AABB）」として扱う： { minX, maxX, minZ, maxZ, top }

export const PLAYER_RADIUS = 0.45;
const STEP_HEIGHT = 0.6; // この高さまでの段差は自動で上がれる

// 体（円柱）と箱が横方向に重なっているか
function overlapsXZ(x, z, r, box) {
  const cx = Math.max(box.minX, Math.min(x, box.maxX));
  const cz = Math.max(box.minZ, Math.min(z, box.maxZ));
  const dx = x - cx, dz = z - cz;
  return dx * dx + dz * dz < r * r;
}

// 足元の高さ（地面か、乗っている箱の上面）
export function groundHeightAt(x, z, footY, boxes, r = PLAYER_RADIUS) {
  let h = 0;
  for (const b of boxes) {
    if (b.top <= footY + STEP_HEIGHT && b.top > h && overlapsXZ(x, z, r, b)) h = b.top;
  }
  return h;
}

// 横方向に動いたあと、壁にめり込んでいたら押し戻す
export function resolveWalls(pos, footY, boxes, r = PLAYER_RADIUS) {
  for (const b of boxes) {
    if (b.top <= footY + STEP_HEIGHT) continue; // 乗れる高さの箱は壁ではない
    if (!overlapsXZ(pos.x, pos.z, r, b)) continue;
    const cx = Math.max(b.minX, Math.min(pos.x, b.maxX));
    const cz = Math.max(b.minZ, Math.min(pos.z, b.maxZ));
    let dx = pos.x - cx, dz = pos.z - cz;
    const dist = Math.hypot(dx, dz);
    if (dist > 1e-6) {
      const push = r - dist;
      pos.x += (dx / dist) * push;
      pos.z += (dz / dist) * push;
    } else {
      // 中心が箱の中に入ってしまったときは、一番近い面から外へ出す
      const exits = [
        { d: pos.x - b.minX + r, x: b.minX - r, z: pos.z },
        { d: b.maxX - pos.x + r, x: b.maxX + r, z: pos.z },
        { d: pos.z - b.minZ + r, x: pos.x, z: b.minZ - r },
        { d: b.maxZ - pos.z + r, x: pos.x, z: b.maxZ + r }
      ].sort((a, c) => a.d - c.d)[0];
      pos.x = exits.x; pos.z = exits.z;
    }
  }
}

// マップの外に出ないようにする
export function clampToMap(pos, halfW, halfD, r = PLAYER_RADIUS) {
  pos.x = Math.max(-halfW + r, Math.min(halfW - r, pos.x));
  pos.z = Math.max(-halfD + r, Math.min(halfD - r, pos.z));
}

// 攻撃が当たるか：相手が前方の扇形の中にいるか
export function inFrontArc(fromX, fromZ, facing, toX, toZ, range, cosHalfAngle = 0.5) {
  const dx = toX - fromX, dz = toZ - fromZ;
  const dist = Math.hypot(dx, dz);
  if (dist > range) return false;
  if (dist < 0.01) return true;
  const fx = Math.sin(facing), fz = Math.cos(facing);
  return (dx * fx + dz * fz) / dist >= cosHalfAngle;
}
