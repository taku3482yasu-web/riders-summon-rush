// ロビー：モード・陣営・ライダー（または怪人）・技の付け替え・人数・強さを選ぶ
const KEY = 'rsr-lobby-v2';

// handlers = { onStart(cfg), onHost(cfg), onJoin(cfg, code), onBackRoom(cfg) }
export function createLobby(data, handlers) {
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
    ...saved
  };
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

  function chip(box, id, on, onClick, extra = '') {
    const m = move(id);
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip' + (on ? ' on' : '');
    b.innerHTML = `<b>${m.name}</b><small>${describe(m)}${extra}</small>`;
    b.onclick = onClick;
    box.appendChild(b);
  }

  function describe(m) {
    const t = {
      arc: '前方を斬る', multi: '連続攻撃', dash: '突進', leap: '飛びかかり', blink: '瞬間移動', area: '範囲攻撃', beam: 'ビーム',
      projectile: '飛び道具', buff: '強化', heal: '回復', deploy: '設置', jump: '大ジャンプ', dive: '急降下', blink_behind: '背後へ移動',
      blink_strike: '背後から攻撃', rewind: '時間を戻る'
    }[m.shape] ?? '';
    const parts = [t];
    if (m.damage) parts.push(`威力${Math.round(m.damage * (m.hits ?? m.count ?? 1))}`);
    if (m.stun) parts.push('しびれ');
    if (m.burn) parts.push('やけど');
    if (m.freeze) parts.push('凍らせる');
    if (m.slow) parts.push('遅くする');
    if (m.knockup) parts.push('打ち上げ');
    if (m.pull) parts.push('引き寄せ');
    if (m.blind) parts.push('目くらまし');
    if (m.drain) parts.push('吸収');
    if (m.kick) parts.push('キック');
    if (m.cooldown) parts.push(`${m.cooldown}秒`);
    return parts.join('・');
  }

  function render() {
    seg('sel-mode', [['battle', 'バトル（NPC）'], ['online', 'オンライン'], ['training', 'トレーニング']], () => cfg.mode, v => cfg.mode = v);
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
    seg('sel-players', [[4, '4人'], [8, '8人'], [12, '12人']], () => cfg.players, v => cfg.players = v);
    seg('sel-diff', [['easy', 'よわい'], ['normal', 'ふつう'], ['hard', 'つよい']], () => cfg.difficulty, v => cfg.difficulty = v);
    seg('sel-length', [[false, '標準'], [true, '短め']], () => cfg.short, v => cfg.short = v);

    const isRider = cfg.side === 'rider';
    $('field-rider').classList.toggle('hidden', !isRider);
    $('field-kaijin').classList.toggle('hidden', isRider);
    $('rider-loadout').classList.toggle('hidden', !isRider);
    $('kaijin-loadout').classList.toggle('hidden', isRider);
    $('battle-opts').classList.toggle('hidden', cfg.mode === 'training');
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
      const sk = $('sel-skills'); sk.innerHTML = '';
      for (const id of r.skills) {
        const idx = cfg.skills.indexOf(id);
        chip(sk, id, idx >= 0, () => {
          const i = cfg.skills.indexOf(id);
          if (i >= 0) { if (cfg.skills.length > 1) cfg.skills.splice(i, 1); }
          else if (cfg.skills.length < 3) cfg.skills.push(id);
          else { cfg.skills.shift(); cfg.skills.push(id); }
          render();
        }, idx >= 0 ? `　［${'QEC'[idx]}］` : '');
      }
      const fn = $('sel-finisher'); fn.innerHTML = '';
      for (const id of r.finishers) chip(fn, id, cfg.finisher === id, () => { cfg.finisher = id; render(); });
    } else {
      const k = data.kaijinById[cfg.kaijinId];
      $('char-desc').textContent = `${k.name}：${k.stages.map(s => s.name).join(' → ')}。一般人やアイテムを吸収して進化する。${k.tribeTraitText ? `種族の特性：${k.tribeTraitText}` : ''}`;
      const fn = $('sel-kfinisher'); fn.innerHTML = '';
      for (const f of k.finishers) {
        if (!k.finishers.some(x => x.base === cfg.kaijinFinisher)) cfg.kaijinFinisher = k.defaultFinisher;
        chip(fn, f.base, cfg.kaijinFinisher === f.base, () => { cfg.kaijinFinisher = f.base; render(); }, `　→完全体：${move(f.perfect).name}`);
      }
      // 模様（チャレンジで解放するものは、まだ出さない）
      seg('sel-pattern', data.customize.kaijin.patterns.filter(p => !p.unlock).map(p => [p.id, p.name]), () => cfg.kaijinPattern, v => cfg.kaijinPattern = v);
    }
    const ready = !isRider || cfg.skills.length === 3;
    $('start-btn').disabled = !ready;
    $('btn-host').disabled = $('btn-join').disabled = $('btn-back-room').disabled = busy || !ready;
    $('start-btn').textContent = ready ? '出撃！' : `固有技をあと${3 - cfg.skills.length}つ選んでね`;
  }

  $('in-name').value = cfg.name ?? '';
  $('in-name').oninput = (e) => { cfg.name = e.target.value.trim(); };
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch { /* 保存できなくても遊べる */ } return { ...cfg, skills: [...cfg.skills] }; };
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
    config: () => ({ ...cfg, skills: [...cfg.skills] }),
    setInRoom(v) { inRoom = v; if (v) cfg.mode = 'online'; render(); },
    setBusy(v, text = '') { busy = v; $('online-msg').textContent = text; render(); }
  };
}
