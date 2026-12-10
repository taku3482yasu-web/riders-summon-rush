// ゲームの中身（JSON）を読み込み、書き間違いがないか確かめる

const FILES = ['balance', 'stages', 'riders', 'moves', 'kaijin', 'items', 'enemies', 'net', 'customize', 'challenges', 'audio'];

async function loadJson(name) {
  const res = await fetch(`data/${name}.json`, { cache: 'no-store' });
  if (!res.ok) throw new Error(`data/${name}.json を読み込めません（${res.status}）`);
  return res.json();
}

export const DATA_FILES = FILES;

export async function loadGameData() {
  const loaded = await Promise.all(FILES.map(loadJson));
  const data = indexGameData(Object.fromEntries(FILES.map((n, i) => [n, loaded[i]])));
  const problems = validate(data);
  if (problems.length) console.warn('[data] 書き間違いの可能性:', problems);
  return data;
}

// 読み込んだ JSON に「ID → 中身」の早引きを足す（テストでも同じものを使う）
export function indexGameData(data) {
  data.moveById = Object.fromEntries(data.moves.map(m => [m.id, m]));
  data.riderById = Object.fromEntries(data.riders.map(r => [r.id, r]));
  data.kaijinById = Object.fromEntries(data.kaijin.map(k => [k.id, k]));
  data.enemyById = Object.fromEntries(data.enemies.map(e => [e.id, e]));
  data.challengeById = Object.fromEntries((data.challenges ?? []).map(c => [c.id, c]));
  return data;
}

// 存在しないIDを使っていないか、必殺技にキックがあるかなどを確かめる（設計書「データの形」より）
export function validate(data) {
  const out = [];
  const has = (id) => !!data.moveById[id];
  for (const r of data.riders) {
    for (const id of [...r.skills, ...r.finishers]) if (!has(id)) out.push(`${r.id}: 技 ${id} がない`);
    if (r.skills.length !== 8) out.push(`${r.id}: 固有技が8つではない（${r.skills.length}）`);
    if (r.finishers.length !== 3) out.push(`${r.id}: 必殺技が3つではない`);
    if (!r.finishers.some(id => data.moveById[id]?.kick)) out.push(`${r.id}: 必殺技にキックがない`);
    for (const f of r.forms) {
      if (!has(f.special)) out.push(`${f.id}: 専用技 ${f.special} がない`);
      for (const [from, to] of Object.entries(f.finisherChange ?? {})) {
        if (!r.finishers.includes(from)) out.push(`${f.id}: 変化元 ${from} が必殺技にない`);
        if (!has(to)) out.push(`${f.id}: 変化先 ${to} がない`);
      }
    }
  }
  for (const k of data.kaijin) {
    for (const s of k.stages) if (s.skill && !has(s.skill)) out.push(`${k.id}: 技 ${s.skill} がない`);
    for (const f of k.finishers) for (const id of [f.base, f.perfect]) if (!has(id)) out.push(`${k.id}: 必殺技 ${id} がない`);
    for (const id of Object.values(k.absorbMoves)) if (!has(id)) out.push(`${k.id}: 吸収技 ${id} がない`);
  }
  // フェーズ4（くわしいチェックは tools/check-data.mjs）
  const TIERS = 'base,alt,alt,enhanced,ultimate';
  for (const r of data.riders) if (r.forms.map(f => f.tier).join(',') !== TIERS) out.push(`${r.id}: フォームの並びが ${TIERS} ではない`);
  if ((data.items.spawn.capsuleTiers?.normal ?? []).includes('ultimate')) out.push('究極のカプセルが出る設定になっている');
  for (const e of data.enemies) if (!['mob', 'boss'].includes(e.kind)) out.push(`${e.id}: kind が mob / boss ではない`);
  for (const r of data.riders) if (data.customize && !data.customize.crests?.[r.id]) out.push(`${r.id}: クレスト画像がない`);
  return out;
}
