// ソロ限定モード（ボスラッシュ・怪人サバイバル・チャレンジ）の決まりごと。画面に関係しない計算だけ
// 数値は balance.solo（data/balance.json）

export const SOLO_MODES = ['bossrush', 'survival', 'challenge'];
export const isSoloMode = (mode) => SOLO_MODES.includes(mode);
export const SOLO_LABEL = { bossrush: 'ボスラッシュ', survival: '怪人サバイバル', challenge: 'チャレンジ' };

// 怪人サバイバルの第 n 波（1から）に出る敵。{ gaton, knight, boss }
export function survivalWave(cfg, n) {
  const c = cfg ?? {};
  const total = (c.baseCount ?? 4) + (c.perWave ?? 2) * (n - 1);
  const from = c.knightFrom ?? 3, every = Math.max(1, c.knightEvery ?? 3);
  const knight = n >= from ? Math.min(total, 1 + Math.floor((n - from) / every)) : 0;
  const boss = !!c.bossEvery && n % c.bossEvery === 0;
  return { gaton: total - knight, knight, boss };
}

// サバイバルで戦うエリア（ステージごと。なければ最初のエリア）
export function survivalArea(cfg, stage) {
  const id = cfg?.areas?.[stage.id];
  return stage.areas.find(a => a.id === id) ?? stage.areas[0];
}

// ボスラッシュの難しさの倍率 { hp, damage }
export function bossRushMult(cfg, difficulty) {
  return cfg?.difficulty?.[difficulty] ?? cfg?.difficulty?.normal ?? { hp: 1, damage: 1 };
}

// ボスラッシュで最初に持っているフォーム（riderStart の tier を順に。同じ tier は別のフォーム）
export function bossRushForms(cfg, rider) {
  const used = new Set();
  const out = [];
  for (const tier of cfg?.riderStart ?? ['base']) {
    const form = rider.forms.find(f => f.tier === tier && !used.has(f.id));
    if (form) { used.add(form.id); out.push(form); }
  }
  return out;
}

// 秒 → 「1分23.4秒」（tenths=false で「1分23秒」）
export function timeText(sec, tenths = true) {
  if (sec === null || sec === undefined) return '—';
  const s = Math.max(0, sec);
  const m = Math.floor(s / 60), r = Math.floor(s % 60), d = Math.floor((s * 10) % 10);
  const tail = tenths ? `.${d}秒` : '秒';
  return m ? `${m}分${String(r).padStart(2, '0')}${tail}` : `${r}${tail}`; // 1分05.3秒 / 42.0秒
}

// チャレンジの始め方（setup）とロビーで選んだキャラを合わせる。any のときはロビーで選んだもの
// 返すもの：{ stageId, side, riderId, kaijinId }
export function challengeChoice(ch, cfg, data) {
  const st = ch.setup ?? {};
  const side = st.side ?? cfg.side;
  const riderId = st.riderId && st.riderId !== 'any' && data.riderById[st.riderId] ? st.riderId : cfg.riderId;
  const kaijinId = st.kaijinId && st.kaijinId !== 'any' && data.kaijinById[st.kaijinId] ? st.kaijinId : cfg.kaijinId;
  return { stageId: st.stage ?? cfg.stageId, side, riderId, kaijinId };
}
