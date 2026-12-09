// ゲームの中身（JSON）を読み込む。読み込めなかったときは下の初期値で動く。

const DEFAULT_BALANCE = {
  humanHp: 100, moveSpeed: 6.0, dashMultiplier: 1.6, jumpSpeed: 8.5, gravity: 24,
  punchDamage: 5, punchRange: 1.9, punchCooldown: 0.32, comboFinisherDamage: 9,
  finisherGauge: { perSecond: 1, dealt: 0.3, taken: 0.2 },
  dummyHp: 120, dummyAttackDamage: 6, dummyAttackInterval: 2.0, respawnSeconds: 3
};

const DEFAULT_STAGES = [{
  id: 'city', name: '市街地', width: 240, depth: 160, cell: 80, seed: 20261209,
  spawn: { x: 0, z: 40 },
  areas: [
    { id: 'office', name: 'オフィス街', col: 0, row: 0, type: 'office', bossSpawn: true },
    { id: 'shopping', name: '商店街', col: 1, row: 0, type: 'shopping', gate: true },
    { id: 'construction', name: '工事現場', col: 2, row: 0, type: 'construction' },
    { id: 'housing', name: '住宅地', col: 0, row: 1, type: 'housing' },
    { id: 'station', name: '駅前広場', col: 1, row: 1, type: 'station', gate: true },
    { id: 'river', name: '河川敷', col: 2, row: 1, type: 'river' }
  ]
}];

async function loadJson(path, fallback) {
  try {
    const res = await fetch(path, { cache: 'no-store' });
    if (!res.ok) throw new Error(res.status);
    return await res.json();
  } catch (e) {
    console.warn(`[data] ${path} を読み込めなかったので初期値を使います`, e);
    return fallback;
  }
}

export async function loadGameData() {
  const [balance, stages] = await Promise.all([
    loadJson('data/balance.json', DEFAULT_BALANCE),
    loadJson('data/stages.json', DEFAULT_STAGES)
  ]);
  return { balance: { ...DEFAULT_BALANCE, ...balance }, stages };
}
