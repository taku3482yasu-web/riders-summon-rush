// キャラクリ画面：生身（3人まで保存）・ライダー（ライダーごと）・怪人（系統ごと）。中身は customize.json
// 変えるたびにセーブ（localStorage）。データにないIDは core/save.js が初期値に直す
import { isUnlocked, randomCharacter, defaultCharacter, riderSettingsOf, kaijinSettingsOf, lookOf, writeSave, cleanText } from '../core/save.js';
import { createPreview } from '../render/preview.js';

// store = { save, storage }。onDone()：ロビーへ戻る
export function createCustomize(data, store, { onDone }) {
  const $ = (id) => document.getElementById(id);
  const C = data.customize;
  const S = () => store.save;
  let tab = 'human', riderId = data.riders[0].id, kaijinId = data.kaijin[0].id;
  const preview = typeof document !== 'undefined' && $('cc-canvas') ? createPreview($('cc-canvas'), data) : null;
  const esc = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  const save = () => writeSave(store.storage, data, S());
  const char = () => S().characters[S().current];
  const rset = () => (S().riderSettings[riderId] ??= riderSettingsOf(S(), data, riderId));
  const kset = () => (S().kaijinSettings[kaijinId] ??= kaijinSettingsOf(S(), data, kaijinId));
  const changed = () => { save(); render(); };

  // ── 部品 ──
  const lockNote = (x) => (x.unlock ? `<small class="lock" title="${esc(C.unlockRules?.[x.unlock] ?? '')}">★</small>` : '');
  function seg(label, list, get, set) {
    const box = document.createElement('div');
    box.className = 'cc-row';
    box.innerHTML = `<div class="label">${esc(label)}</div>`;
    const s = document.createElement('div');
    s.className = 'seg';
    for (const x of list) {
      const b = document.createElement('button');
      b.type = 'button';
      if (!isUnlocked(x, S()) && get() !== x.id) { // まだ使えない：解放条件を見せる（ソロ限定モードで解放）
        b.className = 'locked';
        b.disabled = true;
        b.innerHTML = `🔒${esc(x.name)}`;
        b.title = `解放条件：${C.unlockRules?.[x.unlock] ?? x.unlock}`;
        s.appendChild(b);
        continue;
      }
      b.className = get() === x.id ? 'on' : '';
      b.innerHTML = esc(x.name) + lockNote(x);
      if (x.desc) b.title = x.desc;
      b.onclick = () => { set(x.id); changed(); };
      s.appendChild(b);
    }
    box.appendChild(s);
    return box;
  }
  function swatches(label, colors, get, set) {
    const box = document.createElement('div');
    box.className = 'cc-row';
    box.innerHTML = `<div class="label">${esc(label)}</div>`;
    const s = document.createElement('div');
    s.className = 'swatches';
    for (const c of colors) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'sw' + (get()?.toLowerCase() === c.toLowerCase() ? ' on' : '');
      b.style.background = c;
      b.title = c;
      b.onclick = () => { set(c.toLowerCase()); changed(); };
      s.appendChild(b);
    }
    box.appendChild(s);
    return box;
  }
  function text(label, max, get, set) {
    const box = document.createElement('div');
    box.className = 'cc-row';
    box.innerHTML = `<div class="label">${esc(label)}（${max}文字まで）</div>`;
    const inp = document.createElement('input');
    inp.maxLength = max;
    inp.value = get() ?? '';
    inp.oninput = () => { set(cleanText(inp.value, max)); save(); preview?.show({ look: currentLook() }); };
    box.appendChild(inp);
    return box;
  }
  function chips(label, ids, isOn, onClick, extra = () => '') {
    const box = document.createElement('div');
    box.className = 'cc-row';
    box.innerHTML = `<div class="label">${esc(label)}</div>`;
    const s = document.createElement('div');
    s.className = 'chips';
    for (const id of ids) {
      const m = data.moveById[id];
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'chip' + (isOn(id) ? ' on' : '');
      b.innerHTML = `<b>${esc(m?.name ?? id)}</b><small>${esc(extra(id))}</small>`;
      b.onclick = () => { onClick(id); changed(); };
      s.appendChild(b);
    }
    box.appendChild(s);
    return box;
  }
  const pal = C.character.palette;
  const PRESET = ['#212121', '#3e2723', '#5d4037', '#8d6e63', '#fdd835', '#e53935', '#1e88e5', '#ffffff', '#90a4ae'];

  function currentLook() { return lookOf(S(), data, riderId, kaijinId); }

  // ── タブごとの中身 ──
  function humanForm(form) {
    const c = char();
    // 保存した3人
    const slots = document.createElement('div');
    slots.className = 'cc-row';
    slots.innerHTML = '<div class="label">保存したキャラ（3人まで）</div>';
    const ss = document.createElement('div');
    ss.className = 'seg';
    S().characters.forEach((x, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = i === S().current ? 'on' : '';
      b.textContent = `${i + 1}：${x.name || '名前なし'}`;
      b.onclick = () => { S().current = i; changed(); };
      ss.appendChild(b);
    });
    const max = C.character.maxSaved ?? 3;
    if (S().characters.length < max) {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = '＋ 新しく作る';
      b.onclick = () => { S().characters.push(defaultCharacter(data, S().characters.length)); S().current = S().characters.length - 1; changed(); };
      ss.appendChild(b);
    }
    if (S().characters.length > 1) {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = 'このキャラを消す';
      b.onclick = () => { if (!confirm(`「${char().name || '名前なし'}」を消しますか？`)) return; S().characters.splice(S().current, 1); S().current = 0; changed(); };
      ss.appendChild(b);
    }
    slots.appendChild(ss);
    form.appendChild(slots);
    form.appendChild(text('名前（対戦中は頭の上に出る）', C.character.nameMax ?? 10, () => c.name, v => { c.name = v; }));
    const rnd = document.createElement('button');
    rnd.type = 'button'; rnd.className = 'ghost cc-random'; rnd.textContent = '🎲 おまかせ';
    rnd.onclick = () => { S().characters[S().current] = randomCharacter(data, Math.random, c.name, S()); changed(); };
    form.appendChild(rnd);
    const L = C.character;
    form.appendChild(seg('体型', L.body, () => c.body, v => { c.body = v; }));
    form.appendChild(swatches('肌の色', L.skinColors, () => c.skin, v => { c.skin = v; }));
    form.appendChild(seg('顔', L.face, () => c.face, v => { c.face = v; }));
    form.appendChild(seg('目', L.eyes, () => c.eyes, v => { c.eyes = v; }));
    form.appendChild(swatches('目の色', ['#212121', '#4e342e', '#1565c0', '#2e7d32', '#c62828', '#6a1b9a'], () => c.eyesColor, v => { c.eyesColor = v; }));
    form.appendChild(seg('髪型', L.hair, () => c.hair, v => { c.hair = v; }));
    form.appendChild(swatches('髪の色', PRESET, () => c.hairColor, v => { c.hairColor = v; }));
    form.appendChild(seg('上の服', L.top, () => c.top, v => { c.top = v; }));
    form.appendChild(swatches('上の服の色', pal, () => c.topColor, v => { c.topColor = v; }));
    form.appendChild(seg('下の服', L.bottom, () => c.bottom, v => { c.bottom = v; }));
    form.appendChild(swatches('下の服の色', pal, () => c.bottomColor, v => { c.bottomColor = v; }));
    form.appendChild(seg('靴', L.shoes, () => c.shoes, v => { c.shoes = v; }));
    form.appendChild(swatches('靴の色', pal, () => c.shoesColor, v => { c.shoesColor = v; }));
    form.appendChild(seg('アクセサリー', L.accessory, () => c.accessory, v => { c.accessory = v; }));
    form.appendChild(swatches('アクセサリーの色', pal, () => c.accessoryColor, v => { c.accessoryColor = v; }));
  }

  function riderForm(form) {
    const r = data.riderById[riderId];
    const s = rset();
    const R = C.rider;
    form.appendChild(seg('ライダー（設定はライダーごとに保存）', data.riders, () => riderId, v => { riderId = v; store.onRider?.(v); }));
    const main = document.createElement('div');
    main.className = 'cc-row small';
    main.innerHTML = `メインの色（ドライバーの色）：<span class="sw-fixed" style="background:${esc(r.color)}"></span> は変えられない`;
    form.appendChild(main);
    form.appendChild(swatches('差し色1（目・肩・翼）', pal, () => s.accent[0], v => { s.accent[0] = v; }));
    form.appendChild(swatches('差し色2（足・ベルト）', pal, () => s.accent[1], v => { s.accent[1] = v; }));
    form.appendChild(seg('変身ポーズ', R.poses, () => s.pose, v => { s.pose = v; }));
    form.appendChild(seg('エフェクト', R.effects, () => s.effect, v => { s.effect = v; }));
    form.appendChild(seg('クレストの出方', R.crestStyles, () => s.crest, v => { s.crest = v; }));
    form.appendChild(seg('待機音（音は次の段階で鳴る）', R.standbySounds, () => s.standbySound, v => { s.standbySound = v; }));
    form.appendChild(seg('変身音', R.henshinSounds, () => s.henshinSound, v => { s.henshinSound = v; }));
    form.appendChild(text('変身時の決め台詞', R.lineMax ?? 20, () => s.henshinLine, v => { s.henshinLine = v; }));
    form.appendChild(text('必殺技時の決め台詞', R.lineMax ?? 20, () => s.finisherLine, v => { s.finisherLine = v; }));
    // 固有技はいつも3つ。選んでいない技を押すと、いちばん前に選んだ技と入れ替わる
    form.appendChild(chips('固有技を3つ（Q・E・C の順。押すと入れ替わる）', r.skills, id => s.skills.includes(id), id => {
      if (s.skills.includes(id)) return;
      s.skills.shift(); s.skills.push(id);
    }, id => (s.skills.includes(id) ? `［${'QEC'[s.skills.indexOf(id)]}］` : '')));
    form.appendChild(chips('必殺技を1つ（F を2回）', r.finishers, id => s.finisher === id, id => { s.finisher = id; }));
    const cam = document.createElement('label');
    cam.className = 'cc-row cc-check';
    cam.innerHTML = `<input type="checkbox" ${S().settings.transformCamera ? 'checked' : ''}> 変身のあいだカメラを前に回す`;
    cam.querySelector('input').onchange = (e) => { S().settings.transformCamera = e.target.checked; save(); };
    form.appendChild(cam);
  }

  function kaijinForm(form) {
    const k = data.kaijinById[kaijinId];
    const s = kset();
    const K = C.kaijin;
    form.appendChild(seg('怪人（設定は系統ごとに保存）', data.kaijin, () => kaijinId, v => { kaijinId = v; store.onKaijin?.(v); }));
    form.appendChild(swatches('体の色1', pal.concat([k.color]), () => s.colors[0], v => { s.colors[0] = v; }));
    form.appendChild(swatches('体の色2（模様・飾り）', pal.concat([k.accent]), () => s.colors[1], v => { s.colors[1] = v; }));
    form.appendChild(seg('模様', K.patterns, () => s.pattern, v => { s.pattern = v; }));
    form.appendChild(swatches('目の色', ['#ffeb3b', '#ff1744', '#00e5ff', '#76ff03', '#ffffff', '#d500f9'], () => s.eyeColor, v => { s.eyeColor = v; }));
    form.appendChild(seg('進化の演出', K.evolveEffects, () => s.evolveEffect, v => { s.evolveEffect = v; }));
    form.appendChild(text('進化のときの決め台詞', C.rider.lineMax ?? 20, () => s.henshinLine, v => { s.henshinLine = v; }));
    form.appendChild(text('必殺技時の決め台詞', C.rider.lineMax ?? 20, () => s.finisherLine, v => { s.finisherLine = v; }));
    form.appendChild(chips('必殺技を1つ（固有技は進化で増える）', k.finishers.map(f => f.base), id => s.finisher === id, id => { s.finisher = id; },
      id => `→完全体：${data.moveById[k.finishers.find(f => f.base === id).perfect]?.name ?? ''}`));
  }

  function render() {
    const tabs = $('cc-tabs');
    tabs.innerHTML = '';
    for (const [id, name] of [['human', '生身'], ['rider', 'ライダー'], ['kaijin', '怪人']]) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = tab === id ? 'on' : ''; b.textContent = name;
      b.onclick = () => { tab = id; render(); };
      tabs.appendChild(b);
    }
    const form = $('cc-form');
    form.innerHTML = '';
    if (tab === 'human') humanForm(form); else if (tab === 'rider') riderForm(form); else kaijinForm(form);
    $('cc-play').textContent = tab === 'kaijin' ? '進化を見る' : '変身を見る';
    preview?.show({ tab, look: currentLook(), riderId, kaijinId });
  }

  $('cc-play').onclick = () => preview?.play();
  $('cc-done').onclick = () => { save(); onDone(); };

  return {
    show(v, opts = {}) {
      $('custom').classList.toggle('hidden', !v);
      if (v) {
        if (opts.tab) tab = opts.tab;
        if (opts.riderId) riderId = opts.riderId;
        if (opts.kaijinId) kaijinId = opts.kaijinId;
        render();
        preview?.start();
      } else preview?.stop();
    },
    render
  };
}
