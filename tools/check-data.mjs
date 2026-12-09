// データの書き間違いチェック（フェーズ4版）
// 使い方：リポジトリのいちばん上のフォルダで  node tools/check-data.mjs
// 問題がなければ「問題なし」、あれば一覧を出して終了コード1で終わる
import fs from 'fs';
import path from 'path';

const root = process.cwd();
const L = (n) => JSON.parse(fs.readFileSync(path.join(root, 'data', `${n}.json`), 'utf8'));
const has = (p) => fs.existsSync(path.join(root, p));
const problems = [];
const ng = (msg) => problems.push(msg);

const riders = L('riders'), moves = L('moves'), kaijin = L('kaijin'), items = L('items'), enemies = L('enemies'), stages = L('stages');
const balance = L('balance'), customize = L('customize'), challenges = L('challenges'), audio = L('audio');
const moveById = Object.fromEntries(moves.map(m => [m.id, m]));

// 技の形（shape）の一覧。新しく作るものも含む（指示書「技の形」）
const SHAPES = new Set(['arc', 'multi', 'dash', 'leap', 'blink', 'area', 'beam', 'projectile', 'buff', 'heal', 'deploy',
  'jump', 'dive', 'blink_behind', 'blink_strike', 'rewind']);
const DEPLOYS = new Set(['turret', 'mine', 'minion', 'wall', 'clone', 'smoke', 'zone', 'web', 'star', 'timebomb', 'tornado', 'procession']);
const KINDS = new Set(['skill', 'special', 'finisher', 'absorb']);
const TYPES = new Set(['attack', 'move', 'guard', 'debuff', 'buff']);
const REACH = new Set(['melee', 'ranged', 'area']);
const FINISHER_DAMAGE = { // 設計書「数値バランス」の基準（1人あたりの合計）
  normal: { melee: 120, ranged: 100, area: 90 }, enhanced: { melee: 150, ranged: 125, area: 110 }, ultimate: { melee: 200, ranged: 170, area: 150 }
};

// ── 技 ──
const ids = new Set();
for (const m of moves) {
  if (ids.has(m.id)) ng(`技のIDが重複：${m.id}`);
  ids.add(m.id);
  if (!/^[a-z0-9_]+$/.test(m.id)) ng(`技のIDは英小文字・数字・_ だけ：${m.id}`);
  if (!m.name) ng(`${m.id}：name がない`);
  if (!KINDS.has(m.kind)) ng(`${m.id}：kind が変（${m.kind}）`);
  if (!SHAPES.has(m.shape)) ng(`${m.id}：shape が変（${m.shape}）`);
  if (m.shape === 'deploy' && !DEPLOYS.has(m.deploy)) ng(`${m.id}：deploy が変（${m.deploy}）`);
  if (m.kind === 'skill' && !TYPES.has(m.type)) ng(`${m.id}：type が変（${m.type}）`);
  if (m.kind === 'finisher' && !REACH.has(m.reach)) ng(`${m.id}：reach が変（${m.reach}）`);
  if (m.kind !== 'finisher' && m.cooldown === undefined) ng(`${m.id}：cooldown がない`);
}
const totalDamage = (m) => (m.damage ?? 0) * (m.hits ?? (m.shape === 'projectile' && (m.interval || m.homing) ? m.count : 1) ?? 1); // 連射・追尾は全弾が1人に当たる前提
const near = (a, b) => Math.abs(a - b) <= b * 0.06 + 1;

