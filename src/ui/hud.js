// 対戦中の画面表示（HP・変身のHP・技・持ち物・ミニマップ・お知らせ・撃破ログ・ダメージの数字）
import * as THREE from 'three';
import { formLabel } from '../core/rules.js';
import { SOLO_LABEL } from '../core/solo.js';

const ACTION_NAME = { transform: '変身中', formChange: 'フォームチェンジ中', evolve: '進化中', support: 'アイテム使用中', absorb: '吸収中' };

export function createHud(data) {
  const $ = (id) => document.getElementById(id);
  const el = {
    root: $('hud'), mode: $('status-mode'), status: $('status-text'), zone: $('zone-text'), feed: $('feed'),
    notice: $('hud-notice'), formName: $('form-name'),
    hpFill: $('hp-fill'), hpText: $('hp-text'), armorRow: $('armor-row'), armorFill: $('armor-fill'), armorText: $('armor-text'),
    shield: $('shield-text'), evoRow: $('evo-row'), evoFill: $('evo-fill'), evoText: $('evo-text'),
    actRow: $('act-row'), actFill: $('act-fill'), actText: $('act-text'),
    slots: [...document.querySelectorAll('#hud-skills .slot')], gaugeFill: $('gauge-fill'), finName: $('finisher-name'),
    weapons: $('inv-weapons'), capsules: $('inv-capsules'), supports: $('inv-supports'),
    bossBar: $('boss-bar'), bossName: $('boss-name'), bossFill: $('boss-fill'), prompt: $('prompt'), spectate: $('spectate'), layer: $('damage-layer'), map: $('minimap'), blind: $('blind-layer'), frame: $('hud-frame')
  };
  const ctx = el.map.getContext('2d');
  let stage = null, bg = null, sx = 1, sz = 1, noticeTimer = 0, last = {};
  const toMap = (x, z) => [(x + stage.halfW) * sx, (z + stage.halfD) * sz];

  function setStage(s) {
    stage = s;
    drawBg();
    el.feed.innerHTML = '';
    last = {};
  }
  // ミニマップの下絵（建物が壊れたら描き直す）
  function drawBg() {
    bg = document.createElement('canvas');
    bg.width = el.map.width; bg.height = el.map.height;
    sx = el.map.width / (stage.halfW * 2); sz = el.map.height / (stage.halfD * 2);
    const b = bg.getContext('2d');
    b.fillStyle = '#3a4150'; b.fillRect(0, 0, bg.width, bg.height);
    b.font = '10px sans-serif'; b.textAlign = 'center';
    for (const a of stage.areaRects) {
      const [x0, z0] = toMap(a.x0 + 6, a.z0 + 6), [x1, z1] = toMap(a.x1 - 6, a.z1 - 6);
      b.fillStyle = 'rgba(255,255,255,0.08)'; b.fillRect(x0, z0, x1 - x0, z1 - z0);
    }
    b.fillStyle = 'rgba(200,210,230,0.55)';
    for (const f of stage.footprints) {
      const [x0, z0] = toMap(f.minX, f.minZ), [x1, z1] = toMap(f.maxX, f.maxZ);
      b.fillRect(x0, z0, Math.max(1, x1 - x0), Math.max(1, z1 - z0));
    }
    b.fillStyle = 'rgba(255,255,255,0.85)';
    for (const a of stage.areaRects) { const [x, z] = toMap((a.x0 + a.x1) / 2, a.z0 + 10); b.fillText(a.name, x, z); }
  }

  function drawMinimap(W, me) {
    ctx.drawImage(bg, 0, 0);
    const dot = (x, z, color, r = 1.6) => { const [mx, mz] = toMap(x, z); ctx.fillStyle = color; ctx.beginPath(); ctx.arc(mx, mz, r, 0, Math.PI * 2); ctx.fill(); };
    // 安全エリア
    if (W.zone) {
      const zs = W.zone.state;
      const [cx, cz] = toMap(zs.center.x, zs.center.z);
      ctx.strokeStyle = '#40c4ff'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(cx, cz, zs.radius * sx, zs.radius * sz, 0, 0, Math.PI * 2); ctx.stroke();
      if (zs.next) {
        ctx.setLineDash([4, 3]); ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.ellipse(cx, cz, zs.next.radius * sx, zs.next.radius * sz, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]);
      }
    }
    // ボスの出る場所（予告）
    if (W.bossWarn) {
      const [bx, bz] = toMap(W.bossWarn.x, W.bossWarn.z);
      const k = 0.5 + 0.5 * Math.sin(performance.now() / 150);
      ctx.strokeStyle = `rgba(255,23,68,${0.5 + 0.5 * k})`; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(bx, bz, 7 + 3 * k, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(bx - 5, bz - 5); ctx.lineTo(bx + 5, bz + 5); ctx.moveTo(bx + 5, bz - 5); ctx.lineTo(bx - 5, bz + 5); ctx.stroke();
    }
    for (const e of W.enemies) {
      if (!e.alive) continue;
      if (e.kind === 'boss') { if (!e.hidden) dot(e.pos.x, e.pos.z, '#ff1744', 6); }
      else if (e.kind === 'boss_head' || e.isProp) continue;
      else if (e.kind === 'gate') dot(e.pos.x, e.pos.z, '#d04dff', 3.5);
      else if (e.kind === 'box') dot(e.pos.x, e.pos.z, '#ffc107', 2.2);
      else if (Math.hypot(e.pos.x - me.pos.x, e.pos.z - me.pos.z) < 35) dot(e.pos.x, e.pos.z, '#b388ff', 1.4);
    }
    for (const c of W.citizens.list) if (Math.hypot(c.pos.x - me.pos.x, c.pos.z - me.pos.z) < 40) dot(c.pos.x, c.pos.z, c.danger ? '#ffeb3b' : '#80cbc4', 1.4);
    const reveal = me.hasBuff?.('reveal');
    const radar = me.radarRange?.() ?? 0; // ガチンコレーダー
    if (radar) { const [rx, rz] = toMap(me.pos.x, me.pos.z); ctx.strokeStyle = 'rgba(105,240,174,0.6)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.ellipse(rx, rz, radar * sx, radar * sz, 0, 0, Math.PI * 2); ctx.stroke(); }
    // 補給投下の場所
    if (W.dropWarn) { const [dx, dz] = toMap(W.dropWarn.x, W.dropWarn.z); ctx.fillStyle = '#ab47bc'; ctx.fillRect(dx - 4, dz - 4, 8, 8); ctx.strokeStyle = '#fff'; ctx.strokeRect(dx - 4, dz - 4, 8, 8); }
    for (const f of W.fighters) {
      if (!f.alive || f === me) continue;
      if (f.hiddenFrom?.(me)) continue; // 姿を消している・煙の中の相手は出さない
      const fd = Math.hypot(f.pos.x - me.pos.x, f.pos.z - me.pos.z);
      if (reveal || fd < radar || fd < 35 * (f.radarMult?.() ?? 1)) dot(f.pos.x, f.pos.z, f.kind === 'kaijin' ? '#ff5252' : '#ff9800', 2.4);
    }
    const [px, pz] = toMap(me.pos.x, me.pos.z);
    ctx.save();
    ctx.translate(px, pz);
    ctx.rotate(-me.facing + Math.PI);
    ctx.fillStyle = '#ffd54f';
    ctx.beginPath(); ctx.moveTo(0, -6); ctx.lineTo(4.5, 4.5); ctx.lineTo(-4.5, 4.5); ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  const setText = (node, key, text) => { if (last[key] !== text) { last[key] = text; node.textContent = text; } };
  const setHtml = (node, key, html) => { if (last[key] !== html) { last[key] = html; node.innerHTML = html; } };
  const esc = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function modeLabel(f) {
    const left = f.timedLeft?.() ?? 0; // 究極・完全体の残り時間
    const tail = left > 0 ? `（残り${Math.ceil(left)}秒）` : '';
    if (f.mode === 'rider') return `${f.rider.name}・${formLabel(f.form)}${tail}`;
    if (f.mode === 'kaijin') return `${f.kaijin.name}・${f.stage().name}${tail}`;
    if (f.mode === 'dead') return '脱落';
    return f.rider ? `生身（${f.rider.name}のドライバー）` : '生身';
  }

  function slotsFor(W, f) {
    const ids = [...f.skillIds()];
    while (ids.length < 3) ids.push(null);
    ids.push(f.specialId());
    const cds = [f.cd.s0, f.cd.s1, f.cd.s2, f.cd.special];
    return ids.map((id, i) => {
      const m = id ? W.data.moveById[id] : null;
      const usable = m && f.transformed();
      return { name: m ? m.name : (i === 3 && f.kind === 'kaijin' ? '吸収で技' : '—'), cd: usable ? cds[i] : 0, max: m?.cooldown ?? 1, usable };
    });
  }

  function update(dt, W, f, info) {
    const b = W.balance;
    // 左上
    setText(el.mode, 'mode', (SOLO_LABEL[W.mode] ?? (W.mode === 'battle' ? 'バトル' : 'トレーニング')) + (W.weather ? `　天気：${W.weather.name}` : ''));
    if (info.solo) { // ソロ限定モード：進みぐあいと時間（src/game/solo.js の hud）
      setText(el.status, 'status', info.solo[0] ?? '');
      setText(el.zone, 'zone', info.solo[1] ?? '');
    } else if (W.mode === 'battle') {
      setText(el.status, 'status', `残り ${info.alive}人　撃破 ${W.player.stats.kills}　救助 ${W.player.stats.rescued}`);
      const z = W.zone?.state;
      let zt = '';
      if (z?.next) {
        const wait = z.next.at - W.elapsed;
        zt = wait > 0 ? `エリア縮小まで ${Math.ceil(wait)}秒` : 'エリア縮小中！';
        if (!W.zone.inside(f.pos.x, f.pos.z)) zt += '　⚠エリアの外！';
      } else if (z) zt = '最終エリア';
      setText(el.zone, 'zone', zt);
    } else {
      setText(el.status, 'status', `ダミー撃破 ${W.trainingKills}`);
      setText(el.zone, 'zone', 'T ダミー　Y 補充　H ゲージ　J スーパー　B ボス');
    }

    // 体力など
    setText(el.formName, 'form', modeLabel(f) + (info.area ? `　${info.area}` : ''));
    const humanOrKaijin = f.mode === 'kaijin' ? '怪人HP' : '生身HP';
    el.hpFill.style.width = `${Math.max(0, f.hp / f.maxHp) * 100}%`;
    el.hpFill.classList.toggle('kaijin', f.mode === 'kaijin');
    setText(el.hpText, 'hp', `${humanOrKaijin} ${Math.ceil(f.hp)} / ${f.maxHp}`);
    el.armorRow.classList.toggle('hidden', f.mode !== 'rider');
    if (f.mode === 'rider') {
      el.armorFill.style.width = `${(f.armor / f.armorMax) * 100}%`;
      setText(el.armorText, 'armor', `変身のHP ${Math.ceil(f.armor)} / ${f.armorMax}`);
    }
    setText(el.shield, 'shield', f.shield > 0 ? `シールド ${Math.ceil(f.shield)}` : '');
    el.evoRow.classList.toggle('hidden', f.kind !== 'kaijin');
    if (f.kind === 'kaijin') {
      const cost = b.evolveCost[f.step - 1];
      el.evoFill.style.width = cost ? `${Math.min(1, f.evolve / cost) * 100}%` : '100%';
      let evo;
      if (cost) evo = `進化ゲージ ${Math.floor(f.evolve)} / ${cost}（G長押しで吸収）`;
      else if (f.step >= 4) evo = `完全体　残り${Math.ceil(f.timedLeft?.() ?? 0)}秒`;
      else evo = f.heldSuper ? 'スーパーアイテムあり！ G長押しで完全体' : '上位体（完全体にはスーパーアイテムが必要）';
      setText(el.evoText, 'evo', evo);
    }
    const a = f.action;
    el.actRow.classList.toggle('hidden', !a);
    if (a) {
      el.actFill.style.width = `${Math.min(1, a.t / a.dur) * 100}%`;
      setText(el.actText, 'act', ACTION_NAME[a.type] ?? '');
    }

    // 技
    const slots = slotsFor(W, f);
    slots.forEach((s, i) => {
      const node = el.slots[i];
      node.classList.toggle('on', !!s.usable && s.cd <= 0);
      node.querySelector('.name').textContent = s.name;
      node.querySelector('.cd').style.height = s.usable && s.cd > 0 ? `${(s.cd / s.max) * 100}%` : '0%';
      node.querySelector('.num').textContent = s.usable && s.cd > 0 ? Math.ceil(s.cd) : '';
    });
    el.gaugeFill.style.width = `${(f.gauge / b.finisherGauge.max) * 100}%`;
    const full = f.gauge >= b.finisherGauge.max;
    el.gaugeFill.classList.toggle('full', full && f.transformed());
    const fin = f.finisherId() ? W.data.moveById[f.finisherId()] : null;
    setText(el.finName, 'fin', fin ? `必殺技：${fin.name}${full && f.transformed() ? '（F を2回！）' : ''}` : '変身すると必殺技が使える（F）');

    // 持ち物
    if (f.kind === 'rider') {
      const count = (x) => (x.ammo !== undefined ? ` <small>${x.ammo}/${x.ammoMax ?? x.ammo}</small>` : x.kind === 'throw' ? ` <small>×${x.count}</small>` : '');
      const w = f.weapons.map((x, i) => `<div class="inv${i === f.wIdx ? ' sel' : ''}${x?.element ? ' el-' + x.element : ''}"${x ? ` style="border-color:${esc(x.color ?? '#fff')}"` : ''}>${x ? esc(x.name) + count(x) : '素手'}</div>`).join('');
      setHtml(el.weapons, 'w', w);
      const caps = [0, 1, 2].map(i => {
        const c = f.capsules[i];
        if (!c) return `<div class="inv empty">${i + 1}</div>`;
        if (c.type === 'super') return `<div class="inv cap super${i === f.cIdx ? ' sel' : ''}">${i + 1} ★${esc(c.name)}</div>`;
        const ok = c.riderId === f.rider.id;
        return `<div class="inv cap${i === f.cIdx ? ' sel' : ''}${ok ? '' : ' ng'}" style="border-color:${esc(c.color)}">${i + 1} ${esc(c.name)}</div>`;
      }).join('');
      setHtml(el.capsules, 'c', caps);
    } else {
      setHtml(el.weapons, 'w', '<div class="inv">爪（怪人は武器を持てない）</div>');
      setHtml(el.capsules, 'c', f.heldSuper ? `<div class="inv cap super sel">★${esc(f.heldSuper.name)}（上位体でG長押し）</div>` : '<div class="inv empty">アイテムは G 長押しで吸収</div>');
    }
    const sup = f.supports.length ? f.supports.map((x, i) => `<div class="inv${i === f.sIdx ? ' sel' : ''}">${esc(x.name)}${x.passive ? ' <small>持っているだけで効く</small>' : ''}</div>`).join('') : '<div class="inv empty">サポートなし</div>';
    setHtml(el.supports, 's', sup);

    // 近くの物の案内
    let prompt = '';
    if (f.alive && !info.spectating) {
      const it = W.items.nearest(f.pos.x, f.pos.z, 2.4);
      const cz = W.citizens.nearest(f.pos.x, f.pos.z, 2.4);
      if (f.kind === 'rider') {
        if (cz) prompt = 'G：一般人を救助する';
        else if (it) prompt = `G：拾う「${it.item.name}」${it.item.type === 'capsule' && it.item.riderId !== f.rider.id ? '（他のライダー用）' : ''}`;
        const sel = f.capsules[f.cIdx];
        const add = (t) => { prompt = prompt ? prompt + '　／　' + t : t; };
        if (f.mode === 'human' && !f.action && f.cd.transform <= 0 && sel?.type === 'super') add('F：究極形態に変身');
        else if (f.mode === 'human' && !f.action && f.cd.transform <= 0 && (sel?.riderId === f.rider.id || (f.weapon()?.type === 'armament' && f.weapon().riderId === f.rider.id))) add('F：変身');
        else if (f.mode === 'rider' && !f.action && sel?.type === 'super' && f.form?.tier !== 'ultimate') add('R：究極フォームにチェンジ');
      } else if (cz || it) prompt = `G長押し：吸収「${cz ? '一般人' : it.item.name}」`;
    }
    const charge = f.alive ? f.chargeRatio?.() ?? 0 : 0; // ロングボウのため
    if (charge > 0) prompt = `ため ${'■'.repeat(Math.round(charge * 10))}${'□'.repeat(10 - Math.round(charge * 10))} ${Math.round(charge * 100)}%${charge >= 1 ? '（離して撃つ）' : ''}`;
    const seal = f.alive && !info.spectating ? W.gimmicks?.prompt?.(f) : '';
    if (seal) prompt = prompt ? `${seal}　／　${prompt}` : seal;
    setText(el.prompt, 'prompt', prompt);
    el.prompt.classList.toggle('hidden', !prompt);

    el.spectate.classList.toggle('hidden', !info.spectating);
    if (info.spectating) setText(el.spectate, 'spec', `観戦中：${f.name}（${modeLabel(f)}）　Space 切り替え　Enter ${info.online ? '部屋を出る' : '結果へ'}`);

    // 目くらまし：画面を白く
    const blind = f.alive && !info.spectating && f.isBlind?.();
    el.blind.style.opacity = blind ? 0.85 : 0;

    // 一人称の枠（変身中だけ。ライダーはライダーごと、怪人は系統ごと）
    const frames = W.data?.customize?.hudFrames ?? {};
    const key = info.firstPerson && f.alive && !info.spectating
      ? (f.mode === 'rider' ? f.rider?.id : f.mode === 'kaijin' ? f.kaijin?.tribe : null) : null;
    const src = key ? frames[key] : null;
    if (src) { if (el.frame.getAttribute('src') !== src) el.frame.src = src; el.frame.classList.remove('hidden'); }
    else el.frame.classList.add('hidden');

    updateBossBar(W);
    drawMinimap(W, f);
    if (noticeTimer > 0) { noticeTimer -= dt; if (noticeTimer <= 0) el.notice.style.opacity = 0; }
  }

  // 画面の上のボスのHP（頭のあるボスは残りの頭の数も）
  function updateBossBar(W) {
    const boss = W.enemies.find(e => e.kind === 'boss' && e.alive);
    el.bossBar.classList.toggle('hidden', !boss);
    if (!boss) return;
    const heads = W.enemies.filter(e => e.kind === 'boss_head' && e.alive).length;
    const tags = [];
    if (boss.rage) tags.push('怒り');
    if (boss.hidden) tags.push('地中');
    if (boss.vulnerable) tags.push('無防備！');
    if (boss.def?.heads) tags.push(heads ? `頭 ${heads}/${boss.def.heads.length}（頭を倒すまで本体は無敵）` : '頭なし');
    setText(el.bossName, 'bossName', `${boss.name}${tags.length ? '　' + tags.join('・') : ''}`);
    el.bossFill.style.width = `${Math.max(0, boss.hp / boss.maxHp) * 100}%`;
  }

  const v = new THREE.Vector3();
  function damageNumber(worldPos, amount, camera, hurt) {
    v.copy(worldPos).project(camera);
    if (v.z > 1) return;
    const d = document.createElement('div');
    d.className = 'dmg' + (hurt ? ' hurt' : '');
    d.textContent = Math.round(amount);
    d.style.left = `${(v.x * 0.5 + 0.5) * innerWidth}px`;
    d.style.top = `${(-v.y * 0.5 + 0.5) * innerHeight}px`;
    el.layer.appendChild(d);
    setTimeout(() => d.remove(), 800);
  }

  function feed(text) {
    const d = document.createElement('div');
    d.textContent = text;
    el.feed.prepend(d);
    while (el.feed.children.length > 5) el.feed.lastChild.remove();
    setTimeout(() => d.remove(), 6000);
  }

  return {
    setStage, update, damageNumber, feed, redrawMap: () => { if (stage) drawBg(); },
    notice(text) { el.notice.textContent = text; el.notice.style.opacity = 1; noticeTimer = 2.2; },
    show(v) { el.root.classList.toggle('hidden', !v); if (!v) { el.bossBar.classList.add('hidden'); el.blind.style.opacity = 0; el.frame.classList.add('hidden'); } }
  };
}
