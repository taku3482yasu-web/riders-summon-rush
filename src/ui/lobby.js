// ロビー：モード・陣営・ライダー（または怪人）・ステージ・人数・強さを選ぶ
// 名前・見た目・技の付け替え・決め台詞はキャラクリ（ui/customize.js）で。ここは中身を見せるだけ
// ソロ限定モード（ボスラッシュ・怪人サバイバル・チャレンジ）の難しさ・お題選びと記録もここ
import { currentCharacter, riderSettingsOf, kaijinSettingsOf, lookOf, totalStars, writeSave } from '../core/save.js';
import { setQuality } from '../render/quality.js';
import { isSoloMode, survivalArea, challengeChoice, timeText } from '../core/solo.js';
import { starText, requireText } from '../core/challenge.js';
const KEY = 'rsr-lobby-v2';

// handlers = { onStart(cfg), onHost(cfg), onJoin(cfg, code), onBackRoom(cfg), onCustom(tab, riderId, kaijinId) }
// store = { save }：キャラクリのセーブ
export function createLobby(data, handlers, store = null) {
  const onStart = handlers.onStart;
  let inRoom = false, busy = false;
  const $ = (id) => document.getElementById(id);
  const move = (id) => data.moveById[id];
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { saved = {}; }

  const firstRider = data.riders[0];
  const cfg = {
    mode: 'battle', name: '', side: 'rider', riderId: firstRider.id, kaijinId: data.kaijin[0].id,
    skills: [...firstRider.defaultSkills], finisher: firstRider.defaultFinisher,
    kaijinFinisher: data.kaijin[0].defaultFinisher, kaijinPattern: 'none', players: 8, difficulty: 'normal', short: false, stageId: data.stages[0].id,
    soloDifficulty: 'normal', challengeId: data.challenges?.[0]?.id ?? null,
    ...saved
  };
  if (!data.challengeById?.[cfg.challengeId]) cfg.challengeId = data.challenges?.[0]?.id ?? null;
  if (!['normal', 'hard'].includes(cfg.soloDifficulty)) cfg.soloDifficulty = 'normal';
  if (cfg.stageId !== 'random' && !data.stages.some(s => s.id === cfg.stageId)) cfg.stageId = data.stages[0].id;
  // 保存されていた値が今のデータと合わないときは初期値に戻す
  if (!data.riderById[cfg.riderId]) cfg.riderId = firstRider.id;
  const r0 = data.riderById[cfg.riderId];
  if (!Array.isArray(cfg.skills) || cfg.skills.length !== 3 || !cfg.skills.every(id => r0.skills.includes(id))) cfg.skills = [...r0.defaultSkills];
  if (!r0.finishers.includes(cfg.finisher)) cfg.finisher = r0.defaultFinisher;
  if (!data.kaijinById[cfg.kaijinId]) cfg.kaijinId = data.kaijin[0].id;

  function seg(id, options, get, set) {
    const box = $(id);
    box.innerHTML = '';
    for (const [value, label] of options) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.className = get() === value ? 'on' : '';
      b.onclick = () => { set(value); render(); };
      box.appendChild(b);
    }
  }

  function selectKaijin(id) {
    if (id === cfg.kaijinId) return;
    cfg.kaijinId = id;
    cfg.kaijinFinisher = data.kaijinById[id].defaultFinisher;
  }

  // ライダーは色つき・クレストつきのボタン（10体なので2段に並ぶ）
  function riderButtons() {
    const box = $('sel-rider');
    box.innerHTML = '';
    for (const r of data.riders) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'rider-btn' + (cfg.riderId === r.id ? ' on' : '');
      b.style.setProperty('--rc', r.color);
      const crest = data.customize?.crests?.[r.id];
      b.innerHTML = `${crest ? `<img src="${crest}" alt="">` : ''}<span>${r.name}</span><small>${r.beast}</small>`;
      b.onclick = () => {
        if (r.id !== cfg.riderId) { cfg.riderId = r.id; cfg.skills = [...r.defaultSkills]; cfg.finisher = r.defaultFinisher; }
        render();
      };
      box.appendChild(b);
    }
  }

  // キャラクリの中身を試合の設定に入れる
  function fromSave() {
    if (!store?.save) return;
    const s = store.save;
    const rs = riderSettingsOf(s, data, cfg.riderId), ks = kaijinSettingsOf(s, data, cfg.kaijinId);
    cfg.name = currentCharacter(s).name;
    cfg.skills = [...rs.skills]; cfg.finisher = rs.finisher;
    cfg.kaijinFinisher = ks.finisher; cfg.kaijinPattern = ks.pattern;
    cfg.look = lookOf(s, data, cfg.riderId, cfg.kaijinId);
  }

  function render() {
    fromSave();
    seg('sel-mode', [['battle', 'バトル（NPC）'], ['online', 'オンライン'], ['training', 'トレーニング'], ['bossrush', 'ボスラッシュ'], ['survival', '怪人サバイバル'], ['challenge', 'チャレンジ']], () => cfg.mode, v => cfg.mode = v);
    seg('sel-side', [['rider', 'ライダー'], ['kaijin', '怪人']], () => cfg.side, v => cfg.side = v);
    riderButtons();
    // 怪人は「種族 → 型」の2段で選ぶ
    const cur = data.kaijinById[cfg.kaijinId];
    const tribes = [...new Set(data.kaijin.map(k => k.tribe))];
    const partOf = (k, i) => k.name.split('・')[i] ?? k.name;
    seg('sel-tribe', tribes.map(t => [t, partOf(data.kaijin.find(k => k.tribe === t), 0)]), () => cur.tribe, t => {
      const same = data.kaijin.find(k => k.tribe === t && k.role === cur.role) ?? data.kaijin.find(k => k.tribe === t);
      selectKaijin(same.id);
    });
    seg('sel-kaijin', data.kaijin.filter(k => k.tribe === cur.tribe).map(k => [k.id, partOf(k, 1)]), () => cfg.kaijinId, v => selectKaijin(v));
    seg('sel-stage', [...data.stages.map(s => [s.id, s.name]), ['random', 'ランダム']], () => cfg.stageId, v => cfg.stageId = v);
    if (store?.save) { // 画質はキャラクリと同じセーブ（settings.quality）
      const st = store.save.settings;
      seg('sel-quality', [['low', '低（輪郭線・霧なし）'], ['mid', 'ふつう']], () => (st.quality === 'low' ? 'low' : 'mid'), v => {
        st.quality = v; setQuality(v); writeSave(store.storage ?? localStorage, data, store.save);
      });
    }
    seg('sel-players', [[4, '4人'], [8, '8人'], [12, '12人']], () => cfg.players, v => cfg.players = v);
    seg('sel-diff', [['easy', 'よわい'], ['normal', 'ふつう'], ['hard', 'つよい']], () => cfg.difficulty, v => cfg.difficulty = v);
    seg('sel-length', [[false, '標準'], [true, '短め']], () => cfg.short, v => cfg.short = v);

    const isRider = cfg.side === 'rider';
    $('field-rider').classList.toggle('hidden', !isRider);
    $('field-kaijin').classList.toggle('hidden', isRider);

    const solo = isSoloMode(cfg.mode);
    $('battle-opts').classList.toggle('hidden', cfg.mode === 'training' || solo);
    $('stage-row').classList.toggle('hidden', cfg.mode === 'challenge'); // チャレンジはお題でステージが決まっている
    $('solo-box').classList.toggle('hidden', !solo);
    if (solo) renderSolo();
    const online = cfg.mode === 'online';
    $('online-box').classList.toggle('hidden', !online);
    $('online-new').classList.toggle('hidden', inRoom);
    $('btn-back-room').classList.toggle('hidden', !inRoom);
    $('start-btn').classList.toggle('hidden', online);
    $('btn-host').disabled = $('btn-join').disabled = busy;

    if (isRider) {
      const r = data.riderById[cfg.riderId];
      const forms = r.forms.filter(f => f.tier !== 'ultimate').map(f => `${f.name}（${f.weapon}）`).join(' / ');
      const ult = r.forms.find(f => f.tier === 'ultimate');
      $('char-desc').textContent = `${r.name}：${r.beast}の力のライダー。フォーム：${forms}${ult ? `　究極：${ult.name}（スーパーアイテムで）` : ''}`;
      const rs = cfg.look?.rider;
      $('loadout-sum').innerHTML = `固有技：<b>${cfg.skills.map((id, i) => `${'QEC'[i]} ${esc(move(id).name)}`).join('　')}</b><br>必殺技：<b>${esc(move(cfg.finisher).name)}</b>` +
        (rs ? `　ポーズ：${esc(data.customize.rider.poses.find(p => p.id === rs.pose)?.name ?? '')}　エフェクト：${esc(data.customize.rider.effects.find(p => p.id === rs.effect)?.name ?? '')}${rs.henshinLine ? `　台詞「${esc(rs.henshinLine)}」` : ''}` : '') +
        '<br><small>技・見た目・変身演出はキャラクリで変える</small>';
    } else {
      const k = data.kaijinById[cfg.kaijinId];
      $('char-desc').textContent = `${k.name}：${k.stages.map(s => s.name).join(' → ')}。一般人やアイテムを吸収して進化する。${k.tribeTraitText ? `種族の特性：${k.tribeTraitText}` : ''}`;
      const ks = cfg.look?.kaijin;
      $('loadout-sum').innerHTML = `必殺技：<b>${esc(move(cfg.kaijinFinisher).name)}</b>` +
        (ks ? `　模様：${esc(data.customize.kaijin.patterns.find(p => p.id === ks.pattern)?.name ?? '')}　進化の演出：${esc(data.customize.kaijin.evolveEffects.find(p => p.id === ks.evolveEffect)?.name ?? '')}` : '') +
        '<br><small>技・見た目・進化の演出はキャラクリで変える</small>';
    }
    $('lobby-char').textContent = cfg.name || '名前なし（キャラクリでつける）';
    const ready = !isRider || cfg.skills.length === 3;
    $('start-btn').disabled = !ready;
    $('btn-host').disabled = $('btn-join').disabled = $('btn-back-room').disabled = busy || !ready;
    $('start-btn').textContent = ready ? (solo ? '挑戦！' : '出撃！') : `固有技をあと${3 - cfg.skills.length}つ選んでね`;
  }

  // ── ソロ限定モード ──
  const rec = () => store?.save?.records;
  const stars = (n, max = 3) => '★'.repeat(n) + '☆'.repeat(Math.max(0, max - n));
  function renderSolo() {
    const r = rec();
    $('solo-diff-row').classList.toggle('hidden', cfg.mode !== 'bossrush');
    $('solo-challenges').classList.toggle('hidden', cfg.mode !== 'challenge');
    const B = data.balance.solo ?? {};
    let html = '';
    if (cfg.mode === 'bossrush') {
      seg('sel-solo-diff', [['normal', 'ふつう'], ['hard', 'むずかしい']], () => cfg.soloDifficulty, v => cfg.soloDifficulty = v);
      const names = (B.bossRush?.order ?? []).map(id => data.enemyById[id]?.name).filter(Boolean);
      html = `<b>ボスラッシュ</b>（ソロ限定）：${names.map(esc).join(' → ')} を連続で倒す。最初から変身した状態（ライダーは基本と別フォームのカプセル、怪人は成体）。ボスの間に休憩があり、回復アイテムと強化カプセルが落ちる。` +
        `<br>最高タイム：ふつう ${timeText(r?.bossRushBest.normal)}　むずかしい ${timeText(r?.bossRushBest.hard)}`;
    } else if (cfg.mode === 'survival') {
      const st = cfg.stageId === 'random' ? null : data.stages.find(s => s.id === cfg.stageId);
      const area = st ? survivalArea(B.survival, st) : null;
      html = `<b>怪人サバイバル</b>（ソロ限定）：${area ? `${esc(st.name)}の「${esc(area.name)}」` : 'ランダムなステージの1エリア'}だけで戦う。波ごとに敵が増え、ゲートナイトも混ざる。${B.survival?.bossEvery ?? 10}波ごとにボス。ライダーは生身から。生身で倒されたら終わり。` +
        `<br>最高：${r?.survivalBestWave ?? 0}波${st && r?.survivalStageWave[st.id] ? `（このステージ ${r.survivalStageWave[st.id]}波）` : ''}`;
    } else {
      challengeList();
      const ch = data.challengeById[cfg.challengeId];
      if (ch) {
        const c = challengeChoice(ch, cfg, data);
        const who = c.side === 'rider' ? `ライダー：${esc(data.riderById[c.riderId].name)}${ch.setup.riderId === 'any' ? '（ロビーで選んだライダー）' : ''}`
          : `怪人：${esc(data.kaijinById[c.kaijinId].name)}${ch.setup.kaijinId === 'any' ? '（ロビーで選んだ系統）' : ''}`;
        const req = requireText(ch.goal.require);
        html = `<b>${esc(ch.name)}</b>：${esc(ch.desc)}<br>${esc(data.stages.find(s => s.id === ch.setup.stage)?.name ?? '')}　${who}　制限時間 ${timeText(ch.timeLimit, false)}` +
          (req.length ? `<br>条件：${req.map(esc).join('・')}` : '') +
          `<br>星：${ch.stars.map((s, i) => `${'★'.repeat(i + 1)} ${esc(starText(s))}`).join('　')}` +
          `<br>記録：${stars(r?.challengeStars[ch.id] ?? 0)}　最速 ${timeText(r?.challengeBest[ch.id])}`;
      }
    }
    $('solo-info').innerHTML = html;
  }
  function challengeList() {
    const box = $('solo-challenges');
    const r = rec();
    box.innerHTML = `<div class="label">お題（星 ${store?.save ? totalStars(store.save) : 0} / ${data.challenges.length * 3}）</div>`;
    const grid = document.createElement('div');
    grid.className = 'ch-grid';
    data.challenges.forEach((ch, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ch-btn' + (cfg.challengeId === ch.id ? ' on' : '');
      b.innerHTML = `<small>${i + 1}</small> ${esc(ch.name)}<span>${stars(r?.challengeStars[ch.id] ?? 0)}</span>`;
      b.title = ch.desc;
      b.onclick = () => { cfg.challengeId = ch.id; render(); };
      grid.appendChild(b);
    });
    box.appendChild(grid);
  }

  const esc = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  $('btn-custom').onclick = () => handlers.onCustom?.(cfg.side === 'kaijin' ? 'kaijin' : 'human', cfg.riderId, cfg.kaijinId);
  const save = () => {
    fromSave();
    const { look, ...keep } = cfg; // ロビーの保存は選んだものだけ（見た目はキャラクリのセーブ）
    try { localStorage.setItem(KEY, JSON.stringify(keep)); } catch { /* 保存できなくても遊べる */ }
    const out = { ...cfg, skills: [...cfg.skills] };
    // チャレンジでキャラが決まっているときは、そのキャラのキャラクリの設定で（ロビーの選択は変えない）
    const ch = cfg.mode === 'challenge' ? data.challengeById[cfg.challengeId] : null;
    if (ch && store?.save) {
      const c = challengeChoice(ch, cfg, data);
      const rs = riderSettingsOf(store.save, data, c.riderId), ks = kaijinSettingsOf(store.save, data, c.kaijinId);
      Object.assign(out, c, { skills: [...rs.skills], finisher: rs.finisher, kaijinFinisher: ks.finisher, kaijinPattern: ks.pattern, look: lookOf(store.save, data, c.riderId, c.kaijinId) });
    }
    return out;
  };
  $('start-btn').onclick = () => onStart(save());
  $('btn-host').onclick = () => handlers.onHost(save());
  $('btn-join').onclick = () => {
    const code = $('in-code').value.trim().toUpperCase();
    if (code.length < 4) { $('online-msg').textContent = '部屋コードを入れてね'; return; }
    handlers.onJoin(save(), code);
  };
  $('btn-back-room').onclick = () => handlers.onBackRoom(save());
  render();

  return {
    show(v) { $('lobby').classList.toggle('hidden', !v); if (v) render(); },
    config: () => { fromSave(); return { ...cfg, skills: [...cfg.skills] }; },
    setRider(id) { if (data.riderById[id]) cfg.riderId = id; },
    setKaijin(id) { if (data.kaijinById[id]) cfg.kaijinId = id; },
    setInRoom(v) { inRoom = v; if (v) cfg.mode = 'online'; render(); },
    setBusy(v, text = '') { busy = v; $('online-msg').textContent = text; render(); }
  };
}