// ── ライダー ──
if (riders.length !== 10) ng(`ライダーが10体ではない（${riders.length}）`);
const TIERS = ['base', 'alt', 'alt', 'enhanced', 'ultimate'];
for (const r of riders) {
  const need = (id, where) => { if (!moveById[id]) ng(`${r.id}：${where} の技 ${id} がない`); return moveById[id]; };
  if (r.skills.length !== 8) ng(`${r.id}：固有技が8つではない`);
  if (r.finishers.length !== 3) ng(`${r.id}：必殺技が3つではない`);
  r.skills.forEach(id => { const m = need(id, '固有技'); if (m && m.kind !== 'skill') ng(`${id}：固有技なのに kind=${m.kind}`); });
  const fins = r.finishers.map(id => need(id, '必殺技')).filter(Boolean);
  if (!fins.some(m => m.kick)) ng(`${r.id}：必殺技にキックがない`);
  const reaches = fins.map(m => m.reach).sort().join(',');
  if (reaches !== 'area,melee,ranged') ng(`${r.id}：必殺技が近距離・遠距離・範囲の3つになっていない（${reaches}）`);
  for (const m of fins) if (!near(totalDamage(m), FINISHER_DAMAGE.normal[m.reach])) ng(`${m.id}：威力 ${totalDamage(m)}（基準 ${FINISHER_DAMAGE.normal[m.reach]}）`);
  if (!r.defaultSkills.every(id => r.skills.includes(id))) ng(`${r.id}：defaultSkills が skills にない`);
  if (!r.finishers.includes(r.defaultFinisher)) ng(`${r.id}：defaultFinisher が finishers にない`);
  const tiers = r.forms.map(f => f.tier).join(',');
  if (tiers !== TIERS.join(',')) ng(`${r.id}：フォームの並びが「${TIERS.join(',')}」ではない（${tiers}）`);
  for (const f of r.forms) {
    const s = need(f.special, `${f.id} の専用技`);
    if (s && s.kind !== 'special') ng(`${f.special}：専用技なのに kind=${s.kind}`);
    if (f.tier === 'alt' && !f.finisherBonus?.fx) ng(`${f.id}：別フォームの finisherBonus.fx がない`);
    if (f.tier === 'enhanced' || f.tier === 'ultimate') {
      const ch = f.finisherChange ?? {};
      for (const src of r.finishers) {
        const to = ch[src];
        if (!to) { ng(`${f.id}：${src} の変化先がない`); continue; }
        const a = moveById[src], b = need(to, `${f.id} の変化先`);
        if (!b) continue;
        if (a.reach !== b.reach) ng(`${f.id}：${src}→${to} で近距離・遠距離・範囲が変わっている`);
        if (!!a.kick !== !!b.kick) ng(`${f.id}：${src}→${to} でキックかどうかが変わっている`);
        const base = FINISHER_DAMAGE[f.tier][b.reach];
        if (!near(totalDamage(b), base)) ng(`${to}：威力 ${totalDamage(b)}（基準 ${base}）`);
      }
    }
    if (f.tier === 'ultimate' && (!f.duration || !f.trait)) ng(`${f.id}：究極の duration / trait がない`);
  }
  if (customize.crests[r.id] && !has(customize.crests[r.id])) ng(`${r.id}：クレスト画像 ${customize.crests[r.id]} がない`);
}

// ── 怪人 ──
if (kaijin.length !== 12) ng(`怪人の系統が12ではない（${kaijin.length}）`);
for (const k of kaijin) {
  if (k.stages.length !== 4) ng(`${k.id}：段階が4つではない`);
  k.stages.slice(0, 3).forEach(s => { if (!moveById[s.skill]) ng(`${k.id}：${s.name} の技 ${s.skill} がない`); });
  if (k.finishers.length !== 3) ng(`${k.id}：必殺技が3組ではない`);
  const reaches = [];
  for (const f of k.finishers) {
    const b = moveById[f.base], p = moveById[f.perfect];
    if (!b || !p) { ng(`${k.id}：必殺技 ${f.base}/${f.perfect} がない`); continue; }
    if (b.reach !== p.reach) ng(`${k.id}：${f.base}→${f.perfect} で種類が変わっている`);
    reaches.push(b.reach);
    if (!near(totalDamage(b), FINISHER_DAMAGE.normal[b.reach])) ng(`${b.id}：威力 ${totalDamage(b)}（基準 ${FINISHER_DAMAGE.normal[b.reach]}）`);
    if (!near(totalDamage(p), FINISHER_DAMAGE.ultimate[p.reach])) ng(`${p.id}：威力 ${totalDamage(p)}（基準 ${FINISHER_DAMAGE.ultimate[p.reach]}）`);
  }
  if (reaches.sort().join(',') !== 'area,melee,ranged') ng(`${k.id}：必殺技が近距離・遠距離・範囲の3つになっていない`);
  for (const id of Object.values(k.absorbMoves)) if (!moveById[id]) ng(`${k.id}：吸収技 ${id} がない`);
  if (customize.hudFrames[k.tribe] && !has(customize.hudFrames[k.tribe])) ng(`${k.tribe}：枠の画像がない`);
}

// ── アイテム・敵・ステージ ──
for (const w of items.weapons) for (const g of w.grades ?? []) if (!items.grades[g]) ng(`${w.id}：グレード ${g} がない`);
const bossIds = new Set(enemies.filter(e => e.kind === 'boss').map(e => e.id));
for (const s of stages) {
  if (s.boss && !bossIds.has(s.boss)) ng(`${s.id}：ボス ${s.boss} が enemies.json にない`);
  if (s.areas.length !== 6) ng(`${s.id}：エリアが6つではない`);
  if (s.areas.filter(a => a.gate).length !== 2) ng(`${s.id}：ゲートが2か所ではない`);
  for (const g of s.gimmicks ?? []) if (!s.areas.some(a => a.id === g.area)) ng(`${s.id}：ギミック ${g.type} のエリア ${g.area} がない`);
}

// ── キャラクリ・チャレンジ・音 ──
for (const list of [customize.rider.standbySounds, customize.rider.henshinSounds, customize.rider.voices]) for (const s of list) if (!has(s.file)) ng(`音がない：${s.file}`);
for (const p of customize.kaijin.patterns) if (p.texture && !has(p.texture)) ng(`模様の画像がない：${p.texture}`);
for (const f of Object.values(customize.hudFrames)) if (!has(f)) ng(`枠の画像がない：${f}`);
const unlocks = new Set(Object.keys(customize.unlockRules));
const walk = (o) => { if (Array.isArray(o)) o.forEach(walk); else if (o && typeof o === 'object') { if (o.unlock && !unlocks.has(o.unlock)) ng(`解放条件 ${o.unlock} が unlockRules にない`); Object.values(o).forEach(walk); } };
walk(customize);
const riderIds = new Set(riders.map(r => r.id)), kaijinIds = new Set(kaijin.map(k => k.id)), stageIds = new Set(stages.map(s => s.id));
for (const c of challenges) {
  const s = c.setup;
  if (!stageIds.has(s.stage)) ng(`${c.id}：ステージ ${s.stage} がない`);
  if (s.riderId && s.riderId !== 'any' && !riderIds.has(s.riderId)) ng(`${c.id}：ライダー ${s.riderId} がいない`);
  if (s.kaijinId && s.kaijinId !== 'any' && !kaijinIds.has(s.kaijinId)) ng(`${c.id}：怪人 ${s.kaijinId} がいない`);
  for (const id of s.skills ?? []) if (!moveById[id]) ng(`${c.id}：技 ${id} がない`);
  if (s.area && !stages.find(x => x.id === s.stage)?.areas.some(a => a.id === s.area)) ng(`${c.id}：エリア ${s.area} がない`);
}
for (const group of ['se', 'bgm', 'standby', 'henshin']) for (const [id, file] of Object.entries(audio[group])) if (!has(file)) ng(`音がない：${group}.${id} → ${file}`);
if (!balance.ultimate || !balance.boss || !balance.weather) ng('balance.json に ultimate / boss / weather がない');

if (problems.length) {
  console.log(`問題 ${problems.length} 件：`);
  for (const p of problems) console.log(' - ' + p);
  process.exit(1);
}
console.log(`問題なし（ライダー${riders.length}体・技${moves.length}個・怪人${kaijin.length}系統・ボス${bossIds.size}体・ステージ${stages.length}つ・チャレンジ${challenges.length}個）`);
